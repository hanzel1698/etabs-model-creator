import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { closeDialog, openDialog, useFramePick } from './dialogState';
import { endFramePick, picking, startFramePick } from '../plan/tools';
import { Modal, StoryChecks } from './Dialogs';
import { toast, useApp } from '../model/store';
import { cachedStoryNodes, isNodeId } from '../model/ops';
import { assignFrameLoad, assignJointLoad, assignShellLoad, deletePattern, describeFrameLoad, describeJointLoad, describeShellLoad, DIR_LABEL, frameLoadKey, frameLoadUnit, partialUniform, patternUse, removeLoad, shellLoadKey, usedLoadValues, } from '../model/loads';
import { LEVEL_TOL, levelZ, storyElevations } from '../model/types';
import { dist, distToSeg, fmt, polyArea } from '../model/geom';
import { HDPE_TANKS, hdpeTankLoad, rccTankLoad } from '../model/waterTank';
import { recentValues, rememberValues } from './recentValues';
import { Is875Table } from './Is875';
/** The active load pattern, or the first one if it was renamed or deleted. */
export function activePattern(s) {
    return s.model.loadPatterns.some((p) => p.name === s.loadPattern) ? s.loadPattern : s.model.loadPatterns[0]?.name ?? '';
}
/** Patterns View by load values shows: the ones picked that still exist, else the active pattern. */
export function useViewPatterns() {
    const active = useApp(activePattern);
    const picked = useApp((s) => s.viewPatterns);
    const pats = useApp((s) => s.model.loadPatterns);
    return useMemo(() => {
        const p = picked.filter((n) => pats.some((x) => x.name === n));
        return p.length ? p : [active];
    }, [active, picked, pats]);
}
const PATTERN_LABEL = { SuperDead: 'Superimposed dead', ReduceLive: 'Reducible live', Rooflive: 'Roof live', Quake: 'Seismic' };
/** What the selection can take loads on: frames (beams, columns), slabs, and joints (selected nodes and column tops). */
export function loadTargets(edit) {
    const s = useApp.getState();
    const sel = new Set(edit?.ids ?? s.selection);
    const frames = [...s.model.columns, ...s.model.beams].filter((x) => sel.has(x.id));
    const slabs = s.model.slabs.filter((x) => sel.has(x.id));
    const nodes = cachedStoryNodes(s.model, s.activeStory).filter((n) => sel.has(n.id));
    return { frames, slabs, nodes };
}
// ---------- top bar ----------
/** Which load dialogs the current selection can use. */
export function useLoadTargets() {
    const model = useApp((s) => s.model);
    const sel = useApp((s) => s.selection);
    const set = new Set(sel);
    return {
        frames: model.columns.some((x) => set.has(x.id)) || model.beams.some((x) => set.has(x.id)),
        slabs: model.slabs.some((x) => set.has(x.id)),
        joints: sel.some(isNodeId),
    };
}
export function PatternPicker() {
    const patterns = useApp((s) => s.model.loadPatterns);
    const pat = useApp((s) => activePattern(s));
    return (_jsx("select", { className: "pattern", value: pat, onChange: (e) => useApp.getState().setLoadPattern(e.target.value), title: "Active load pattern: the default in the load dialogs, and the one the plan shows", children: patterns.map((p) => _jsx("option", { children: p.name }, p.name)) }));
}
// ---------- patterns ----------
export function LoadPatternsDialog() {
    const model = useApp((s) => s.model);
    const [rows, setRows] = useState(model.loadPatterns);
    const gone = model.loadPatterns.filter((p) => !rows.includes(p));
    const lost = gone.reduce((s, p) => s + patternUse(model, p.name), 0);
    const save = () => {
        if (lost && !confirm(`Deleting ${gone.map((p) => p.name).join(', ')} also deletes the ${lost} load${lost === 1 ? '' : 's'} assigned in ${gone.length === 1 ? 'it' : 'them'}. Continue?`))
            return;
        if (gone.length)
            useApp.getState().commit((m) => gone.reduce((out, p) => deletePattern(out, p.name), m));
        closeDialog();
    };
    return (_jsxs(Modal, { title: "Load patterns", footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: save, children: "Save" })] }), children: [_jsx("div", { className: "small muted", children: "Load patterns come from ETABS: define them there, then use Import from ETABS with Load patterns ticked. A pattern marked missing is not in ETABS, so its loads are not pushed." }), _jsxs("table", { className: "grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Name" }), _jsx("th", { children: "Type" }), _jsx("th", { children: "Self-weight \u00D7" }), _jsx("th", { children: "Loads" }), _jsx("th", {})] }) }), _jsx("tbody", { children: rows.map((r) => (_jsxs("tr", { children: [_jsx("td", { children: r.name }), _jsx("td", { children: PATTERN_LABEL[r.type] ?? r.type }), _jsx("td", { children: r.selfWeight }), _jsxs("td", { className: "small muted", children: [patternUse(model, r.name), r.fromEtabs ? '' : ' · missing in ETABS'] }), _jsx("td", { children: _jsx("button", { className: "danger", onClick: () => setRows(rows.filter((x) => x !== r)), title: "Delete the pattern and its loads", children: "\u2715" }) })] }, r.name))) })] }), lost > 0 && _jsxs("div", { className: "small", style: { color: 'var(--danger)' }, children: ["Saving deletes ", lost, " assigned load", lost === 1 ? '' : 's', "."] })] }));
}
// ---------- shared ----------
function PatternSelect({ value, onChange }) {
    const pats = useApp((s) => s.model.loadPatterns);
    return (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Pattern" }), _jsx("select", { value: value, onChange: (e) => { onChange(e.target.value); useApp.getState().setLoadPattern(e.target.value); }, children: pats.map((p) => _jsx("option", { children: p.name }, p.name)) })] }));
}
function ModeChoice({ value, onChange }) {
    const opts = [
        ['add', 'Add to existing', 'Keep the loads already in this pattern and add this one'],
        ['replace', 'Replace existing', 'Remove the loads already in this pattern, then add this one'],
        ['delete', 'Delete existing', "Remove the selection's loads in this pattern"],
    ];
    return (_jsx("div", { className: "chips", children: opts.map(([k, label, title]) => (_jsxs("label", { className: "small", title: title, children: [_jsx("input", { type: "radio", checked: value === k, onChange: () => onChange(k) }), " ", label] }, k))) }));
}
function DirSelect({ value, onChange, dirs }) {
    return (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Direction" }), _jsx("select", { value: value, onChange: (e) => onChange(e.target.value), children: dirs.map((d) => _jsx("option", { value: d, children: DIR_LABEL[d] }, d)) })] }));
}
function Num({ label, value, onChange, unit, step, extra, recent, used }) {
    const num = (v) => `${+v.toFixed(3)}`;
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "row", children: [_jsx("span", { children: label }), _jsx("input", { type: "number", value: value, step: step ?? 0.5, onChange: (e) => onChange(+e.target.value || 0) }), unit && _jsx("span", { className: "small muted", style: { width: 'auto' }, children: unit }), extra] }), recent && _jsx(Recent, { items: recent, label: num, current: value, onPick: onChange }), used && _jsx(Recent, { title: "In model", items: notIn(used, recent ?? []), label: num, current: value, onPick: onChange })] }));
}
const notIn = (vs, shown) => vs.filter((v) => !shown.some((x) => JSON.stringify(x) === JSON.stringify(v)));
/** Recently applied (or already assigned) values as one-click chips under a field. */
function Recent({ title = 'Recent', items, label, current, onPick }) {
    if (!items.length)
        return null;
    const cur = JSON.stringify(current);
    return (_jsxs("div", { className: "chips recent", children: [_jsx("span", { className: "small muted", children: title }), items.map((v) => (_jsx("button", { className: JSON.stringify(v) === cur ? 'primary' : '', onClick: () => onPick(v), title: title === 'Recent' ? 'Use this recently applied value' : 'Use this value, already assigned in the model', children: label(v) }, JSON.stringify(v))))] }));
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// ---------- frame ----------
const FRAME_DIRS = ['Gravity', 'X', 'Y', 'Z', '1', '2', '3', 'PX', 'PY', 'PZ', 'PGravity'];
// wall load calculator inputs, kept between openings of the dialog (mm, kN/m³)
const WALL_PRESETS = [200, 100];
const wallCalc = { t: 200, beamDepth: 450, gamma: 21 };
/** Elevation of the lowest other beam above `b` (higher than z0) that runs along b's line over b's midpoint, or null. */
export function beamAboveZ(m, el, b, z0) {
    const mid = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
    const L = Math.hypot(b.x2 - b.x1, b.y2 - b.y1) || 1;
    let best = null;
    for (const o of m.beams) {
        const z = o.id === b.id ? null : levelZ(el, o);
        if (z === null || z <= z0 + LEVEL_TOL || (best !== null && z >= best))
            continue;
        const Lo = Math.hypot(o.x2 - o.x1, o.y2 - o.y1) || 1;
        const sin = Math.abs((b.x2 - b.x1) * (o.y2 - o.y1) - (b.y2 - b.y1) * (o.x2 - o.x1)) / (L * Lo);
        if (sin < 0.01 && distToSeg(mid, { x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 }) <= 10)
            best = z;
    }
    return best;
}
/** Line load of a wall on the beams: thickness × height × unit weight. The height runs from the beams'
 *  level up to the next story level, or a reference plane below it, less a beam depth (above the top story,
 *  a parapet, the top story's own height is used). A beam already on the same line above starts as the top. */
function WallCalculator({ level, onUse }) {
    const m = useApp((s) => s.model);
    const tops = useMemo(() => {
        const el = storyElevations(m);
        const z0 = levelZ(el, level) ?? m.baseElevation;
        const next = m.stories.find((s) => el[s.name].top > z0 + LEVEL_TOL);
        const top = next ? { name: `${next.name} level`, z: el[next.name].top } : { name: `${level.story} height (parapet)`, z: z0 + (m.stories.find((s) => s.name === level.story)?.height ?? 3000) };
        const planes = m.refPlanes.filter((r) => r.z > z0 + LEVEL_TOL && r.z < top.z - LEVEL_TOL).sort((a, b) => a.z - b.z);
        const list = [...planes.map((r) => ({ name: r.name, z: r.z })), top];
        const zb = 'x1' in level ? beamAboveZ(m, el, level, z0) : null;
        if (zb !== null) {
            const hit = list.find((x) => Math.abs(x.z - zb) <= LEVEL_TOL);
            if (hit)
                Object.assign(hit, { name: `${hit.name} · beam above`, beam: true });
            else
                list.push({ name: 'Beam above', z: zb, beam: true });
            list.sort((a, b) => a.z - b.z);
        }
        return list.map((x) => ({ ...x, h: Math.round(x.z - z0) }));
    }, [m, level]);
    // the beam above when there is one, else the nearest reference plane above the beams
    const [to, setTo] = useState(() => Math.max(0, tops.findIndex((x) => x.beam)));
    const target = tops[to] ?? tops[tops.length - 1];
    const clear = target.h;
    const [t, setT] = useState(wallCalc.t);
    const [beamDepth, setBeamDepth] = useState(wallCalc.beamDepth);
    const [h, setH] = useState(Math.max(0, clear - wallCalc.beamDepth));
    const changeTo = (k) => {
        setTo(k);
        setH(Math.max(0, tops[k].h - beamDepth));
    };
    const [gamma, setGamma] = useState(wallCalc.gamma);
    useEffect(() => void Object.assign(wallCalc, { t, beamDepth, gamma }), [t, beamDepth, gamma]);
    const load = +((t / 1000) * (h / 1000) * gamma).toFixed(3);
    const changeDepth = (d) => {
        setBeamDepth(d);
        setH(Math.max(0, clear - d));
    };
    return (_jsxs("div", { style: { border: '1px solid var(--line)', borderRadius: 4, padding: '6px 8px', marginBottom: 5 }, children: [_jsxs("div", { className: "row", children: [_jsx("span", { children: "Thickness" }), _jsx("input", { type: "number", step: 25, value: t, onChange: (e) => setT(+e.target.value || 0) }), _jsx("span", { className: "small muted", style: { width: 'auto' }, children: "mm" })] }), _jsx("div", { className: "chips", style: { marginBottom: 5 }, children: WALL_PRESETS.map((p) => (_jsxs("button", { className: t === p ? 'primary' : '', onClick: () => setT(p), children: [p, " mm"] }, p))) }), tops.length > 1 && (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Up to" }), _jsx("select", { value: to, onChange: (e) => changeTo(+e.target.value), title: "Wall top: a reference plane above the beams, or the next story level", children: tops.map((x, k) => _jsxs("option", { value: k, children: [x.name, " (+", x.h, " mm)"] }, k)) })] })), _jsx(Num, { label: "Beam", value: beamDepth, onChange: changeDepth, unit: "mm", step: 25 }), _jsx(Num, { label: "Height", value: h, onChange: setH, unit: "mm", step: 50, extra: _jsx("button", { title: `Reset to ${target.name} ${clear} mm less the beam depth`, onClick: () => setH(Math.max(0, clear - beamDepth)), children: "\u21BA" }) }), _jsx("div", { className: "small muted", style: { marginBottom: 5 }, children: `${target.name} ${clear} mm − beam ${beamDepth} mm` }), _jsx(Num, { label: "Unit wt", value: gamma, onChange: setGamma, unit: "kN/m\u00B3", step: 0.5 }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Load" }), _jsxs("b", { children: [fmt(load, 2), " kN/m"] }), _jsxs("span", { className: "small muted", style: { width: 'auto' }, children: ["= ", t / 1000, " \u00D7 ", h / 1000, " \u00D7 ", gamma] }), _jsx("button", { className: "primary", style: { marginLeft: 'auto' }, onClick: () => onUse(load), children: "Use" })] })] }));
}
export function FrameLoadDialog({ edit }) {
    const pat0 = useApp((s) => activePattern(s));
    const { frames } = loadTargets(edit);
    // when editing, the dialog starts from that load (one segment of a trapezoid is edited on its own)
    const [o] = useState(() => (edit ? frames.flatMap((f) => f.loads ?? []).find((l) => frameLoadKey(l) === edit.key) : undefined));
    const od = (d) => (o?.rel ? d : d / 1000);
    const [pattern, setPattern] = useState(o?.pattern ?? pat0);
    const [kind, setKind] = useState(!o ? 'uniform' : o.kind === 'point' ? 'point' : o.v1 === o.v2 ? 'uniform' : 'trap');
    const [force, setForce] = useState(o?.force ?? 'F');
    const [dir, setDir] = useState(o?.dir ?? 'Gravity');
    const [value, setValue] = useState(o?.v1 ?? 10);
    const [rel, setRel] = useState(o?.rel ?? true);
    // trapezoidal: up to 4 stations (distance, value), each pair of neighbours is one segment
    const [trap, setTrap] = useState(o?.kind === 'dist' && o.v1 !== o.v2
        ? [{ d: od(o.d1), v: o.v1 }, { d: od(o.d2), v: o.v2 }]
        : [
            { d: 0, v: 0 },
            { d: 0.5, v: 10 },
            { d: 1, v: 0 },
        ]);
    const [pt, setPt] = useState(o?.kind === 'point' ? { d: od(o.d1), v: o.v1 } : { d: 0.5, v: 20 });
    // uniform over part of the length (e.g. a wall that stops short of the beam ends): from a to b
    const [part, setPart] = useState(!!o && o.kind === 'dist' && o.v1 === o.v2 && !(o.rel && o.d1 === 0 && o.d2 === 1));
    const [span, setSpan] = useState(o?.kind === 'dist' ? { a: od(o.d1), b: od(o.d2) } : { a: 0.25, b: 0.75 });
    const [mode, setMode] = useState('replace');
    const [calc, setCalc] = useState(false);
    const activeStory = useApp((s) => s.activeStory);
    const unit = frameLoadUnit({ kind: kind === 'point' ? 'point' : 'dist', force });
    const dUnit = rel ? '(0–1)' : 'm';
    // recent values are kept per unit, so a line load never offers a point load's kN
    // ...and per pattern, so a dead load dialog never offers a live load's value
    const recentKey = `frame:${unit}@${pattern}`;
    const recentHere = useMemo(() => recentValues(recentKey), [recentKey]);
    const used = useMemo(() => usedLoadValues(useApp.getState().model, pattern), [pattern]);
    const usedHere = used.frame[unit] ?? [];
    const toMm = (d) => (rel ? d : d * 1000);
    const hidden = useFramePick((s) => !!s.done);
    const canPick = frames.some((f) => 'x1' in f);
    // closing the dialog some other way while picking must not leave the plan in pick mode
    useEffect(() => () => void (picking() && endFramePick()), []);
    // pick a distance along a selected beam in the plan; it comes back in the dialog's current units
    const fromPick = (t, len) => +(rel ? t : (t * len) / 1000).toFixed(3);
    const pickBtn = (set) => (_jsx("button", { disabled: !canPick, title: canPick ? 'Pick on plan: click a point along a selected beam; its distance from the beam start fills this field' : 'Picking needs a selected beam (a column has no length in plan)', onClick: () => startFramePick((t, len) => set(fromPick(t, len))), children: "\u2316 Pick" }));
    // the start and then the end of the loaded length, in two clicks on the plan
    const pickSpan = () => startFramePick((t, len) => {
        const a = fromPick(t, len);
        setSpan((s) => ({ ...s, a }));
        startFramePick((t2, len2) => setSpan({ a, b: fromPick(t2, len2) }), 'End of the load: click where it stops along the beam.');
    }, 'Start of the load: click where it begins along a selected beam.');
    // the shortest selected beam, for absolute distances that run past a beam's end
    const shortest = Math.min(...frames.filter((f) => 'x1' in f).map((b) => dist({ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 })));
    const loads = () => {
        const base = { pattern, force, dir, rel };
        if (kind === 'uniform' && part)
            return span.a === span.b ? [] : [partialUniform(base, toMm(span.a), toMm(span.b), value)];
        if (kind === 'uniform')
            return [{ ...base, kind: 'dist', rel: true, d1: 0, d2: 1, v1: value, v2: value }];
        if (kind === 'point')
            return [{ ...base, kind: 'point', d1: toMm(pt.d), d2: toMm(pt.d), v1: pt.v, v2: pt.v }];
        return trap.slice(1).map((b, i) => ({ ...base, kind: 'dist', d1: toMm(trap[i].d), d2: toMm(b.d), v1: trap[i].v, v2: b.v })).filter((l) => l.d2 > l.d1);
    };
    const apply = () => {
        if (!frames.length)
            return toast('Select beams or columns first.');
        if (!pattern)
            return toast('Define a load pattern first.');
        const ls = loads();
        if (mode !== 'delete' && !ls.length)
            return toast('The distances must increase from one row to the next.');
        if (mode !== 'delete' && rel && ls.some((l) => l.d1 < 0 || l.d2 > 1))
            return toast('Relative distances run from 0 to 1.');
        if (mode !== 'delete' && !rel && ls.some((l) => l.d1 < 0 || l.d2 > shortest + 1))
            return toast(`Distances must lie on the beam: the shortest selected beam is ${fmt(shortest / 1000, 3)} m long.`);
        const ids = frames.map((f) => f.id);
        // a trapezoid is several segments: the first one applies the mode, the rest are added to it
        const del = { pattern };
        if (mode !== 'delete')
            rememberValues(recentKey, kind === 'uniform' ? [value] : kind === 'point' ? [pt.v] : trap.map((r) => r.v));
        if (edit) {
            useApp.getState().commit((m) => ls.reduce((acc, l) => assignFrameLoad(acc, ids, l, 'add'), removeLoad(m, ids, edit.key)));
            toast(`Edited the load on ${plural(frames.length, 'frame')}.`);
            return closeDialog();
        }
        useApp.getState().commit((m) => (mode === 'delete' ? assignFrameLoad(m, ids, del, 'delete') : ls.reduce((acc, l, i) => assignFrameLoad(acc, ids, l, i === 0 ? mode : 'add'), m)));
        toast(`${mode === 'delete' ? 'Deleted' : 'Assigned'} ${pattern} frame load${mode === 'delete' ? 's' : ''} on ${plural(frames.length, 'frame')}.`);
        closeDialog();
    };
    return (_jsxs(Modal, { hidden: hidden, title: `${edit ? 'Edit frame load' : 'Frame load'} · ${plural(frames.length, 'frame')}`, footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: apply, children: "Apply" })] }), children: [_jsx(PatternSelect, { value: pattern, onChange: setPattern }), mode !== 'delete' && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "chips", children: [[['uniform', 'Uniform'], ['trap', 'Trapezoidal'], ['point', 'Point']].map(([k, l]) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "radio", checked: kind === k, onChange: () => setKind(k) }), " ", l] }, k))), _jsx("span", { className: "sep" }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "radio", checked: force === 'F', onChange: () => setForce('F') }), " Force"] }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "radio", checked: force === 'M', onChange: () => setForce('M') }), " Moment"] })] }), _jsx(DirSelect, { value: dir, onChange: setDir, dirs: FRAME_DIRS }), kind === 'uniform' && (_jsx(Num, { label: "Load", value: value, onChange: setValue, unit: unit, recent: recentHere, used: usedHere, extra: force === 'F' && _jsx("button", { className: calc ? 'primary' : '', onClick: () => setCalc(!calc), title: "Wall load calculator: thickness \u00D7 height \u00D7 unit weight", children: "\uD83E\uDDEE Calculator" }) })), kind === 'uniform' && force === 'F' && calc && (_jsx(WallCalculator, { level: frames.find((f) => 'x1' in f) ?? frames[0] ?? { story: activeStory }, onUse: (v) => {
                            setValue(v);
                            setCalc(false);
                        } })), kind === 'uniform' && (_jsxs("div", { className: "chips", children: [_jsxs("label", { className: "small", children: [_jsx("input", { type: "radio", checked: !part, onChange: () => setPart(false) }), " Full length"] }), _jsxs("label", { className: "small", title: "A uniform load from one distance to another, e.g. a wall that covers only part of the beam", children: [_jsx("input", { type: "radio", checked: part, onChange: () => setPart(true) }), " Part of the length"] })] })), (kind !== 'uniform' || part) && (_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: rel, onChange: () => setRel(!rel) }), " Relative distances (0 = start, 1 = end); off: metres from the start"] })), kind === 'uniform' && part && (_jsxs(_Fragment, { children: [_jsx(Num, { label: `From ${dUnit}`, value: span.a, onChange: (a) => setSpan({ ...span, a }), step: rel ? 0.05 : 0.25, extra: pickBtn((a) => setSpan((s) => ({ ...s, a }))) }), _jsx(Num, { label: `To ${dUnit}`, value: span.b, onChange: (b) => setSpan({ ...span, b }), step: rel ? 0.05 : 0.25, extra: pickBtn((b) => setSpan((s) => ({ ...s, b }))) }), _jsx("div", { className: "chips", children: _jsx("button", { disabled: !canPick, onClick: pickSpan, title: canPick ? 'Click the start and then the end of the loaded length along a selected beam' : 'Picking needs a selected beam (a column has no length in plan)', children: "\u2316 Pick start \u2192 end" }) }), _jsxs("div", { className: "small muted", children: [+value.toFixed(3), " ", unit, " ", span.a === span.b ? 'over no length' : `over ${+Math.abs(span.b - span.a).toFixed(3)} ${rel ? 'of the length' : 'm'}`, ". ETABS' Uniform tab only covers the whole frame, so this goes to ETABS as a trapezoidal segment with the same load at both ends (as entered in its Trapezoidal tab)."] })] })), kind === 'point' && (_jsxs(_Fragment, { children: [_jsx(Num, { label: `Distance ${dUnit}`, value: pt.d, onChange: (d) => setPt({ ...pt, d }), step: rel ? 0.05 : 0.25, extra: pickBtn((d) => setPt((p) => ({ ...p, d }))) }), _jsx(Num, { label: "Load", value: pt.v, onChange: (v) => setPt({ ...pt, v }), unit: unit, recent: recentHere, used: usedHere })] })), kind === 'trap' && (_jsxs("table", { className: "grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsxs("th", { children: ["Distance ", dUnit] }), _jsxs("th", { children: ["Load ", unit] }), _jsx("th", {})] }) }), _jsx("tbody", { children: trap.map((r, i) => (_jsxs("tr", { children: [_jsxs("td", { style: { display: 'flex', gap: 4 }, children: [_jsx("input", { type: "number", step: rel ? 0.05 : 0.25, value: r.d, onChange: (e) => setTrap(trap.map((x, j) => (j === i ? { ...x, d: +e.target.value || 0 } : x))) }), pickBtn((d) => setTrap((rows) => rows.map((x, j) => (j === i ? { ...x, d } : x))))] }), _jsx("td", { children: _jsx("input", { type: "number", step: 0.5, list: "recent-frame-values", value: r.v, onChange: (e) => setTrap(trap.map((x, j) => (j === i ? { ...x, v: +e.target.value || 0 } : x))) }) }), _jsx("td", { children: trap.length > 2 && _jsx("button", { className: "danger", onClick: () => setTrap(trap.filter((_, j) => j !== i)), children: "\u2715" }) })] }, i))) })] })), kind === 'trap' && (_jsx("datalist", { id: "recent-frame-values", children: [...recentHere, ...notIn(usedHere, recentHere)].map((v) => _jsx("option", { value: v }, v)) })), kind === 'trap' && trap.length < 4 && _jsx("div", { className: "chips", children: _jsx("button", { onClick: () => setTrap([...trap, { d: rel ? 1 : trap[trap.length - 1].d + 1, v: 0 }]), children: "+ Row" }) }), _jsx("div", { className: "small muted", children: "Gravity: a positive value acts downward. Local 2 is the frame's strong-axis direction." })] })), !edit && _jsx(ModeChoice, { value: mode, onChange: setMode })] }));
}
// ---------- shell ----------
const SHELL_DIRS = ['Gravity', 'Z', '3', 'PGravity', 'X', 'Y'];
// water tank calculator inputs, kept between openings of the dialog
const tankCalc = { type: 'HDPE', capacity: 5000, n: 2, padT: 200 };
/** Water tank load spread over one slab panel: (RC pad + water) / panel area. */
function TankCalculator({ slabs, onUse }) {
    const [type, setType] = useState(tankCalc.type);
    const [capacity, setCapacity] = useState(tankCalc.capacity);
    const [n, setN] = useState(tankCalc.n);
    const [padT, setPadT] = useState(tankCalc.padT);
    const [panel, setPanel] = useState(0);
    useEffect(() => void Object.assign(tankCalc, { type, capacity, n, padT }), [type, capacity, n, padT]);
    const slab = slabs[Math.min(panel, slabs.length - 1)];
    const area = slab ? Math.abs(polyArea(slab.pts)) / 1e6 : 0;
    const bw = slab ? bwOf(slab) : 0, bh = slab ? bhOf(slab) : 0;
    const r = hdpeTankLoad(capacity, n, padT, area);
    const fits = (r.L <= bw + 1 && r.W <= bh + 1) || (r.L <= bh + 1 && r.W <= bw + 1);
    const m = (mm) => fmt(mm / 1000, 2);
    return (_jsxs("div", { style: { border: '1px solid var(--line)', borderRadius: 4, padding: '6px 8px', marginBottom: 5 }, children: [_jsx("div", { className: "chips", children: ['HDPE', 'RCC'].map((t) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "radio", checked: type === t, onChange: () => setType(t) }), " ", t, " tank"] }, t))) }), type === 'RCC' ? (_jsx(RccTank, { slabs: slabs, onUse: onUse })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "row", children: [_jsx("span", { children: "Capacity" }), _jsx("select", { value: capacity, onChange: (e) => setCapacity(+e.target.value), children: HDPE_TANKS.map(([c, d]) => _jsxs("option", { value: c, children: [c, " L (\u00D8 ", d, " mm)"] }, c)) })] }), _jsx(Num, { label: "Tanks", value: n, onChange: (v) => setN(Math.max(1, Math.round(v))), step: 1 }), _jsx(Num, { label: "Pad thk", value: padT, onChange: setPadT, unit: "mm", step: 25 }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Panel" }), _jsx("select", { value: panel, onChange: (e) => setPanel(+e.target.value), children: slabs.map((s, i) => _jsxs("option", { value: i, children: ["Slab ", i + 1, ": ", m(bwOf(s)), " \u00D7 ", m(bhOf(s)), " m, ", fmt(Math.abs(polyArea(s.pts)) / 1e6, 2), " m\u00B2"] }, s.id)) })] }), _jsxs("div", { className: "small muted", style: { lineHeight: 1.6 }, children: ["Pad ", m(r.L), " \u00D7 ", m(r.W), " m = ", fmt(r.padArea, 3), " m\u00B2 (150 mm edges, 300 mm between tanks)", _jsx("br", {}), "Pad weight ", fmt(r.padArea, 3), " \u00D7 ", padT / 1000, " \u00D7 25 = ", fmt(r.pad, 2), " kN", _jsx("br", {}), "Water ", n, " \u00D7 ", capacity, " L \u00D7 g 10 = ", fmt(r.water, 2), " kN", _jsx("br", {}), "Total ", fmt(r.total, 2), " kN \u00F7 panel ", fmt(area, 2), " m\u00B2"] }), slab && !fits && _jsxs("div", { className: "small", style: { color: 'var(--danger)' }, children: ["The ", m(r.L), " \u00D7 ", m(r.W), " m pad does not fit the ", m(bw), " \u00D7 ", m(bh), " m panel."] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Load" }), _jsxs("b", { children: [fmt(r.unit, 2), " kN/m\u00B2"] }), _jsx("button", { className: "primary", style: { marginLeft: 'auto' }, disabled: !area, onClick: () => onUse(+r.unit.toFixed(3)), children: "Use" })] })] }))] }));
}
const rccCalc = {
    volume: 10000, wallT: 200, roofOn: false, beamsOn: false, roof: { t: 120, beams: [] },
    partsOn: false, parts: { n: 1, along: 'Y', freeboard: 300 },
};
/** RCC tank over one or more panels: walls on the outer edge of the picked panels. */
function RccTank({ slabs, onUse }) {
    const [volume, setVolume] = useState(rccCalc.volume);
    const [wallT, setWallT] = useState(rccCalc.wallT);
    const [picked, setPicked] = useState(() => slabs.map((s) => s.id));
    const [roofOn, setRoofOn] = useState(rccCalc.roofOn);
    const [beamsOn, setBeamsOn] = useState(rccCalc.beamsOn);
    const [roof, setRoof] = useState(rccCalc.roof);
    const [partsOn, setPartsOn] = useState(rccCalc.partsOn);
    const [parts, setParts] = useState(rccCalc.parts);
    useEffect(() => void Object.assign(rccCalc, { volume, wallT, roofOn, beamsOn, roof, partsOn, parts }), [volume, wallT, roofOn, beamsOn, roof, partsOn, parts]);
    const setBeam = (i, p) => setRoof({ ...roof, beams: roof.beams.map((b, j) => (j === i ? { ...b, ...p } : b)) });
    const on = slabs.filter((s) => picked.includes(s.id));
    const pts = on.flatMap((s) => s.pts);
    // shortcut: the tank is the picked panels' bounding rectangle, so panels should form a rectangle
    const bw = pts.length ? Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x)) : 0;
    const bh = pts.length ? Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)) : 0;
    const area = on.reduce((a, s) => a + Math.abs(polyArea(s.pts)) / 1e6, 0);
    const useBeams = beamsOn && roof.beams.length > 0;
    const r = rccTankLoad(volume, wallT, bw, bh, area, roofOn || useBeams ? { t: roofOn ? roof.t : 0, beams: beamsOn ? roof.beams : [] } : undefined, partsOn ? parts : undefined);
    const m = (mm) => fmt(mm / 1000, 2);
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "row", children: [_jsx("span", { style: { width: 'auto', whiteSpace: 'nowrap' }, children: partsOn ? 'Volume (all compartments)' : 'Volume' }), _jsx("input", { type: "number", value: volume, step: 500, onChange: (e) => setVolume(+e.target.value || 0) }), _jsx("span", { className: "small muted", style: { width: 'auto' }, children: "L" })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Panels" }), _jsx("div", { style: { display: 'flex', flexDirection: 'column' }, children: slabs.map((s, i) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: picked.includes(s.id), onChange: () => setPicked(picked.includes(s.id) ? picked.filter((x) => x !== s.id) : [...picked, s.id]) }), ' ', "Slab ", i + 1, ": ", m(bwOf(s)), " \u00D7 ", m(bhOf(s)), " m, ", fmt(Math.abs(polyArea(s.pts)) / 1e6, 2), " m\u00B2"] }, s.id))) })] }), _jsx(Num, { label: "Wall thk", value: wallT, onChange: setWallT, unit: "mm", step: 25 }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: partsOn, onChange: () => setPartsOn(!partsOn) }), " Intermediate walls (compartments)"] }), partsOn && (_jsxs(_Fragment, { children: [_jsx(Num, { label: "Walls", value: parts.n, onChange: (v) => setParts({ ...parts, n: Math.max(1, Math.round(v)) }), step: 1 }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Walls run" }), _jsx("div", { className: "chips", children: ['X', 'Y'].map((a) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "radio", checked: parts.along === a, onChange: () => setParts({ ...parts, along: a }) }), " along ", a] }, a))) })] }), _jsx(Num, { label: "Freeboard", value: parts.freeboard, onChange: (freeboard) => setParts({ ...parts, freeboard }), unit: "mm", step: 50 })] })), _jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: roofOn, onChange: () => setRoofOn(!roofOn) }), " Add tank roof dead load"] }), roofOn && _jsx(Num, { label: "Roof thk", value: roof.t, onChange: (t) => setRoof({ ...roof, t }), unit: "mm", step: 10 }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: beamsOn, onChange: () => setBeamsOn(!beamsOn) }), " Add roof beams"] }), beamsOn && (_jsxs(_Fragment, { children: [roof.beams.length > 0 && (_jsxs("table", { className: "grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Width mm" }), _jsx("th", { children: "Depth mm" }), _jsx("th", { children: "Length m" }), _jsx("th", {})] }) }), _jsx("tbody", { children: roof.beams.map((b, i) => (_jsxs("tr", { children: [_jsx("td", { children: _jsx("input", { type: "number", step: 25, value: b.b, onChange: (e) => setBeam(i, { b: +e.target.value || 0 }) }) }), _jsx("td", { children: _jsx("input", { type: "number", step: 25, value: b.d, onChange: (e) => setBeam(i, { d: +e.target.value || 0 }) }) }), _jsx("td", { children: _jsx("input", { type: "number", step: 0.1, value: b.len, onChange: (e) => setBeam(i, { len: +e.target.value || 0 }) }) }), _jsx("td", { children: _jsx("button", { className: "danger", onClick: () => setRoof({ ...roof, beams: roof.beams.filter((_, j) => j !== i) }), children: "\u2715" }) })] }, i))) })] })), _jsx("div", { className: "chips", children: _jsx("button", { onClick: () => setRoof({ ...roof, beams: [...roof.beams, { b: 230, d: 450, len: +(Math.min(bw, bh) / 1000).toFixed(2) }] }), children: "+ Roof beam" }) })] })), on.length > 0 && (_jsxs("div", { className: "small muted", style: { lineHeight: 1.6 }, children: ["Panel ", m(bw), " \u00D7 ", m(bh), " m, area ", fmt(area, 2), " m\u00B2", _jsx("br", {}), "Inside ", m(r.iw), " \u00D7 ", m(r.ih), " m", r.n > 0 && _jsxs(_Fragment, { children: [" less ", r.n, " wall", r.n > 1 ? 's' : '', " ", m(r.partLen), " \u00D7 ", wallT / 1000, " m"] }), " = ", fmt(r.innerArea, 3), " m\u00B2 (less ", wallT, " mm wall each side)", _jsx("br", {}), "Water depth ", fmt(volume / 1000, 3), " m\u00B3 \u00F7 ", fmt(r.innerArea, 3), " = ", fmt(r.hNeed, 3), " m \u2192 ", fmt(r.h, 1), " m", _jsx("br", {}), r.n > 0 && _jsxs(_Fragment, { children: [r.n + 1, " compartments share one ", fmt(r.h, 1), " m water level, so unequal volumes only move the walls: floor area of each = its m\u00B3 \u00F7 ", fmt(r.h, 1), _jsx("br", {})] }), "Water ", fmt(r.innerArea, 3), " \u00D7 ", fmt(r.h, 1), " \u00D7 10 = ", fmt(r.water, 2), " kN", _jsx("br", {}), r.n > 0 && _jsxs(_Fragment, { children: ["Intermediate walls ", fmt(r.partArea, 3), " m\u00B2 \u00D7 ", fmt(r.partH, 2), " m high \u00D7 25 = ", fmt(r.partWalls, 2), " kN", _jsx("br", {})] }), roofOn && _jsxs(_Fragment, { children: ["Roof ", m(bw), " \u00D7 ", m(bh), " \u00D7 ", roof.t / 1000, " \u00D7 25 = ", fmt(r.roofSlab, 2), " kN", _jsx("br", {})] }), useBeams && _jsxs(_Fragment, { children: ["Beams ", roof.beams.map((b) => `${b.b / 1000}×${b.d / 1000}×${b.len}`).join(' + '), " \u00D7 25 = ", fmt(r.beams, 2), " kN", _jsx("br", {})] }), "Total ", fmt(r.total, 2), " kN \u00F7 panel ", fmt(area, 2), " m\u00B2"] })), on.length > 1 && Math.abs(bw * bh / 1e6 - area) > 0.01 && _jsx("div", { className: "small", style: { color: 'var(--danger)' }, children: "The picked panels do not form one rectangle; the tank uses their bounding rectangle." }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Load" }), _jsxs("b", { children: [fmt(r.unit, 2), " kN/m\u00B2"] }), _jsx("button", { className: "primary", style: { marginLeft: 'auto' }, disabled: !r.innerArea || !area, onClick: () => onUse(+r.unit.toFixed(3)), children: "Use" })] })] }));
}
const bwOf = (s) => Math.max(...s.pts.map((p) => p.x)) - Math.min(...s.pts.map((p) => p.x));
const bhOf = (s) => Math.max(...s.pts.map((p) => p.y)) - Math.min(...s.pts.map((p) => p.y));
export function ShellLoadDialog({ edit }) {
    const pat0 = useApp((s) => activePattern(s));
    const { slabs } = loadTargets(edit);
    const [o] = useState(() => (edit ? slabs.flatMap((x) => x.loads ?? []).find((l) => shellLoadKey(l) === edit.key) : undefined));
    const [pattern, setPattern] = useState(o?.pattern ?? pat0);
    const [value, setValue] = useState(o?.value ?? 1.5);
    const [dir, setDir] = useState(o?.dir ?? 'Gravity');
    const [mode, setMode] = useState('replace');
    const recent = useMemo(() => recentValues(`shell@${pattern}`), [pattern]);
    const used = useMemo(() => usedLoadValues(useApp.getState().model, pattern).shell, [pattern]);
    const [code, setCode] = useState(false);
    const [tank, setTank] = useState(false);
    const isTank = /\bWT\b|water/i.test(pattern);
    const isLive = useApp((s) => ['Live', 'ReduceLive', 'Rooflive'].includes(s.model.loadPatterns.find((p) => p.name === pattern)?.type ?? ''));
    const apply = () => {
        if (!slabs.length)
            return toast('Select slabs first.');
        if (!pattern)
            return toast('Define a load pattern first.');
        const ids = slabs.map((s) => s.id);
        if (mode !== 'delete')
            rememberValues(`shell@${pattern}`, [value]);
        if (edit) {
            useApp.getState().commit((m) => assignShellLoad(removeLoad(m, ids, edit.key), ids, { pattern, dir, value }, 'add'));
            toast(`Edited the load on ${plural(slabs.length, 'slab')}.`);
            return closeDialog();
        }
        useApp.getState().commit((m) => assignShellLoad(m, ids, { pattern, dir, value }, mode));
        toast(`${mode === 'delete' ? 'Deleted' : 'Assigned'} ${pattern} shell load${mode === 'delete' ? 's' : ''} on ${plural(slabs.length, 'slab')}.`);
        closeDialog();
    };
    return (_jsxs(Modal, { wide: code, title: `${edit ? 'Edit shell load' : 'Shell load'} · ${plural(slabs.length, 'slab')}`, footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: apply, children: "Apply" })] }), children: [_jsx(PatternSelect, { value: pattern, onChange: setPattern }), mode !== 'delete' && (_jsxs(_Fragment, { children: [_jsx(Num, { label: "Load", value: value, onChange: setValue, unit: "kN/m\u00B2", step: 0.25, recent: recent, used: used, extra: _jsxs(_Fragment, { children: [_jsx("button", { className: code && isLive ? 'primary' : '', disabled: !isLive, onClick: () => setCode(!code), title: isLive ? 'Pick a live load from IS 875 (Part 2) by occupancy' : 'Select a live load pattern to pick from IS 875', children: "IS 875\u2026" }), isTank && _jsx("button", { className: tank ? 'primary' : '', onClick: () => setTank(!tank), title: "Water tank load: (RC pad + water) \u00F7 slab panel area", children: "\uD83E\uDDEE Tank" })] }) }), tank && isTank && (_jsx(TankCalculator, { slabs: slabs, onUse: (v) => {
                            setValue(v);
                            setTank(false);
                        } })), code && isLive && (_jsx(Is875Table, { current: value, onPick: (v) => {
                            setValue(v);
                            setCode(false);
                        } })), _jsx(DirSelect, { value: dir, onChange: setDir, dirs: SHELL_DIRS }), _jsx("div", { className: "small muted", children: "Uniform over the slab. ETABS passes it on to the beams according to the slab section's modelling (a membrane slab spreads it to its supporting beams)." })] })), !edit && _jsx(ModeChoice, { value: mode, onChange: setMode })] }));
}
// ---------- joint ----------
export function JointLoadDialog({ edit }) {
    const pat0 = useApp((s) => activePattern(s));
    const story = useApp((s) => s.activeStory);
    const { nodes } = loadTargets();
    const [o] = useState(() => (edit ? useApp.getState().model.jointLoads.find((j) => j.id === edit.key) : undefined));
    const [pattern, setPattern] = useState(o?.pattern ?? pat0);
    const [f, setF] = useState(o ? [...o.f] : [0, 0, -50, 0, 0, 0]);
    const [stories, setStories] = useState([story]);
    const [mode, setMode] = useState('replace');
    const labels = ['Fx', 'Fy', 'Fz', 'Mx', 'My', 'Mz'];
    const recent = useMemo(() => recentValues(`joint@${pattern}`), [pattern]);
    const used = useMemo(() => usedLoadValues(useApp.getState().model, pattern).joint, [pattern]);
    const apply = () => {
        if (o) {
            // a changed pattern that the joint already carries sums into it, as adding does
            useApp.getState().commit((m) => assignJointLoad(removeLoad(m, [o.id], ''), [o.story], [o], { pattern, f }, 'add', o.dz ?? 0));
            toast('Edited the joint load.');
            return closeDialog();
        }
        if (!nodes.length)
            return toast('Select nodes first (Alt+drag a window, or turn on Nodes and click them).');
        if (!pattern || !stories.length)
            return toast('Pick a pattern and at least one story.');
        if (mode !== 'delete')
            rememberValues(`joint@${pattern}`, [f], (v) => v.every((x) => !x));
        useApp.getState().commit((m) => assignJointLoad(m, stories, nodes, { pattern, f }, mode));
        toast(`${mode === 'delete' ? 'Deleted' : 'Assigned'} ${pattern} joint load${mode === 'delete' ? 's' : ''} at ${plural(nodes.length, 'node')} on ${plural(stories.length, 'story')}.`);
        closeDialog();
    };
    return (_jsxs(Modal, { title: o ? `Edit joint load · ${o.story}` : `Joint load · ${plural(nodes.length, 'node')}`, footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: apply, children: "Apply" })] }), children: [_jsx(PatternSelect, { value: pattern, onChange: setPattern }), mode !== 'delete' && (_jsxs(_Fragment, { children: [labels.map((l, i) => (_jsx(Num, { label: l, value: f[i], onChange: (v) => setF(f.map((x, j) => (j === i ? v : x))), unit: i < 3 ? 'kN' : 'kN·m', step: i < 3 ? 5 : 1 }, l))), _jsx(Recent, { items: recent, label: describeJointLoad, current: f, onPick: (v) => setF([...v]) }), _jsx(Recent, { title: "In model", items: notIn(used, recent), label: describeJointLoad, current: f, onPick: (v) => setF([...v]) }), _jsx("div", { className: "small muted", children: "Global axes. Fz below 0 acts downward. Added on top, a load sums with the joint's load in the same pattern." })] })), !o && (_jsxs(_Fragment, { children: [_jsx("div", { className: "small", style: { marginTop: 6 }, children: "On stories" }), _jsx(StoryChecks, { value: stories, onChange: setStories }), _jsx(ModeChoice, { value: mode, onChange: setMode })] }))] }));
}
// ---------- right panel ----------
/** Loads on the selection, one row per distinct load, with how many selected elements carry it. */
export function LoadsSection() {
    const model = useApp((s) => s.model);
    const sel = useApp((s) => s.selection);
    const story = useApp((s) => s.activeStory);
    const set = new Set(sel);
    const frames = [...model.columns, ...model.beams].filter((x) => set.has(x.id));
    const slabs = model.slabs.filter((x) => set.has(x.id));
    const nodes = cachedStoryNodes(model, story).filter((n) => set.has(n.id));
    const near = (p) => (q) => dist(p, q) < 1;
    const joints = model.jointLoads.filter((j) => j.story === story && nodes.some(near(j)));
    if (!frames.length && !slabs.length && !nodes.length)
        return null;
    const rows = new Map();
    const addRow = (key, pattern, text, id) => {
        const r = rows.get(key) ?? { text, pattern, ids: [] };
        r.ids.push(id);
        rows.set(key, r);
    };
    frames.forEach((x) => x.loads?.forEach((l) => addRow('f' + frameLoadKey(l), l.pattern, describeFrameLoad(l), x.id)));
    slabs.forEach((x) => x.loads?.forEach((l) => addRow('s' + shellLoadKey(l), l.pattern, describeShellLoad(l), x.id)));
    joints.forEach((j) => addRow('j' + j.id, j.pattern, `joint ${describeJointLoad(j.f)} at (${fmt(j.x)}, ${fmt(j.y)})`, j.id));
    // a frame load is counted against the selected frames, a slab load against the selected slabs
    const of = (key) => (key[0] === 'f' ? frames.length : key[0] === 's' ? slabs.length : 0);
    const list = [...rows.entries()].sort((a, b) => a[1].pattern.localeCompare(b[1].pattern));
    return (_jsxs("div", { className: "section", children: [_jsx("h4", { children: "Loads" }), !list.length && _jsx("div", { className: "small muted", children: "No loads on the selection." }), list.map(([key, r]) => (_jsxs("div", { className: "load-row small", children: [_jsxs("span", { children: [_jsx("b", { children: r.pattern }), " ", r.text, r.ids.length < of(key) && _jsxs("span", { className: "muted", children: [" \u00B7 ", r.ids.length, " of ", of(key)] })] }), _jsxs("span", { style: { display: 'flex', gap: 4, flex: 'none' }, children: [_jsx("button", { title: "Edit this load on the elements that carry it", onClick: () => openDialog({ kind: key[0] === 'f' ? 'frameLoad' : key[0] === 's' ? 'shellLoad' : 'jointLoad', edit: { key: key.slice(1), ids: r.ids } }), children: "\u270E" }), _jsx("button", { className: "danger", title: "Remove this load from the selection", onClick: () => useApp.getState().commit((m) => removeLoad(m, r.ids, key.slice(1))), children: "\u2715" })] })] }, key))), _jsxs("div", { className: "chips", style: { marginTop: 6 }, children: [frames.length > 0 && _jsx("button", { onClick: () => openDialog({ kind: 'frameLoad' }), children: "Frame load\u2026" }), slabs.length > 0 && _jsx("button", { onClick: () => openDialog({ kind: 'shellLoad' }), children: "Shell load\u2026" }), nodes.length > 0 && _jsx("button", { onClick: () => openDialog({ kind: 'jointLoad' }), children: "Joint load\u2026" })] })] }));
}
