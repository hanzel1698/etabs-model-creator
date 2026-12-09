import { useApp, usePreview, drawStories, drawDz, toast, planModel, planZ, planLevels, stairPlanModel, designStory } from '../model/store';
import { logAutoSizes } from '../log/sessionLog';
import { autoSizeBeams, noFitNote, RANK_NAME } from '../model/autoBeam';
import { addBeams, addColumns, addSlab, cachedStoryNodes, findBay, gridSegs, makeGrid, moveIds, nextGridLabel, onGridLine, panelSize, reshapeSlab, setBeamEnd, slabGrips, setGridEnd, slabsUnderBeams, splitSlabsByBeams } from '../model/ops';
import { asStair, columnOn, uid } from '../model/types';
import { add, angleDeg, dist, fmt, offsetSeg, parseRelative, polyArea, projectOnSeg, segIntersect, side, sub, distToSeg, lineIntersect } from '../model/geom';
import { snapPoint, trackSnap, cachedIntersections, columnOutline } from './snap';
import { viewport } from './viewport';
import { addStair, commitStair } from '../stair/regions';
import { levelOf, dirOf, flightFrom, flightGrips, frame, OPPOSITE, reshapeFlight, nextNames, clip, landingRect, rectPts, landingSides, reshapeLanding } from '../stair/stair';
import { useUnderlay, saveUnderlayMeta, regionFor, sheetFor, rescaleDxf, rectOf } from '../underlay/store';
import { openDialog, useFramePick, useMovePick } from '../ui/dialogState';
import { fitAll } from './PlanView';
import { addSection, useBath } from '../bath/sections';
const SNAP_PX = 12;
const P = () => usePreview.getState();
const A = () => useApp.getState();
const hints = {
    select: 'Click or drag a window (L→R: inside, R→L: crossing). Ctrl adds, Shift+drag removes, Alt+drag picks nodes only. Del deletes.',
    grid: 'Click two points to draw a grid line. Or use “Generate grids”.',
    column: 'Click to place a column (snaps to grid intersections). Drag a window to fill all intersections.',
    beam: 'Click start, then end (chained). Type dx,dy or @dist<angle or a length + Enter. Right-click/Esc ends the chain.',
    beamOffset: 'Pick a grid or beam to offset from, or click any other point (then two clicks set the direction).',
    slab: 'Click inside a bay bounded by beams (or grids) to create a slab.',
    slabDraw: 'Click polygon corners; Enter or click the first point to close.',
    measure: 'Click points to measure distance (chained). Esc clears.',
    section: 'Cut section: click the two ends of the cut, anywhere on the plan. It opens in the Section view with the sink catch check.',
    angle: 'Click 3 points: start, vertex, end.',
    area: 'Click polygon corners; Enter closes and shows the area.',
    panel: 'Click inside a panel bounded by beams to show Lx, Ly (c/c of beams) and whether it is one-way or two-way.',
    region: 'DXF setup: click two corners around one story plan.',
    calibrate: 'Calibrate: click the two ends of a line whose real length you know.',
    origin: 'Click the point (e.g. grid A/1) that should become the model origin (0,0). The whole model moves with it.',
    stairBox: 'Stair box: click two opposite corners around the stair (any story plan).',
    flight: 'Click two opposite corners of the flight, then click a start and an end point to show the UP direction. Risers come from the stair’s tread and rise.',
    landing: 'Click two opposite corners. Its level is taken from the flight that ends in it.',
    span: 'Click support to support along the spanning direction (snaps to beams).',
};
// tools that work inside a stair (the building is read-only there)
const STAIR_MODE_TOOLS = ['select', 'measure', 'angle', 'area', 'flight', 'landing', 'span'];
const STAIR_TOOLS = ['flight', 'landing', 'span'];
// tools whose points snap to the underlay, so they must not run on the raw (setup) DXF
const DRAW_TOOLS = ['grid', 'column', 'beam', 'slabDraw'];
/** Tools drawn as a polygon: click corners, close with Enter, a double-click or the first point. */
export const isPolyTool = (t) => t === 'slabDraw' || t === 'area';
// tool-local state
let regionRect = null;
let flightBox = null; // flight tool: box drawn, waiting for the UP direction
let redrawId = null; // region tool is re-picking this region's box and reference point
let calibPts = [];
let calibStage = 'dist';
let offsetSrc = null;
let offsetFromGrid = false;
let offsetBase = null; // point picked off any grid/beam: waiting for two direction clicks
let offsetDir = [];
let offsetU = null; // point mode: unit offset direction (±x or ±y), waiting for the offset value
let offsetGuide = null; // point mode: guide line (point + unit direction) the beam's start and end lock to
export function resetTool() {
    regionRect = null;
    flightBox = null;
    calibPts = [];
    calibStage = 'dist';
    offsetSrc = null;
    offsetBase = null;
    offsetDir = [];
    offsetU = null;
    offsetGuide = null;
    const hint = redrawId && A().tool === 'region' ? `Redraw region (${useUnderlay.getState().regions.find((r) => r.id === redrawId)?.stories.join(', ')}): click two corners around its plan.` : hints[A().tool];
    P().set({ rubber: [], rubberClosed: false, box: null, measure: null, panel: null, offsetLine: null, guide: null, input: '', track: null, tracks: [], mid: null, hint });
}
// ---------- mid between two points ----------
export const midPicking = () => !!P().mid;
/** Pick two points; the next click then lands on a guide through their midpoint and goes to the active tool. */
export function startMidPick() {
    P().set({ mid: { pts: [], guide: null }, hint: 'Mid between two points: click the first point. Esc cancels.' });
}
/** Lock `q` to the midpoint guide: the vertical line when the mouse is above or below the midpoint, the horizontal one when it is to the side. */
export function midLock(g, q) {
    const vertical = Math.abs(q.y - g.y) >= Math.abs(q.x - g.x);
    return { vertical, p: vertical ? { x: g.x, y: q.y } : { x: q.x, y: g.y } };
}
export function setTool(t) {
    if (t === 'grid' && A().gridLock)
        return toast('Grids are locked. Unlock them to draw grids.');
    if (A().activeStair && !STAIR_MODE_TOOLS.includes(t))
        return toast('Inside a stair the building is read-only. Use “Back to model” to edit it.');
    if (!A().activeStair && STAIR_TOOLS.includes(t))
        return toast('Open a stair from Stairs in the left panel to draw flights, landings and spans.');
    redrawId = null;
    A().setTool(t);
    if (t === 'region' || t === 'calibrate') {
        const u = useUnderlay.getState();
        if (t === 'region' && u.kind !== 'dxf')
            return toast('Load a DXF underlay first.');
        if (t === 'calibrate' && u.kind === 'none')
            return toast('Load a DXF or PDF underlay first.');
        if (t === 'region' && !u.setupMode) {
            u.set({ setupMode: true });
            requestAnimationFrame(() => fitAll());
        }
    }
    if (DRAW_TOOLS.includes(t))
        leaveSetupView();
    resetTool();
}
/**
 * Drawing on the raw DXF (setup view) stores raw drawing coordinates, which end up as ETABS grid
 * ordinates like 6547680. Switch back to the story-aligned view before drawing.
 */
function leaveSetupView() {
    const u = useUnderlay.getState();
    if (u.kind !== 'dxf')
        return;
    if (u.setupMode && u.regions.length) {
        u.set({ setupMode: false });
        requestAnimationFrame(() => fitAll());
        toast('Left the whole-DXF setup view so drawing uses story coordinates (reference point = 0,0).');
    }
    else if (!u.regions.length) {
        toast('No story region yet: points snap to raw DXF coordinates. Define a story region first, or use “Move model to origin” afterwards.');
    }
}
/** Shift the whole model so `o` becomes (0,0), and move the underlay placement with it so it stays aligned. */
export function moveModelToOrigin(o) {
    if (!o.x && !o.y)
        return toast('That point is already the origin.');
    const st = A();
    const u = useUnderlay.getState();
    const inBox = (b, p = o) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
    const isDxf = u.kind === 'dxf' && !!u.dxf;
    // A model drawn on the raw drawing sits inside a region's raw box, not around the origin like
    // the story-aligned view, even when the setup view is currently off.
    const shifted = (r) => ({ minX: r.rect.minX - r.ref.x, minY: r.rect.minY - r.ref.y, maxX: r.rect.maxX - r.ref.x, maxY: r.rect.maxY - r.ref.y });
    const onRaw = isDxf && (u.setupMode || !u.regions.length || (u.regions.some((r) => inBox(r.rect)) && !u.regions.some((r) => inBox(shifted(r)))));
    const hit = onRaw ? u.regions.filter((r) => inBox(r.rect)) : [];
    const reg = onRaw && !hit.length ? regionFor(st.activeStory) : null;
    // A raw point picked while the model already sits aligned to its region (origin at the region's
    // reference point) is at (o - ref) in model coordinates, so move the model by that, not by o.
    const target = hit[0] ?? reg;
    const pts = [...st.model.grids.flatMap((g) => [{ x: g.x1, y: g.y1 }, { x: g.x2, y: g.y2 }]), ...st.model.columns];
    const mid = pts.length ? { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length } : null;
    const d = target && mid && !inBox(target.rect, mid) ? sub(o, target.ref) : o;
    if (d.x || d.y) {
        if (!confirm(`Move the whole model by (${fmt(-d.x)}, ${fmt(-d.y)}) mm so this point becomes (0,0)?`))
            return;
        st.commit((m) => moveIds(m, [...m.grids, ...m.columns, ...m.beams, ...m.slabs].map((x) => x.id), -d.x, -d.y));
        if (st.colAlign.ref)
            st.setColAlign({ ref: { x: st.colAlign.ref.x - d.x, y: st.colAlign.ref.y - d.y } });
    }
    if (isDxf && u.dxf) {
        if (onRaw) {
            // picked on the raw drawing: that raw point becomes the reference point of the region it lies in
            const regions = hit.length
                ? u.regions.map((r) => (hit.includes(r) ? { ...r, ref: { ...o } } : r))
                : reg
                    ? u.regions.map((r) => (r === reg ? { ...r, ref: { ...o } } : r))
                    : [...u.regions, { id: uid(), stories: u.regions.length ? [st.activeStory] : st.model.stories.map((s) => s.name), rect: { ...u.dxf.fitBox }, ref: { ...o } }];
            u.set({ regions, setupMode: false });
        }
        else {
            u.set({ regions: u.regions.map((r) => ({ ...r, ref: { x: r.ref.x + o.x, y: r.ref.y + o.y } })) });
        }
    }
    else if (u.kind === 'pdf') {
        u.set({ sheets: u.sheets.map((s) => ({ ...s, ref: { x: s.ref.x + o.x / s.s, y: s.ref.y + o.y / s.s } })) });
    }
    saveUnderlayMeta();
    setTool('select');
    requestAnimationFrame(() => fitAll());
    toast('Model moved: the picked point is now (0,0). Push to ETABS to update the grid ordinates.');
}
/**
 * Column position after applying "align to point": on a vertical line (same X) or horizontal line
 * (same Y) through the reference point, with the column centre, or its left/bottom or right/top
 * face, on that line. The other coordinate comes from the cursor.
 */
export function alignedColumnPoint(pt) {
    const { colAlign: al, model, active, columnAngle } = A();
    if (al.mode === 'off' || !al.ref)
        return pt;
    const sec = model.frameSections.find((s) => s.name === active.column);
    const r = (columnAngle * Math.PI) / 180;
    const d = sec?.t3 || 400, w = sec?.shape === 'Circle' ? d : sec?.t2 || 400;
    const hx = sec?.shape === 'Circle' ? d / 2 : Math.abs(Math.cos(r)) * (d / 2) + Math.abs(Math.sin(r)) * (w / 2);
    const hy = sec?.shape === 'Circle' ? d / 2 : Math.abs(Math.sin(r)) * (d / 2) + Math.abs(Math.cos(r)) * (w / 2);
    const shift = (h) => (al.anchor === 'min' ? h : al.anchor === 'max' ? -h : 0);
    return al.mode === 'x' ? { x: al.ref.x + shift(hx), y: pt.y } : { x: pt.x, y: al.ref.y + shift(hy) };
}
const snapKindsFor = (t) => {
    if (t === 'column' && A().colAlign.picking)
        return undefined;
    if (t === 'column')
        return ['intersection', 'column', 'end', 'mid', 'near'];
    return undefined;
};
export function doSnap(screen) {
    const w = viewport.toWorld(screen);
    const t = A().tool;
    if ((t === 'select' || t === 'panel') && !picking())
        return { p: w, kind: 'none' };
    const rub = P().rubber;
    const from = rub.length ? rub[rub.length - 1] : null;
    // region corners and reference point are raw DXF points: never snap them to model elements
    const m = stairPlanModel(A());
    const tol = SNAP_PX / viewport.k;
    const s = snapPoint(t === 'region' ? { ...m, grids: [], columns: [], beams: [], slabs: [] } : m, w, tol, {
        story: A().activeStory,
        from,
        ortho: A().ortho && t !== 'region' && t !== 'stairBox' && t !== 'landing' && t !== 'flight', // a box's opposite corner must not be locked level with the first
        underlay: A().show.underlay,
        only: snapKindsFor(t),
    });
    // a real point snap wins; otherwise line up with points hovered earlier
    if (t === 'region' || (s.kind !== 'none' && s.kind !== 'near' && s.kind !== 'ortho'))
        return s;
    const tr = trackSnap(w, P().tracks, tol);
    // on a line (beam, grid, edge) with one guide: take where the guide crosses that line, not the raw cursor
    if (tr && s.kind === 'near' && s.seg && tr.guides.length === 1) {
        const g = tr.guides[0], big = 1e7, vertical = tr.p.x === g.x && tr.p.y === w.y;
        const x = vertical
            ? segIntersect(s.seg[0], s.seg[1], { x: g.x, y: w.y - big }, { x: g.x, y: w.y + big })
            : segIntersect(s.seg[0], s.seg[1], { x: w.x - big, y: g.y }, { x: w.x + big, y: g.y });
        return x && dist(x.p, w) < 2 * tol ? { p: x.p, kind: 'track', guides: tr.guides } : s;
    }
    return tr ?? s;
}
const MAX_TRACKS = 4;
const TRACK_KINDS = ['intersection', 'column', 'end', 'mid'];
function liveText(from, to) {
    return `L=${fmt(dist(from, to))}  ∠${fmt(angleDeg(from, to), 1)}°  dx=${fmt(to.x - from.x)} dy=${fmt(to.y - from.y)}`;
}
export function onMove(screen) {
    let s = doSnap(screen);
    const t = A().tool;
    const p = P();
    if (p.mid?.guide) {
        const l = midLock(p.mid.guide, s.p);
        s = { p: l.p, kind: 'align' };
        if (l.vertical !== p.mid.vertical)
            p.set({ mid: { ...p.mid, vertical: l.vertical } });
    }
    const upd = { cursor: s.p, snap: s.kind === 'none' ? null : s };
    if (TRACK_KINDS.includes(s.kind) && t !== 'region') {
        const q = s.p;
        upd.tracks = [...p.tracks.filter((x) => x.x !== q.x || x.y !== q.y), q].slice(-MAX_TRACKS);
    }
    if (movePicking()) {
        const b = useMovePick.getState().base;
        if (b)
            Object.assign(upd, { rubber: [b], hint: liveText(b, s.p) });
        return p.set(upd);
    }
    if (picking()) {
        const h = beamPick(s.p, s.guides);
        upd.pick = h && { a: h.a, p: h.p, text: `${fmt(h.t * h.len / 1000, 3)} m · ${fmt(h.t, 3)} of ${fmt(h.len / 1000, 3)} m` };
        return p.set(upd);
    }
    if (s.kind !== 'none' && s.kind !== 'near' && s.kind !== 'ortho' && s.kind !== 'track')
        upd.track = s.p;
    const last = p.rubber[p.rubber.length - 1];
    if (last && (t === 'beam' || t === 'grid' || isPolyTool(t) || t === 'measure' || t === 'angle' || t === 'calibrate' || t === 'section'))
        upd.hint = liveText(last, s.p);
    if ((t === 'region' && !regionRect) || t === 'stairBox' || t === 'landing' || (t === 'flight' && !flightBox))
        if (p.rubber.length === 1)
            upd.box = { a: p.rubber[0], b: s.p };
    if (last && t === 'flight')
        upd.hint = flightBox ? flightHint(flightBox, last, s.p) : liveText(last, s.p);
    if (last && t === 'span')
        upd.hint = liveText(last, s.p);
    if (t === 'column' && !A().colAlign.picking && A().colAlign.mode !== 'off' && A().colAlign.ref) {
        const q = alignedColumnPoint(s.p);
        upd.cursor = q;
        upd.snap = { p: q, kind: 'align' };
    }
    if (t === 'beamOffset' && offsetSrc) {
        const w = viewport.toWorld(screen); // unsnapped: the side/distance follow the mouse
        upd.cursor = w;
        upd.snap = null;
        Object.assign(upd, offsetPreview(w, p.input));
    }
    if (t === 'beamOffset' && offsetU && !offsetGuide) {
        const w = viewport.toWorld(screen);
        upd.cursor = w;
        upd.snap = null;
        Object.assign(upd, pointOffsetPreview(w, p.input));
    }
    if (t === 'beamOffset' && offsetGuide) {
        const q = guidePoint(s.p);
        upd.cursor = q;
        upd.snap = { p: q, kind: 'align' };
        upd.hint = last ? `Beam end on the guide: ${liveText(last, q)}` : 'Click the beam START point on the guide.';
    }
    p.set(upd);
}
/**
 * Commit an edit that adds beams or moves beam ends; in Auto mode the new or reshaped beams then get
 * sections from their supports and span (see model/autoBeam), with the active beam section as the preferred width.
 * With “Split slabs at new beams” on, slabs those beams run across are first divided into the panels the beams make.
 */
export function commitBeams(fn) {
    let picked = '', cut = '';
    let sized = null;
    A().commit((m) => {
        let out = fn(m);
        if (out === m || (!A().autoBeam && !A().autoSplitSlabs))
            return out;
        const old = new Map(m.beams.map((b) => [b.id, b]));
        const reshaped = (b) => {
            const o = old.get(b.id);
            return !o || o.x1 !== b.x1 || o.y1 !== b.y1 || o.x2 !== b.x2 || o.y2 !== b.y2;
        };
        const ids = out.beams.filter(reshaped).map((b) => b.id);
        if (A().autoSplitSlabs) {
            const s = splitSlabsByBeams(out, slabsUnderBeams(out, ids));
            if (s.split)
                cut = `${s.split} slab${s.split > 1 ? 's' : ''} split into ${s.pieces} panels`;
            out = s.model;
        }
        if (!A().autoBeam)
            return out;
        const r = autoSizeBeams(out, ids, A().active.beam);
        const kinds = [...new Set([...r.sizes.values()].map((s) => `${s.section} (${RANK_NAME[s.rank]}${s.periphery ? ', GF periphery' : ''})`))];
        const note = noFitNote(r.sizes, A().active.beam);
        picked = (kinds.length > 3 ? `${r.sizes.size} beams sized` : kinds.join(', ')) + (note ? '.' + note : '');
        sized = { m: r.model, ids };
        return r.model;
    });
    const msg = [picked && `Auto: ${picked}`, cut].filter(Boolean).join(' · ');
    if (msg)
        toast(msg);
    if (sized)
        logAutoSizes(sized.m, sized.ids, A().active.beam);
}
/** The open stair as drawn (building cut to its box, plus the stair). */
const SM = () => asStair(planModel(A()));
function flightHint(box, a, b) {
    const f = flightFrom(SM(), box.a, box.b, dirOf(a, b), 0);
    return f ? `UP ${dirOf(a, b)} · ${flightText(f)}` : 'Too small for a flight in this direction.';
}
const flightText = (f) => `${f.n} risers × ${f.R} = ${fmt(f.n * f.R)} rise · going ${fmt((f.n - 1) * f.T)} · width ${fmt(f.width)}`;
/** Offset preview: side from the cursor, distance typed or (rounded to 50) from the cursor. */
function offsetPreview(w, input) {
    const src = offsetSrc;
    const d = side(w, src[0], src[1]) > 0 ? 1 : -1;
    const typed = parseFloat(input);
    const off = !isNaN(typed) ? Math.abs(typed) : Math.round(distToSegLine(w, src) / 50) * 50;
    return { offsetLine: offsetSeg(src[0], src[1], d * off), hint: `Offset = ${fmt(off)}  (type a distance + Enter, or click)` };
}
/** Point mode: the base moved `off` along the chosen axis; distance typed or (rounded to 50) from the cursor. */
function pointOffsetPreview(w, input) {
    const b = offsetBase, u = offsetU;
    const typed = parseFloat(input);
    const off = !isNaN(typed) ? Math.abs(typed) : Math.round(Math.abs((w.x - b.x) * u.x + (w.y - b.y) * u.y) / 50) * 50;
    const q = { x: b.x + u.x * off, y: b.y + u.y * off };
    return { offsetLine: [b, q], guide: { p: q, d: { x: -u.y, y: u.x } }, hint: `Offset = ${fmt(off)} along ${axisName(u)}  (type a distance + Enter, or click)` };
}
const axisName = (u) => (u.x > 0 ? '+X' : u.x < 0 ? '-X' : u.y > 0 ? '+Y' : '-Y');
/** Fix the point-mode offset: keep its guide and wait for the beam start and end on it. */
function setOffsetGuide(guide) {
    offsetGuide = guide;
    P().set({ offsetLine: null, guide, input: '', rubber: [], hint: `Guide ${guide.d.x ? 'horizontal' : 'vertical'}: click the beam START point on the guide.` });
}
/** Lock a point onto the offset guide; near a grid/beam crossing it snaps to that crossing. */
function guidePoint(pt) {
    const { p: g, d } = offsetGuide;
    const t = (pt.x - g.x) * d.x + (pt.y - g.y) * d.y;
    const q = { x: g.x + d.x * t, y: g.y + d.y * t };
    const far = 1e7; // guide treated as unbounded
    const a = { x: g.x - d.x * far, y: g.y - d.y * far }, b = { x: g.x + d.x * far, y: g.y + d.y * far };
    const m = A().model;
    const segs = [...m.grids, ...m.beams.filter((x) => x.story === A().activeStory)].map((e) => [{ x: e.x1, y: e.y1 }, { x: e.x2, y: e.y2 }]);
    let best = q, bd = SNAP_PX / viewport.k;
    for (const [s1, s2] of segs) {
        const x = segIntersect(a, b, s1, s2);
        if (x && dist(x.p, q) < bd)
            (bd = dist(x.p, q)), (best = x.p);
    }
    return best;
}
/** Typing in the on-canvas offset field: redraw the preview with the typed distance at once. */
export function setOffsetInput(input) {
    const p = P();
    if (offsetU && !offsetGuide)
        return p.set({ input, ...pointOffsetPreview(p.cursor ?? offsetBase, input) });
    if (!offsetSrc)
        return p.set({ input });
    p.set({ input, ...offsetPreview(p.cursor ?? offsetSrc[0], input) });
}
const distToSegLine = (p, [a, b]) => Math.abs(side(p, a, b)) / (dist(a, b) || 1);
/** Called with a snapped world point on a primary click. */
export function onClick(pt) {
    const t = A().tool;
    const p = P();
    const commit = A().commit;
    if (DRAW_TOOLS.includes(t) && useUnderlay.getState().setupMode && useUnderlay.getState().kind === 'dxf')
        return toast('Untick “Show whole DXF (setup)” before drawing: the setup view uses raw DXF coordinates.');
    if (p.mid) {
        const { pts, guide } = p.mid;
        if (!guide) {
            const two = [...pts, pt];
            if (two.length < 2)
                return p.set({ mid: { pts: two, guide: null }, hint: 'Mid between two points: click the second point.' });
            return p.set({ mid: { pts: two, guide: { x: (two[0].x + two[1].x) / 2, y: (two[0].y + two[1].y) / 2 } }, hint: 'Locked to the midpoint guide (move up/down for vertical, sideways for horizontal): click to place the point.' });
        }
        pt = midLock(guide, pt).p;
        p.set({ mid: null, hint: hints[t] });
    }
    switch (t) {
        case 'grid': {
            if (!p.rubber.length)
                return p.set({ rubber: [pt] });
            const a = p.rubber[0];
            if (dist(a, pt) < 1)
                return;
            commit((m) => {
                const g = makeGrid(a, pt, '');
                g.label = nextGridLabel(m.grids, g.dir);
                return { ...m, grids: [...m.grids, g] };
            });
            return p.set({ rubber: [] });
        }
        case 'column': {
            const al = A().colAlign;
            if (al.picking) {
                A().setColAlign({ ref: pt, picking: false, mode: al.mode === 'off' ? 'x' : al.mode });
                P().set({ hint: 'Reference point set. Columns now line up with it — move along the guide line and click.' });
                return;
            }
            const q = alignedColumnPoint(pt);
            commit((m) => addColumns(m, [q], drawStories(), A().active.column, A().columnAngle, drawDz()));
            return;
        }
        case 'beam': {
            if (!p.rubber.length)
                return p.set({ rubber: [pt] });
            const a = p.rubber[p.rubber.length - 1];
            commitBeams((m) => addBeams(m, [[a, pt]], drawStories(), A().active.beam, drawDz()));
            return p.set({ rubber: [pt] });
        }
        case 'beamOffset': {
            if (offsetGuide) {
                const q = guidePoint(pt);
                if (!p.rubber.length)
                    return p.set({ rubber: [q], hint: 'Click the beam END point on the guide.' });
                if (dist(p.rubber[0], q) < 1)
                    return;
                commitBeams((m) => addBeams(m, [[p.rubber[0], q]], drawStories(), A().active.beam, drawDz()));
                return resetTool();
            }
            if (offsetU)
                return p.guide && setOffsetGuide(p.guide);
            if (offsetBase)
                return pickOffsetDirection(pt);
            if (!offsetSrc)
                return pickOffsetSource(pt);
            if (p.offsetLine)
                createOffsetBeam(p.offsetLine);
            return;
        }
        case 'slab': {
            const m = A().model;
            const story = A().activeStory;
            // on a reference plane, only its own beams close a bay
            const segs = planModel(A()).beams.filter((b) => b.story === story).map((b) => [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }]);
            let bay = findBay(segs, pt);
            if (!bay)
                bay = findBay(gridSegs(m), pt);
            if (!bay)
                return toast('No closed bay found here. Use “Draw slab” to draw it.');
            for (const st of drawStories())
                commit((mm) => addSlab(mm, bay, st, A().active.slab, drawDz()));
            return;
        }
        case 'panel': {
            const story = A().activeStory;
            const segs = A().model.beams.filter((b) => b.story === story).map((b) => [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }]);
            const bay = findBay(segs, pt);
            if (!bay) {
                p.set({ measure: null, panel: null });
                return toast('No panel closed by beams here.');
            }
            if (bay.length !== 4)
                toast(`${bay.length}-sided panel: Lx and Ly are taken from its enclosing rectangle.`);
            return p.set({ measure: { pts: [...bay, bay[0]], text: '' }, panel: panelSize(bay) });
        }
        case 'slabDraw':
        case 'area': {
            if (p.rubber.length >= 3 && dist(pt, p.rubber[0]) < SNAP_PX / viewport.k)
                return finishPolygon();
            return p.set({ rubber: [...p.rubber, pt] });
        }
        case 'section': {
            if (!p.rubber.length)
                return p.set({ rubber: [pt] });
            if (dist(p.rubber[0], pt) < 1)
                return;
            const a = p.rubber[0];
            let id = '';
            commit((m) => {
                const r = addSection(m, A().activeStory, a, pt);
                id = r.id;
                return r.m;
            });
            useBath.getState().setActive(id);
            resetTool();
            return A().setPanel('section');
        }
        case 'measure': {
            const pts = [...p.rubber, pt];
            return p.set({ rubber: pts, measure: { pts, text: measureText(pts) } });
        }
        case 'angle': {
            const pts = [...p.rubber, pt];
            if (pts.length === 3) {
                let a = angleDeg(pts[1], pts[2]) - angleDeg(pts[1], pts[0]);
                a = Math.abs(((a + 540) % 360) - 180);
                return p.set({ rubber: [], measure: { pts, text: `Angle = ${fmt(a, 2)}°` } });
            }
            return p.set({ rubber: pts, measure: null });
        }
        case 'origin':
            return moveModelToOrigin(pt);
        case 'region': {
            if (!regionRect) {
                if (!p.rubber.length)
                    return p.set({ rubber: [pt], hint: 'Click the opposite corner.' });
                regionRect = { a: p.rubber[0], b: pt };
                return p.set({ rubber: [], box: regionRect, hint: 'Click the reference point (e.g. grid A/1) that maps to the model origin.' });
            }
            const rect = regionRect;
            regionRect = null;
            p.set({ box: null });
            if (!redrawId)
                return openDialog({ kind: 'region', rect, ref: pt });
            const u = useUnderlay.getState();
            const id = redrawId;
            u.set({ regions: u.regions.map((r) => (r.id === id ? { ...r, rect: rectOf(rect.a, rect.b), ref: pt } : r)), setupMode: false });
            saveUnderlayMeta();
            setTool('select');
            requestAnimationFrame(() => fitAll());
            toast(`Region redrawn for ${u.regions.find((r) => r.id === id)?.stories.join(', ')}. Its new reference point is the model origin (0,0).`);
            return;
        }
        case 'flight': {
            if (!p.rubber.length)
                return p.set({ rubber: [pt] });
            const a = p.rubber[0];
            if (!flightBox) {
                if (Math.abs(pt.x - a.x) < 100 || Math.abs(pt.y - a.y) < 100)
                    return toast('Flight box is too small.');
                flightBox = { a, b: pt };
                return p.set({ rubber: [], box: flightBox, hint: 'Click the start point, then the end point, to show the UP direction.' });
            }
            const m = SM();
            const f = flightFrom(m, flightBox.a, flightBox.b, dirOf(a, pt), 0);
            if (!f)
                return toast(`A flight needs at least one tread (${m.stair.T} mm) along the UP direction and a width of 300 mm across it.`);
            f.z0 = planZ(A()); // starts on the plan level in view (story level or reference plane)
            commitStair((mm) => ({ ...mm, flights: [...mm.flights, f] }));
            A().setSelection([f.id]);
            flightBox = null;
            return p.set({ rubber: [], box: null, hint: hints.flight });
        }
        case 'landing': {
            if (!p.rubber.length)
                return p.set({ rubber: [pt] });
            const a = p.rubber[0];
            if (Math.abs(pt.x - a.x) < 100 || Math.abs(pt.y - a.y) < 100)
                return toast('Landing is too small.');
            const m = SM();
            const l = { id: uid(), name: nextNames(m.landings.map((x) => x.name), 'L')(), x: Math.min(a.x, pt.x), y: Math.min(a.y, pt.y), w: Math.abs(pt.x - a.x), h: Math.abs(pt.y - a.y), t: m.stair.tl, z: planZ(A()) };
            const r = landingRect(l);
            // level of a flight whose top ends in it: only flights topping out on this plan level (stacked stairs repeat the plan),
            // and of those the one nearest the level (a box can also swallow a short flight up to a reference plane)
            const storyTop = l.z, levels = planLevels(A(), m);
            let best = null;
            for (const f of m.flights) {
                const F = frame(f), top = f.z0 + F.H, mx = F.O[0] + F.u[0] * F.L + (F.v[0] * F.w) / 2, my = F.O[1] + F.u[1] * F.L + (F.v[1] * F.w) / 2;
                if (levelOf(levels, top) !== levelOf(levels, storyTop) || mx < r.x0 - 20 || mx > r.x1 + 20 || my < r.y0 - 20 || my > r.y1 + 20)
                    continue;
                if (best === null || Math.abs(top - storyTop) < Math.abs(best - storyTop))
                    best = top;
            }
            l.z = best ?? storyTop;
            commitStair((mm) => ({ ...mm, landings: [...mm.landings, l] }));
            A().setSelection([l.id]);
            return p.set({ rubber: [], box: null });
        }
        case 'span': {
            if (!p.rubber.length)
                return p.set({ rubber: [pt] });
            const a = p.rubber[0];
            if (dist(a, pt) < 100)
                return;
            const m = SM();
            const sp = { id: uid(), name: nextNames(m.spans.map((x) => x.name), 'S')(), story: designStory(A()), x1: a.x, y1: a.y, x2: pt.x, y2: pt.y, width: m.stair.width };
            const f = m.flights.find((f) => clip(sp.x1, sp.y1, sp.x2, sp.y2, frame(f).r));
            if (f)
                sp.width = f.width;
            commitStair((mm) => ({ ...mm, spans: [...mm.spans, sp] }));
            A().setSelection([sp.id]);
            return p.set({ rubber: [] });
        }
        case 'stairBox': {
            if (!p.rubber.length)
                return p.set({ rubber: [pt], hint: 'Click the opposite corner of the stair box.' });
            const a = p.rubber[0];
            resetTool();
            return addStair(a, pt);
        }
        case 'calibrate': {
            const st = A().activeStory;
            const isDxf = useUnderlay.getState().kind === 'dxf';
            const sh = sheetFor(st);
            if (!isDxf && !sh)
                return toast(`No PDF page assigned to ${st}.`);
            if (calibStage === 'dist') {
                if (calibPts.length === 2)
                    calibPts = []; // a third click starts a new reference line
                calibPts.push(pt);
                p.set({ rubber: calibPts.length === 2 ? [] : [...calibPts], measure: calibPts.length === 2 ? { pts: [...calibPts], text: '' } : null });
                if (calibPts.length === 2) {
                    const cur = dist(calibPts[0], calibPts[1]);
                    p.set({ hint: `Reference line is ${fmt(cur)} units now. Type its real length in mm and press Enter.` });
                    document.getElementById('cmd')?.focus();
                }
                return;
            }
            // ref stage (PDF only): world → PDF point
            if (!sh)
                return;
            const u = useUnderlay.getState();
            const pdfPt = { x: pt.x / sh.s + sh.ref.x, y: pt.y / sh.s + sh.ref.y };
            u.set({ sheets: u.sheets.map((x) => (x.story === st ? { ...x, ref: pdfPt } : x)) });
            saveUnderlayMeta();
            toast('Reference point set. That point is now the model origin (0,0) for this story.');
            setTool('select');
            return;
        }
    }
}
function measureText(pts) {
    let tot = 0;
    for (let i = 1; i < pts.length; i++)
        tot += dist(pts[i - 1], pts[i]);
    if (pts.length < 2)
        return '';
    const a = pts[pts.length - 2], b = pts[pts.length - 1];
    return `${pts.length > 2 ? `Total ${fmt(tot)} | ` : ''}L=${fmt(dist(a, b))}  dx=${fmt(b.x - a.x)}  dy=${fmt(b.y - a.y)}  ∠${fmt(angleDeg(a, b), 2)}°`;
}
function pickOffsetSource(pt) {
    const m = A().model;
    const tol = SNAP_PX / viewport.k;
    let best = null, bd = tol, isGrid = false;
    for (const b of m.beams) {
        if (b.story !== A().activeStory)
            continue;
        const a = { x: b.x1, y: b.y1 }, c = { x: b.x2, y: b.y2 };
        const d = distToSeg(pt, a, c);
        if (d < bd)
            (bd = d), (best = [a, c]), (isGrid = false);
    }
    for (const g of m.grids) {
        const a = { x: g.x1, y: g.y1 }, c = { x: g.x2, y: g.y2 };
        const d = distToSeg(pt, a, c);
        if (d < bd)
            (bd = d), (best = [a, c]), (isGrid = true);
    }
    if (!best) {
        offsetBase = pt;
        return P().set({ rubber: [pt], hint: 'Offset from point: WAITING FOR DIRECTION — click the 1st direction point.' });
    }
    offsetSrc = best;
    offsetFromGrid = isGrid;
    P().set({ hint: 'Move to the side, type a distance + Enter, or click.' });
}
/** Two clicks after an offset base point: their direction becomes a reference line through the base, as long as the two clicks are apart. */
function pickOffsetDirection(pt) {
    if (!offsetDir.length) {
        offsetDir = [pt];
        return P().set({ rubber: [pt], hint: 'Offset from point: WAITING FOR DIRECTION — click the 2nd direction point.' });
    }
    if (dist(offsetDir[0], pt) < 1)
        return toast('Click the 2nd direction point away from the 1st.');
    const v = sub(pt, offsetDir[0]);
    // the offset runs along the nearer axis: ±X gives a vertical guide, ±Y a horizontal one
    offsetU = Math.abs(v.x) >= Math.abs(v.y) ? { x: Math.sign(v.x), y: 0 } : { x: 0, y: Math.sign(v.y) };
    P().set({ rubber: [], hint: `Offset along ${axisName(offsetU)}: type a distance + Enter, or click.` });
}
function createOffsetBeam(line) {
    let [a, b] = line;
    if (offsetFromGrid) {
        // trim to the first/last crossing grid
        const m = A().model;
        const ts = [];
        for (const g of m.grids) {
            const x = segIntersect(a, b, { x: g.x1, y: g.y1 }, { x: g.x2, y: g.y2 });
            if (x)
                ts.push(x.t);
        }
        if (ts.length >= 2) {
            const t0 = Math.min(...ts), t1 = Math.max(...ts);
            const d = sub(b, a);
            [a, b] = [add(a, { x: d.x * t0, y: d.y * t0 }), add(a, { x: d.x * t1, y: d.y * t1 })];
        }
    }
    commitBeams((m) => addBeams(m, [[a, b]], drawStories(), A().active.beam, drawDz()));
    resetTool(); // back to picking a new source; also drops the on-canvas offset field
}
export function finishPolygon() {
    const p = P();
    const t = A().tool;
    const pts = p.rubber;
    if (pts.length < 3)
        return;
    if (t === 'slabDraw') {
        for (const st of drawStories())
            A().commit((m) => addSlab(m, pts, st, A().active.slab, drawDz()));
        p.set({ rubber: [] });
    }
    else if (t === 'area') {
        let per = 0;
        for (let i = 0; i < pts.length; i++)
            per += dist(pts[i], pts[(i + 1) % pts.length]);
        p.set({ rubber: [], measure: { pts: [...pts, pts[0]], text: `Area = ${fmt(Math.abs(polyArea(pts)) / 1e6, 3)} m²   Perimeter = ${fmt(per)} mm` } });
    }
}
/** Typed command-line input (Enter). */
export function onInput(text) {
    const t = A().tool;
    const p = P();
    p.set({ input: '' });
    if (t === 'beamOffset' && offsetU && !offsetGuide) {
        const d = parseFloat(text);
        if (isNaN(d))
            return;
        return setOffsetGuide(pointOffsetPreview(offsetBase, text).guide);
    }
    if (t === 'beamOffset' && offsetSrc) {
        const d = parseFloat(text);
        if (isNaN(d))
            return;
        const cur = p.cursor ?? offsetSrc[0];
        const sgn = side(cur, offsetSrc[0], offsetSrc[1]) > 0 ? 1 : -1;
        createOffsetBeam(offsetSeg(offsetSrc[0], offsetSrc[1], sgn * d));
        return;
    }
    if (t === 'calibrate' && calibStage === 'dist' && calibPts.length === 2) {
        const real = parseFloat(text);
        if (!(real > 0))
            return toast('Enter a positive distance in mm.');
        const st = A().activeStory;
        const u = useUnderlay.getState();
        const cur = dist(calibPts[0], calibPts[1]);
        if (u.kind === 'dxf') {
            const f = real / cur;
            rescaleDxf(u.dxfScale * f);
            // the drawing grew by f around the origin; shrink the zoom by f so the screen picture stays put
            viewport.k /= f;
            viewport.changed();
            const m = A().model;
            const drawn = m.grids.length + m.columns.length + m.beams.length + m.slabs.length;
            toast(`DXF scale set: 1 drawing unit = ${fmt(u.dxfScale * f, 4)} mm.` + (drawn ? ' Elements already drawn were not rescaled.' : ''));
            calibPts = [];
            setTool('select');
            return;
        }
        u.set({ sheets: u.sheets.map((x) => (x.story === st ? { ...x, s: (x.s * real) / cur } : x)) });
        saveUnderlayMeta();
        calibPts = [];
        calibStage = 'ref';
        p.set({ rubber: [], hint: 'Scale set. Now click the reference point (e.g. grid A/1) → model origin.' });
        return;
    }
    // point tools: relative to last rubber point, else to the tracked snap point
    const last = p.rubber[p.rubber.length - 1] ?? p.track;
    if (!last)
        return toast('Hover a snap point first to use as the base for typed input.');
    const dir = p.cursor ? angleDeg(last, p.cursor) : 0;
    const rel = parseRelative(text, dir);
    if (!rel)
        return toast('Use dx,dy  or  @dist<angle  or  a length.');
    onClick(add(last, rel));
}
/** Re-pick an existing region's box and reference point, keeping its stories. */
export function redrawRegion(id) {
    setTool('region');
    if (useUnderlay.getState().kind !== 'dxf')
        return;
    redrawId = id;
    resetTool();
}
// ---------- frame load distance pick ----------
/** The plan is picking a value for a dialog (frame load distance or move displacement) instead of running the tool. */
export const picking = () => !!useFramePick.getState().done || movePicking();
/** The selected beam on the active story nearest to `w`, and where `w` falls along it from its start. */
function beamPick(w, guides) {
    const { model, selection, activeStory } = A();
    const sel = new Set(selection);
    let best = null;
    for (const b of model.beams) {
        if (b.story !== activeStory || !sel.has(b.id))
            continue;
        const a = { x: b.x1, y: b.y1 };
        const q = projectOnSeg(w, a, { x: b.x2, y: b.y2 });
        const d = dist(w, q.p);
        if (!best || d < best.d)
            best = { a, p: q.p, t: q.t, len: dist(a, { x: b.x2, y: b.y2 }), d, e: { x: b.x2, y: b.y2 } };
    }
    // one alignment guide: take where its line crosses the beam, not the cursor's square projection (differs on skewed beams)
    const g = guides?.length === 1 ? guides[0] : null;
    if (best && g) {
        const vert = w.x === g.x;
        const den = vert ? best.e.x - best.a.x : best.e.y - best.a.y;
        const t = den ? (vert ? g.x - best.a.x : g.y - best.a.y) / den : NaN;
        if (t >= 0 && t <= 1)
            Object.assign(best, { t, p: { x: best.a.x + (best.e.x - best.a.x) * t, y: best.a.y + (best.e.y - best.a.y) * t } });
    }
    return best;
}
/** Start picking a distance along a selected beam; the dialog hides until a point is picked or Esc. */
export function startFramePick(done, hint = 'Click a point along a selected beam: its distance from the beam start fills the dialog.') {
    const { model, selection, activeStory } = A();
    if (!model.beams.some((b) => b.story === activeStory && selection.includes(b.id)))
        return toast(`Select a beam on ${activeStory} to pick along (a column has no length in plan).`);
    useFramePick.setState({ done });
    P().set({ hint: `${hint} Esc or right-click returns without it.` });
}
export function endFramePick() {
    useFramePick.setState({ done: null });
    P().set({ pick: null, snap: null });
    resetTool();
}
/** A primary click while picking: hand the position along the nearest selected beam to the dialog. */
export function finishFramePick(screen) {
    if (movePicking())
        return clickMovePick(screen);
    const s = doSnap(screen);
    const h = beamPick(s.p, s.guides);
    const done = useFramePick.getState().done;
    endFramePick();
    if (h && done)
        done(h.t, h.len);
}
// ---------- move displacement pick ----------
export const movePicking = () => !!useMovePick.getState().done;
/** Start picking a move as two points in the plan (base, then destination); the dialog hides until both are picked or Esc. */
export function startMovePick(done) {
    useMovePick.setState({ done, base: null });
    P().set({ rubber: [], hint: 'Move: click the base point (snaps to grids, columns, beam ends...). Esc or right-click returns without it.' });
}
export function endMovePick() {
    useMovePick.setState({ done: null, base: null });
    P().set({ snap: null });
    resetTool();
}
function clickMovePick(screen) {
    const pt = doSnap(screen).p;
    const { base, done } = useMovePick.getState();
    if (!base) {
        useMovePick.setState({ base: pt });
        P().set({ rubber: [pt], hint: 'Move: click the destination point; dx and dy from the base point fill the dialog.' });
        return;
    }
    endMovePick();
    done?.(pt.x - base.x, pt.y - base.y);
}
export function onCancel() {
    if (midPicking())
        return P().set({ mid: null, hint: hints[A().tool] }); // keeps a beam chain in progress
    if (movePicking())
        return endMovePick();
    if (picking())
        return endFramePick();
    const p = P();
    if (p.rubber.length || p.measure || p.panel || offsetSrc || offsetBase || regionRect || p.box)
        return resetTool();
    if (A().tool !== 'select')
        setTool('select');
    else
        A().setSelection([]);
}
/** Column tool window: fill grid intersections inside the screen box. */
export function fillIntersections(a, b) {
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
    const pts = cachedIntersections(A().model.grids).filter((w) => {
        const s = viewport.toScreen(w);
        return s.x >= minX && s.x <= maxX && s.y >= minY && s.y <= maxY;
    });
    if (!pts.length)
        return toast('No grid intersections in the window.');
    A().commit((m) => addColumns(m, pts, drawStories(), A().active.column, A().columnAngle, drawDz()));
    toast(`Placed columns at ${pts.length} intersections.`);
}
/** Span axis midpoint and unit normal. */
function spanMid(sp) {
    const L = Math.hypot(sp.x2 - sp.x1, sp.y2 - sp.y1) || 1;
    return { c: { x: (sp.x1 + sp.x2) / 2, y: (sp.y1 + sp.y2) / 2 }, n: { x: -(sp.y2 - sp.y1) / L, y: (sp.x2 - sp.x1) / L } };
}
/** A span's grips: its two ends (the end edge midpoints) and the midpoints of its two long sides. */
export function spanGrips(sp) {
    const { c, n } = spanMid(sp), h = sp.width / 2;
    return [
        [{ id: sp.id, end: 1 }, { x: sp.x1, y: sp.y1 }],
        [{ id: sp.id, end: 2 }, { x: sp.x2, y: sp.y2 }],
        [{ id: sp.id, side: 1 }, { x: c.x + n.x * h, y: c.y + n.y * h }],
        [{ id: sp.id, side: -1 }, { x: c.x - n.x * h, y: c.y - n.y * h }],
    ];
}
/** The grip under the cursor: an end of a selected beam (active story) or grid, or a grip of a selected flight, landing or span (inside a stair, where beams and grids have none). */
export function gripAt(screen) {
    const { selection, activeStory, activeStair } = A();
    const model = SM();
    const s = new Set(selection);
    const w = viewport.toWorld(screen);
    let best = null, bd = 7 / viewport.k;
    const near = (q, g) => {
        const d = dist(w, q);
        if (d < bd)
            (bd = d), (best = g);
    };
    if (!activeStair) {
        for (const b of model.beams)
            if (s.has(b.id) && b.story === activeStory)
                for (const end of [1, 2])
                    near(end === 1 ? { x: b.x1, y: b.y1 } : { x: b.x2, y: b.y2 }, { id: b.id, end });
        for (const g of model.grids)
            if (s.has(g.id))
                for (const end of [1, 2])
                    near(end === 1 ? { x: g.x1, y: g.y1 } : { x: g.x2, y: g.y2 }, { id: g.id, end });
        for (const sl of model.slabs)
            if (s.has(sl.id) && sl.story === activeStory)
                slabGrips(sl.pts).forEach((q, vtx) => near(q, { id: sl.id, vtx }));
    }
    const onPlan = stairPlanModel(A());
    for (const l of onPlan.landings)
        if (s.has(l.id)) {
            rectPts(landingRect(l)).forEach((q, corner) => near(q, { id: l.id, corner }));
            landingSides(l).forEach((q, lside) => near(q, { id: l.id, lside }));
        }
    for (const sp of onPlan.spans)
        if (s.has(sp.id))
            for (const [g, q] of spanGrips(sp))
                near(q, g);
    for (const f of onPlan.flights)
        if (s.has(f.id))
            for (const [edge, q] of Object.entries(flightGrips(f)))
                near(q, { id: f.id, edge });
    return best;
}
/** Snapped position for a dragged grip; the element itself is left out so it can't snap to its own end or line. A grid end stays on the grid's line. */
function gripSnap(g, screen) {
    const m = stairPlanModel(A());
    const snapAt = (mm, from, ortho = false) => snapPoint(mm, viewport.toWorld(screen), SNAP_PX / viewport.k, { story: A().activeStory, from, ortho, underlay: A().show.underlay });
    if ('vtx' in g) {
        const sl = m.slabs.find((x) => x.id === g.id);
        if (!sl)
            return null;
        const fixed = slabGrips(sl.pts)[g.vtx];
        const s = snapAt({ ...m, slabs: m.slabs.filter((x) => x.id !== g.id) }, fixed);
        const poly = reshapeSlab(sl.pts, g.vtx, s.p);
        return { s, fixed, p: s.p, poly: [...poly, poly[0]] };
    }
    if ('corner' in g) {
        const l = m.landings.find((x) => x.id === g.id);
        if (!l)
            return null;
        const fixed = rectPts(landingRect(l))[(g.corner + 2) % 4];
        const s = snapAt({ ...m, landings: m.landings.filter((x) => x.id !== g.id) }, fixed);
        return { s, fixed, p: s.p };
    }
    if ('lside' in g) {
        const l = m.landings.find((x) => x.id === g.id);
        if (!l)
            return null;
        const s = snapAt({ ...m, landings: m.landings.filter((x) => x.id !== g.id) }, landingSides(l)[(g.lside + 2) % 4]);
        // only the dragged side moves: the preview runs between the reshaped landing's opposite side midpoints
        const sides = landingSides(reshapeLanding(l, g.lside, s.p));
        return { s, fixed: sides[(g.lside + 2) % 4], p: sides[g.lside] };
    }
    if ('edge' in g) {
        const f = m.flights.find((x) => x.id === g.id);
        if (!f)
            return null;
        const s = snapAt({ ...m, flights: m.flights.filter((x) => x.id !== g.id) }, flightGrips(f)[OPPOSITE[g.edge]]);
        // whole treads / whole mm: the preview runs between the reshaped flight's opposite grips
        const nf = reshapeFlight(f, g.edge, s.p);
        return { s, fixed: flightGrips(nf)[OPPOSITE[g.edge]], p: flightGrips(nf)[g.edge] };
    }
    if ('side' in g) {
        const sp = m.spans.find((x) => x.id === g.id);
        if (!sp)
            return null;
        const { c, n } = spanMid(sp);
        const s = snapAt(m, c);
        // width stays centred on the axis: both sides move by the cursor's distance from it
        const d = Math.abs((s.p.x - c.x) * n.x + (s.p.y - c.y) * n.y);
        return { s, fixed: { x: c.x - n.x * d, y: c.y - n.y * d }, p: { x: c.x + n.x * d, y: c.y + n.y * d } };
    }
    const b = m.beams.find((x) => x.id === g.id);
    const gr = b ? undefined : m.grids.find((x) => x.id === g.id);
    const e = b ?? gr ?? m.spans.find((x) => x.id === g.id);
    if (!e)
        return null;
    const fixed = g.end === 1 ? { x: e.x2, y: e.y2 } : { x: e.x1, y: e.y1 };
    const s = snapAt({ ...m, beams: m.beams.filter((x) => x.id !== g.id), grids: m.grids.filter((x) => x.id !== g.id) }, fixed, !gr && A().ortho);
    return { s, fixed, p: gr ? onGridLine(gr, s.p) : s.p };
}
export function gripMove(g, screen) {
    const r = gripSnap(g, screen);
    if (!r)
        return;
    const f = 'edge' in g && SM().flights.find((x) => x.id === g.id);
    const hint = f ? flightText(reshapeFlight(f, g.edge, r.p)) : liveText(r.fixed, r.p);
    P().set({ grip: r.poly ?? [r.fixed, r.p], cursor: r.p, snap: r.s.kind === 'none' ? null : r.s, hint });
}
export function gripDrop(g, screen) {
    const r = gripSnap(g, screen);
    P().set({ grip: null, snap: null, hint: hints.select });
    if (!r)
        return;
    if ('vtx' in g) {
        const pts = r.poly.slice(0, -1);
        if (Math.abs(polyArea(pts)) < 10_000)
            return toast('Slab is too small.');
        return A().commit((m) => ({ ...m, slabs: m.slabs.map((x) => (x.id === g.id ? { ...x, pts } : x)) }));
    }
    if ('corner' in g) {
        const { fixed: a, p: b } = r;
        if (Math.abs(b.x - a.x) < 100 || Math.abs(b.y - a.y) < 100)
            return toast('Landing is too small.');
        return commitStair((m) => ({ ...m, landings: m.landings.map((l) => (l.id === g.id ? { ...l, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) } : l)) }));
    }
    if ('lside' in g) {
        const l = SM().landings.find((x) => x.id === g.id);
        const nl = l && reshapeLanding(l, g.lside, r.s.p);
        if (!nl)
            return;
        if (nl.w < 100 || nl.h < 100)
            return toast('Landing is too small.');
        return commitStair((m) => ({ ...m, landings: m.landings.map((x) => (x.id === g.id ? nl : x)) }));
    }
    if ('edge' in g)
        return commitStair((m) => ({ ...m, flights: m.flights.map((f) => (f.id === g.id ? reshapeFlight(f, g.edge, r.p) : f)) }));
    const editSpan = (f) => commitStair((m) => ({ ...m, spans: m.spans.map((x) => (x.id === g.id ? { ...x, ...f(x), auto: false } : x)) }));
    if ('side' in g) {
        const w = Math.round(dist(r.fixed, r.p));
        return w < 100 ? toast('Span is too narrow.') : editSpan(() => ({ width: w }));
    }
    if (dist(r.fixed, r.p) < 1)
        return toast('An element needs two different end points.');
    if (SM().spans.some((x) => x.id === g.id))
        return editSpan(() => (g.end === 1 ? { x1: r.p.x, y1: r.p.y } : { x2: r.p.x, y2: r.p.y }));
    if (A().model.grids.some((x) => x.id === g.id))
        return A().commit((m) => setGridEnd(m, g.id, g.end, r.p));
    commitBeams((m) => setBeamEnd(m, g.id, g.end, r.p));
}
export function gripCancel() {
    P().set({ grip: null, snap: null, hint: hints.select });
}
export function hitTest(m, screen, story) {
    const w = viewport.toWorld(screen);
    const tol = 8 / viewport.k;
    // nodes win over the column under them, but only within a few px of the node itself
    if (A().show.nodes) {
        let best = null, bd = 6 / viewport.k;
        for (const n of cachedStoryNodes(m, story)) {
            const d = dist(n, w);
            if (d < bd)
                (bd = d), (best = n.id);
        }
        if (best)
            return best;
    }
    const secs = new Map(m.frameSections.map((s) => [s.name, s]));
    for (const c of m.columns)
        if (columnOn(m, c, story)) {
            const ol = columnOutline(c, secs.get(c.section));
            if (dist(c, w) < tol || insidePoly(w, ol))
                return c.id;
        }
    let best = null, bd = tol;
    for (const b of m.beams)
        if (b.story === story) {
            const d = distToSeg(w, { x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 });
            if (d < bd)
                (bd = d), (best = b.id);
        }
    if (best)
        return best;
    const sm = asStair(m);
    for (const sp of sm.spans) // m is stairPlanModel: only the plan level's flights, landings and spans
     {
        const d = distToSeg(w, { x: sp.x1, y: sp.y1 }, { x: sp.x2, y: sp.y2 });
        if (d < bd)
            (bd = d), (best = sp.id);
    }
    if (best)
        return best;
    const inR = (r) => w.x >= r.x0 && w.x <= r.x1 && w.y >= r.y0 && w.y <= r.y1;
    for (const f of sm.flights)
        if (inR(frame(f).r))
            return f.id;
    for (const l of sm.landings)
        if (inR(landingRect(l)))
            return l.id;
    for (const g of m.grids) {
        const d = distToSeg(w, { x: g.x1, y: g.y1 }, { x: g.x2, y: g.y2 });
        if (d < bd)
            (bd = d), (best = g.id);
    }
    if (best)
        return best;
    if (A().show.slabs)
        for (const s of m.slabs)
            if (s.story === story && insidePoly(w, s.pts))
                return s.id;
    return null;
}
function insidePoly(p, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[i], b = pts[j];
        if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
            inside = !inside;
    }
    return inside;
}
/** Window (fully inside) or crossing (touching) selection, tested in screen space so view rotation is respected. */
export function boxSelect(m, a, b, story, crossing) {
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
    const inB = (s) => s.x >= minX && s.x <= maxX && s.y >= minY && s.y <= maxY;
    const corners = [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
    ];
    const segHits = (p, q) => {
        if (inB(p) || inB(q))
            return true;
        for (let i = 0; i < 4; i++)
            if (segIntersect(p, q, corners[i], corners[(i + 1) % 4]))
                return true;
        return false;
    };
    const test = (pts, closed) => {
        const s = pts.map((p) => viewport.toScreen(p));
        if (!crossing)
            return s.every(inB);
        const n = closed ? s.length : s.length - 1;
        for (let i = 0; i < n; i++)
            if (segHits(s[i], s[(i + 1) % s.length]))
                return true;
        return s.length === 1 && inB(s[0]);
    };
    const ids = [];
    for (const c of m.columns)
        if (columnOn(m, c, story) && test([c], false))
            ids.push(c.id);
    for (const bm of m.beams)
        if (bm.story === story && test([{ x: bm.x1, y: bm.y1 }, { x: bm.x2, y: bm.y2 }], false))
            ids.push(bm.id);
    for (const s of m.slabs)
        if (s.story === story && test(s.pts, true))
            ids.push(s.id);
    const sm = asStair(m);
    for (const f of sm.flights)
        if (test(rectPts(frame(f).r), true))
            ids.push(f.id);
    for (const l of sm.landings)
        if (test(rectPts(landingRect(l)), true))
            ids.push(l.id);
    for (const sp of sm.spans)
        if (test([{ x: sp.x1, y: sp.y1 }, { x: sp.x2, y: sp.y2 }], false))
            ids.push(sp.id);
    for (const g of m.grids)
        if (test([{ x: g.x1, y: g.y1 }, { x: g.x2, y: g.y2 }], false))
            ids.push(g.id);
    if (A().show.nodes)
        for (const n of cachedStoryNodes(m, story))
            if (test([n], false))
                ids.push(n.id);
    return ids;
}
export { projectOnSeg, lineIntersect, regionFor };
