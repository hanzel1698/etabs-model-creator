import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, sectionColor, colorKey, visibleModel, toast } from '../model/store';
import { activePattern, useViewPatterns } from '../ui/LoadDialogs';
import { shortFrameLoad } from '../model/loads';
import { ColorLegend } from '../plan/layers';
import { fmt } from '../model/geom';
import { elevationAt, elevationsFromBeams, type Elevation } from './elevation';
import { addBeams, addColumns } from '../model/ops';
import { asStair, placeAt, storyElevations, uid, type Flight, type FlightDir, type FrameLoad, type Grid, type Landing, type StairModel } from '../model/types';
import { commitBeams } from '../plan/tools';
import { autoSpans, nextNames } from '../stair/stair';
import { commitStair } from '../stair/regions';

const PAD = 60; // px around the drawing when fitting
const SNAP = 12; // px: how close the cursor must be to a grid crossing to snap to it

// ---------- drawing flights and landings in elevation (inside a stair) ----------

type SZ = { s: number; z: number };
type Snapped = SZ & { kind: string };

/**
 * Snap a point in elevation (s along the grid, z up): first to a key point (beam end, flight / landing corner),
 * else s and z each to the nearest station (grid, column face) and level (story, reference plane, stair level).
 */
function snapSZ(e: Elevation, p: SZ, k: number, last: SZ | null): Snapped {
  const tol = 10 / k;
  const pts: [number, number][] = [...e.beams.flatMap((b) => [[b.s0, b.z], [b.s1, b.z]] as [number, number][]), ...e.stair.flatMap((x) => x.keys)];
  let best: [number, number] | null = null,
    bd = tol;
  for (const q of pts) {
    const d = Math.hypot(q[0] - p.s, q[1] - p.z);
    if (d < bd) (bd = d), (best = q);
  }
  if (best) return { s: best[0], z: best[1], kind: 'end' };
  const ss = [...e.grids.map((g) => g.s), ...e.columns.flatMap((c) => [c.s0, c.s1, (c.s0 + c.s1) / 2]), ...e.stair.flatMap((x) => x.keys.map((q) => q[0])), ...(last ? [last.s] : [])];
  const zs = [...e.levels.map((l) => l.z), ...e.refPlanes.map((l) => l.z), ...e.stair.flatMap((x) => x.keys.map((q) => q[1])), ...(last ? [last.z] : [])];
  const near = (v: number, c: number[]) => c.reduce<number | null>((a, x) => (Math.abs(x - v) < tol && (a === null || Math.abs(x - v) < Math.abs(a - v)) ? x : a), null);
  const s = near(p.s, ss),
    z = near(p.z, zs);
  return { s: s ?? Math.round(p.s / 10) * 10, z: z ?? Math.round(p.z / 10) * 10, kind: s !== null && z !== null ? 'station × level' : s !== null ? 'station' : z !== null ? 'level' : '' };
}

/**
 * The plan band a stair element drawn on grid `g` occupies: along the grid from station a to c, across from
 * `off` to `off + width` on the chosen side. Null for a skewed grid (flights run along X or Y).
 */
function bandRect(g: Grid, a: number, c: number, off: number, width: number, side: 1 | -1) {
  if (g.dir === 'G') return null;
  const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1) || 1,
    ux = (g.x2 - g.x1) / L,
    uy = (g.y2 - g.y1) / L,
    nx = -uy * side,
    ny = ux * side;
  const pts = [a, c].flatMap((s) => [off, off + width].map((o) => ({ x: g.x1 + ux * s + nx * o, y: g.y1 + uy * s + ny * o })));
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), ux, uy };
}

function flightOnGrid(m: StairModel, g: Grid, a: SZ, b: SZ, off: number, side: 1 | -1): Flight | string {
  const [lo, hi] = a.z <= b.z ? [a, b] : [b, a];
  const H = hi.z - lo.z,
    L = Math.abs(hi.s - lo.s);
  if (H < 50) return 'Click the bottom, then the top of the flight at a higher level.';
  const n = Math.max(2, Math.round(H / m.stair.R));
  if (L < 100) return 'The flight needs a going along the grid.';
  const r = bandRect(g, lo.s, hi.s, off, m.stair.width, side);
  if (!r) return 'Flights run along X or Y: pick a grid parallel to X or Y.';
  const sg = Math.sign(hi.s - lo.s),
    alongX = Math.abs(r.ux) > 0.5;
  const dir = ((sg * (alongX ? r.ux : r.uy) > 0 ? '+' : '-') + (alongX ? 'x' : 'y')) as FlightDir;
  const round1 = (v: number) => Math.round(v * 10) / 10;
  return { id: uid(), name: nextNames(m.flights.map((f) => f.name), 'F')(), x: r.x, y: r.y, dir, n, R: round1(H / n), T: round1(L / (n - 1)), t: m.stair.t, width: m.stair.width, z0: lo.z };
}

function landingOnGrid(m: StairModel, g: Grid, a: SZ, b: SZ, off: number, side: 1 | -1): Landing | string {
  if (Math.abs(b.s - a.s) < 100) return 'Click the two ends of the landing along the grid.';
  const r = bandRect(g, a.s, b.s, off, m.stair.width, side);
  if (!r) return 'Landings are drawn on grids parallel to X or Y.';
  return { id: uid(), name: nextNames(m.landings.map((l) => l.name), 'L')(), x: r.x, y: r.y, w: r.w, h: r.h, z: a.z, t: m.stair.tl };
}

/** Elevation along one grid line: levels, crossing grids, and the columns, beams and slabs on that line. */
export function ElevView() {
  const model = useApp((s) => visibleModel(s));
  const grids = model.grids; // inside a stair: only the grids crossing its box, cut to it
  const gridId = useApp((s) => s.elevGrid);
  const customs = useApp((s) => s.model.elevations) ?? [];
  const selection = useApp((s) => s.selection);
  const colorBy = useApp((s) => s.colorBy);
  const patterns = useViewPatterns();
  const showLoads = useApp((s) => s.show.loads);
  const pattern = useApp(activePattern);
  // as in the plan: View by load values labels its pattern chips, else the active pattern
  const loadPats = colorBy === 'value' ? patterns : [pattern];
  const tol = useApp((s) => s.elevTol),
    setTol = useApp((s) => s.setElevTol);
  const [names, setNames] = useState(true);
  const [wire, setWire] = useState(true);
  const [ffDims, setFfDims] = useState(true); // floor-to-floor height dimensions beside the levels
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState({ k: 0.05, tx: 0, ty: 0 }); // screen = (k·s + tx, −k·z + ty)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const tool = useApp((s) => s.tool);
  const drawing = tool === 'column' || tool === 'beam';
  const stairDraw = tool === 'flight' || tool === 'landing';
  const [side, setSide] = useState<1 | -1>(1);
  const [off, setOff] = useState(0);
  const [chain, setChain] = useState<SZ | null>(null); // first click of a flight or landing
  const [cur, setCur] = useState<Snapped | null>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null); // px in the view
  const [start, setStart] = useState<{ s: number; z: number; z0: number; story: string; dz: number } | null>(null); // beam chain's last point

  const custom = customs.find((g) => g.id === gridId);
  const grid = custom ?? grids.find((g) => g.id === gridId) ?? grids[0];
  const selBeams = useApp((s) => s.model.beams).filter((b) => selection.includes(b.id));
  const fromBeams = () => {
    const made = elevationsFromBeams(selBeams, useApp.getState().model.grids, customs.map((g) => g.label));
    if (!made.length) return;
    useApp.getState().commit((m) => ({ ...m, elevations: [...(m.elevations ?? []), ...made] }), { main: true }); // a view, not building data
    useApp.getState().setElevGrid(made[0].id);
    toast(`Elevation ${made.map((g) => g.label).join(', ')} made along the selected beams.`);
  };
  const removeCustom = () => {
    useApp.getState().commit((m) => ({ ...m, elevations: (m.elevations ?? []).filter((g) => g.id !== custom!.id) }), { main: true });
    useApp.getState().setElevGrid('');
  };
  const e = useMemo(() => (grid ? elevationAt(model, grid, tol) : null), [model, grid, tol]);
  const sel = useMemo(() => new Set(selection), [selection]);

  useEffect(() => {
    const el = host.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const extent = () => {
    if (!e || !grid) return null;
    const ss = [0, Math.hypot(grid.x2 - grid.x1, grid.y2 - grid.y1), ...e.grids.map((g) => g.s), ...e.columns.flatMap((c) => [c.s0, c.s1]), ...e.beams.flatMap((b) => [b.s0, b.s1]), ...e.stair.filter((x) => x.near).flatMap((x) => x.pts.map((p) => p[0]))];
    const zs = [...e.levels, ...e.refPlanes].map((l) => l.z);
    return { s0: Math.min(...ss), s1: Math.max(...ss), z0: Math.min(...zs), z1: Math.max(...zs) };
  };
  const fit = () => {
    const x = extent();
    if (!x) return;
    // room on the left for level names, on the right for reference plane names and on top for grid bubbles
    const left = PAD + 110,
      right = PAD + (e?.refPlanes.length ? 100 : 0) + (ffDims ? 40 : 0),
      top = PAD + 50;
    const k = Math.min((size.w - left - right) / Math.max(x.s1 - x.s0, 1), (size.h - top - PAD) / Math.max(x.z1 - x.z0, 1));
    setView({ k, tx: left + ((size.w - left - right) - k * (x.s1 - x.s0)) / 2 - k * x.s0, ty: top + ((size.h - top - PAD) + k * (x.z1 - x.z0)) / 2 + k * x.z0 });
  };
  // refit when the grid changes or the view is resized
  useEffect(fit, [grid?.id, size.w, size.h]);
  useEffect(() => (setStart(null), setChain(null)), [tool, grid?.id]);
  useEffect(() => {
    const k = (ev: KeyboardEvent) => ev.key === 'Escape' && (setStart(null), setChain(null));
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const X = (s: number) => view.k * s + view.tx;
  const Y = (z: number) => -view.k * z + view.ty;

  const pick = (id: string, ev: React.PointerEvent) => {
    if (drag.current?.moved || drawing || stairDraw) return;
    const st = useApp.getState();
    st.setSelection(ev.ctrlKey ? (st.selection.includes(id) ? st.selection.filter((x) => x !== id) : [...st.selection, id]) : [id]);
  };
  const byId = useMemo(() => new Map([...model.columns, ...model.beams, ...model.slabs].map((x) => [x.id, x])), [model]);
  const shown = useMemo(() => (e ? [...e.columns, ...e.beams, ...e.cuts].flatMap((x) => byId.get(x.id) ?? []) : []), [e, byId]);
  const checkedIds = useApp((s) => (s.checking ? s.model.checked : undefined));
  const checked = useMemo(() => new Set(checkedIds), [checkedIds]);
  const fill = (id: string, def: string) => {
    if (sel.has(id)) return 'var(--sel)';
    if (checked.has(id)) return 'var(--checked)';
    const k = colorKey(byId.get(id) ?? { section: '' }, colorBy, patterns);
    return k === null ? def : sectionColor(k);
  };

  // the drawing point under the cursor: station snapped to a grid crossing or the grid's ends; for a beam the
  // nearest story level or reference plane (the chain's once started), for a column the first one above the cursor
  const snap = (() => {
    if (!drawing || !mouse || !e || !grid) return null;
    const s = (mouse.x - view.tx) / view.k,
      z = (view.ty - mouse.y) / view.k;
    const near = [0, Math.hypot(grid.x2 - grid.x1, grid.y2 - grid.y1), ...e.grids.map((g) => g.s)].reduce((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a));
    const ss = Math.abs(near - s) * view.k < SNAP ? near : Math.round(s);
    const tops = [...e.levels.slice(1), ...e.refPlanes].map((l) => l.z).filter((t) => t > e.levels[0].z); // levels[0] is the base
    const at = (top: number) => {
      const p = placeAt(model, top);
      return p && { s: ss, z: top, z0: storyElevations(model)[p.story].bottom, ...p };
    };
    if (tool === 'beam') return start ? { ...start, s: ss } : tops.length ? at(tops.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a))) : null;
    const above = tops.filter((t) => t >= z);
    return z < e.levels[0].z || !above.length ? null : at(Math.min(...above));
  })();
  const place = () => {
    if (!snap || !grid) return;
    const L = Math.hypot(grid.x2 - grid.x1, grid.y2 - grid.y1) || 1;
    const at = (s: number) => ({ x: grid.x1 + ((grid.x2 - grid.x1) * s) / L, y: grid.y1 + ((grid.y2 - grid.y1) * s) / L });
    const A = useApp.getState();
    if (tool === 'column') return A.commit((m) => addColumns(m, [at(snap.s)], [snap.story], A.active.column, A.columnAngle, snap.dz));
    if (start && Math.abs(snap.s - start.s) > 1) commitBeams((m) => addBeams(m, [[at(start.s), at(snap.s)]], [snap.story], A.active.beam, snap.dz));
    setStart(snap);
  };

  const toSZ = (ev: React.PointerEvent): SZ => {
    const r = host.current!.getBoundingClientRect();
    return { s: (ev.clientX - r.left - view.tx) / view.k, z: (view.ty - (ev.clientY - r.top)) / view.k };
  };
  // first click: the bottom of a flight / one end of a landing; second click makes it (auto spans follow)
  const clickStair = (ev: React.PointerEvent) => {
    if (!e || !grid) return;
    const p = snapSZ(e, toSZ(ev), view.k, chain);
    if (!chain) return setChain(p);
    const m = asStair(model);
    const made = tool === 'flight' ? flightOnGrid(m, grid, chain, p, off, side) : landingOnGrid(m, grid, chain, p, off, side);
    if (typeof made === 'string') return toast(made);
    commitStair((mm) => autoSpans('n' in made ? { ...mm, flights: [...mm.flights, made] } : { ...mm, landings: [...mm.landings, made as Landing] }));
    useApp.getState().setSelection([made.id]);
    setChain(null);
  };
  const poly = (pts: [number, number][]) => pts.map(([s, z]) => `${X(s)},${Y(z)}`).join(' ');

  const x = extent();
  const sl = x ? X(x.s0) - 30 : 0,
    sr = x ? X(x.s1) + 30 : 0;
  const bubbleY = x ? Y(x.z1) - 34 : 0;
  const dimX = sr + (e?.refPlanes.length ? 110 : 24); // clear of the reference plane names
  const lvls = e ? [...e.levels].sort((a, b) => a.z - b.z) : [];

  return (
    <div
      className="elev-view"
      ref={host}
      onWheel={(ev) => {
        const r = host.current!.getBoundingClientRect();
        const px = ev.clientX - r.left,
          py = ev.clientY - r.top;
        const f = ev.deltaY < 0 ? 1.15 : 1 / 1.15;
        setView((v) => ({ k: v.k * f, tx: px - (px - v.tx) * f, ty: py - (py - v.ty) * f }));
      }}
      onPointerDown={(ev) => {
        if ((ev.target as HTMLElement).closest('.bar')) return;
        drag.current = { x: ev.clientX, y: ev.clientY, moved: false };
        const r = host.current!.getBoundingClientRect();
        if (drawing) setMouse({ x: ev.clientX - r.left, y: ev.clientY - r.top });
      }}
      onPointerMove={(ev) => {
        const r = host.current!.getBoundingClientRect();
        if (drawing) setMouse({ x: ev.clientX - r.left, y: ev.clientY - r.top });
        if (stairDraw && e) setCur(snapSZ(e, toSZ(ev), view.k, chain));
        const d = drag.current;
        if (!d || !ev.buttons) return;
        const dx = ev.clientX - d.x,
          dy = ev.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 3) return;
        d.moved = true;
        d.x = ev.clientX;
        d.y = ev.clientY;
        setView((v) => ({ ...v, tx: v.tx + dx, ty: v.ty + dy }));
      }}
      onPointerLeave={() => (setMouse(null), setCur(null))}
      onContextMenu={(ev) => {
        if (!drawing && !stairDraw) return;
        ev.preventDefault();
        setStart(null); // right-click ends the beam chain
        setChain(null);
      }}
      onPointerUp={(ev) => {
        if (stairDraw) {
          if (ev.button === 0 && drag.current && !drag.current.moved) clickStair(ev);
          return void setTimeout(() => (drag.current = null));
        }
        if (drawing) {
          if (ev.button === 0 && drag.current && !drag.current.moved) place();
          return void setTimeout(() => (drag.current = null));
        }
        // a click on empty space clears the selection
        if (!drag.current?.moved && ev.target === ev.currentTarget.querySelector('svg')) useApp.getState().setSelection([]);
        setTimeout(() => (drag.current = null));
      }}
    >
      <div className="bar">
        <label title="Grid line or custom elevation to look along">
          Grid{' '}
          <select value={grid?.id ?? ''} onChange={(ev) => useApp.getState().setElevGrid(ev.target.value)}>
            {grids.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
            {customs.length > 0 && (
              <optgroup label="Custom elevations">
                {customs.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        {[-1, 1].map((d) => (
          <button key={d} title={d < 0 ? 'Previous grid / elevation' : 'Next grid / elevation'} disabled={grids.length + customs.length < 2} onClick={() => {
            const all = [...grids, ...customs];
            const i = all.findIndex((g) => g.id === grid?.id);
            useApp.getState().setElevGrid(all[(i + d + all.length) % all.length].id);
          }}>
            {d < 0 ? '◀' : '▶'}
          </button>
        ))}
        <button disabled={!selBeams.length} title="New elevation along each line of selected beams (collinear beams share one)" onClick={fromBeams}>
          + From selected beams
        </button>
        {custom && (
          <button className="danger" title={`Delete custom elevation ${custom.label}`} onClick={removeCustom}>
            Delete {custom.label}
          </button>
        )}
        <label title="Show members whose centreline is within this distance of the grid line">
          Within ±{' '}
          <input type="number" min={0} step={50} value={tol} style={{ width: 64 }} onChange={(ev) => setTol(Math.max(0, +ev.target.value || 0))} /> mm
        </label>
        <button onClick={fit}>Fit</button>
        <button className={names ? 'on' : ''} title="Show section names" onClick={() => setNames(!names)}>
          Names
        </button>
        <button className={ffDims ? 'on' : ''} title="Show floor-to-floor heights as dimension lines" onClick={() => setFfDims(!ffDims)}>
          Floor heights
        </button>
        <button className={wire ? '' : 'on'} title="Show members with their section sizes instead of centrelines" onClick={() => setWire(!wire)}>
          3D view
        </button>
        {drawing && (
          <span className="muted">
            {tool === 'column'
              ? 'Click between two levels to place a column on this grid line (snaps to grid crossings).'
              : 'Click start, then end on a level (chained). Right-click/Esc ends the chain.'}
          </span>
        )}
        {stairDraw && (
          <>
            <label title="Which side of the grid line the stair lies on (in plan)">
              Side{' '}
              <select value={side} onChange={(ev) => setSide(+ev.target.value as 1 | -1)}>
                <option value={1}>left of grid</option>
                <option value={-1}>right of grid</option>
              </select>
            </label>
            <label title="Gap between the grid line and the stair edge, mm">
              Offset <input type="number" step={50} value={off} style={{ width: 60 }} onChange={(ev) => setOff(+ev.target.value || 0)} />
            </label>
            <span className="muted">
              {tool === 'flight'
                ? chain
                  ? 'Click the top of the flight (on the upper level).'
                  : 'Click the bottom of the flight; risers are fitted to the rise, treads to the going.'
                : chain
                  ? 'Click the other end of the landing.'
                  : 'Click one end of the landing at its level.'}
            </span>
          </>
        )}
      </div>
      {!grid || !e || !x ? (
        <div className="muted" style={{ padding: '60px 20px' }}>
          No grids yet. Draw grids in the plan, then pick one here to see its elevation.
        </div>
      ) : (
        <svg width={size.w} height={size.h}>
          <g className="nosel">
            {e.levels.map((l) => (
              <g key={l.name}>
                <line x1={sl} x2={sr} y1={Y(l.z)} y2={Y(l.z)} stroke="var(--grid)" strokeDasharray="6 4" />
                <text x={sl - 6} y={Y(l.z)} dy={-3} textAnchor="end" fill="var(--gridText)" fontSize={12}>
                  {l.name}
                </text>
                <text x={sl - 6} y={Y(l.z)} dy={12} textAnchor="end" fill="var(--muted)" fontSize={11}>
                  {l.z >= 0 ? '+' : ''}
                  {fmt(l.z)}
                </text>
              </g>
            ))}
            {e.refPlanes.map((l, i) => (
              <g key={'rp' + i}>
                <line x1={sl} x2={sr} y1={Y(l.z)} y2={Y(l.z)} stroke="var(--accent2)" strokeOpacity={0.7} strokeDasharray="14 4 2 4" />
                <text x={sr + 6} y={Y(l.z)} dy={4} fill="var(--accent2)" fontSize={11}>
                  {l.name} {l.z >= 0 ? '+' : ''}
                  {fmt(l.z)}
                </text>
              </g>
            ))}
            {e.grids.map((g) => (
              <g key={g.id}>
                <line x1={X(g.s)} x2={X(g.s)} y1={bubbleY + 12} y2={Y(x.z0) + 20} stroke="var(--grid)" strokeDasharray="10 4 2 4" />
                <circle cx={X(g.s)} cy={bubbleY} r={12} fill="var(--bg)" stroke="var(--grid)" />
                <text x={X(g.s)} y={bubbleY} dy={4} textAnchor="middle" fill="var(--gridText)" fontSize={12}>
                  {g.label}
                </text>
              </g>
            ))}
            {ffDims &&
              lvls.slice(1).map((l, i) => {
                const y0 = Y(lvls[i].z),
                  y1 = Y(l.z);
                return (
                  <g key={'ff' + l.name} stroke="var(--dim)">
                    <line x1={dimX} x2={dimX} y1={y0} y2={y1} />
                    {[y0, y1].map((y, j) => (
                      <line key={j} x1={dimX - 4} x2={dimX + 4} y1={y + 4} y2={y - 4} />
                    ))}
                    <text transform={`translate(${dimX + 4} ${(y0 + y1) / 2}) rotate(-90)`} dy={10} textAnchor="middle" fill="var(--dim)" stroke="none" fontSize={11}>
                      {fmt(l.z - lvls[i].z)}
                    </text>
                  </g>
                );
              })}
            {e.grids.slice(1).map((g, i) => {
              const a = e.grids[i].s,
                y = Y(x.z0) + 34;
              return (
                <g key={'d' + g.id}>
                  <line x1={X(a)} x2={X(g.s)} y1={y} y2={y} stroke="var(--dim)" />
                  <text x={(X(a) + X(g.s)) / 2} y={y} dy={-4} textAnchor="middle" fill="var(--dim)" fontSize={11}>
                    {fmt(g.s - a)}
                  </text>
                </g>
              );
            })}
          </g>
          {wire ? (
            // centrelines as in the 3D wireframe; members sit on their level, cut beams show as points
            <g strokeWidth={2.5} style={{ cursor: 'pointer' }}>
              {e.slabs.map((s, i) => (
                <line key={s.id + i} x1={X(s.s0)} x2={X(s.s1)} y1={Y(s.z)} y2={Y(s.z)} stroke={sel.has(s.id) ? 'var(--sel)' : checked.has(s.id) ? 'var(--checked)' : 'var(--slabEdge)'} strokeWidth={7} strokeOpacity={0.45} onPointerUp={(ev) => pick(s.id, ev)} />
              ))}
              {e.beams.map((b) => (
                <line key={b.id} x1={X(b.s0)} x2={X(b.s1)} y1={Y(b.z)} y2={Y(b.z)} stroke={fill(b.id, 'var(--beam)')} onPointerUp={(ev) => pick(b.id, ev)} />
              ))}
              {e.cuts.map((b) => (
                <circle key={b.id} cx={X((b.s0 + b.s1) / 2)} cy={Y(b.z)} r={4} fill={fill(b.id, 'var(--beam)')} stroke="var(--text)" strokeWidth={1} onPointerUp={(ev) => pick(b.id, ev)} />
              ))}
              {e.columns.map((c) => (
                <line key={c.id} x1={X((c.s0 + c.s1) / 2)} x2={X((c.s0 + c.s1) / 2)} y1={Y(c.z0)} y2={Y(c.z1)} stroke={fill(c.id, 'var(--col)')} onPointerUp={(ev) => pick(c.id, ev)} />
              ))}
            </g>
          ) : (
            <>
            {e.slabs.map((s, i) => (
              <rect key={s.id + i} x={X(s.s0)} y={Y(s.z)} width={view.k * (s.s1 - s.s0)} height={Math.max(view.k * s.t, 1.5)} fill={sel.has(s.id) ? 'var(--sel)' : checked.has(s.id) ? 'var(--checked)' : 'var(--slabEdge)'} onPointerUp={(ev) => pick(s.id, ev)} style={{ cursor: 'pointer' }} />
            ))}
            {e.beams.map((b) => (
              <rect key={b.id} x={X(b.s0)} y={Y(b.z)} width={view.k * (b.s1 - b.s0)} height={view.k * b.depth} fill={fill(b.id, 'var(--beam)')} fillOpacity={0.75} stroke="var(--colEdge)" onPointerUp={(ev) => pick(b.id, ev)} style={{ cursor: 'pointer' }} />
            ))}
            {e.cuts.map((b) => (
              <rect key={b.id} x={X(b.s0)} y={Y(b.z)} width={view.k * (b.s1 - b.s0)} height={view.k * b.depth} fill={fill(b.id, 'var(--beam)')} fillOpacity={0.9} stroke="var(--text)" strokeDasharray="3 2" onPointerUp={(ev) => pick(b.id, ev)} style={{ cursor: 'pointer' }} />
            ))}
            {e.columns.map((c) => (
              <rect key={c.id} x={X(c.s0)} y={Y(c.z1)} width={view.k * (c.s1 - c.s0)} height={view.k * (c.z1 - c.z0)} fill={fill(c.id, 'var(--col)')} fillOpacity={0.75} stroke="var(--colEdge)" onPointerUp={(ev) => pick(c.id, ev)} style={{ cursor: 'pointer' }} />
            ))}
            </>
          )}
          {/* flights and landings: solid when within the tolerance of the grid, faint when seen beyond it */}
          <g style={{ cursor: stairDraw ? undefined : 'pointer' }}>
            {e.stair.map((st) => {
              const s = sel.has(st.id),
                fl = st.kind === 'flight';
              return (
                <g key={st.id} opacity={st.near ? 1 : 0.35} onPointerUp={(ev) => pick(st.id, ev)}>
                  <polygon points={poly(st.pts)} fill={s ? 'var(--selFill)' : fl ? 'var(--flight)' : 'var(--landing)'} stroke={s ? 'var(--sel)' : fl ? 'var(--flightEdge)' : 'var(--landingEdge)'} strokeWidth={s ? 2 : 1} />
                  {st.risers && <path d={st.risers.zs.map((z) => `M${X(st.risers!.s0)} ${Y(z)}H${X(st.risers!.s1)}`).join('')} stroke="var(--flightEdge)" strokeWidth={0.5} />}
                  {names && (
                    <text x={X(st.pts.reduce((a, p) => a + p[0], 0) / st.pts.length)} y={Y(Math.max(...st.pts.map((p) => p[1])))} dy={-4} textAnchor="middle" fontSize={11} fill={fl ? 'var(--flightEdge)' : 'var(--landingEdge)'} className="halo nosel">
                      {st.name}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
          {stairDraw && (
            <g className="nosel" pointerEvents="none">
              {chain && cur && <line x1={X(chain.s)} y1={Y(chain.z)} x2={X(cur.s)} y2={Y(cur.z)} stroke="#ffc850" strokeWidth={2} strokeDasharray="6 3" />}
              {chain && <circle cx={X(chain.s)} cy={Y(chain.z)} r={4} fill="#ffc850" />}
              {cur && (
                <>
                  <rect x={X(cur.s) - 5} y={Y(cur.z) - 5} width={10} height={10} fill="none" stroke="#39ff9a" strokeWidth={1.5} />
                  <text x={X(cur.s) + 12} y={Y(cur.z) + 20} fill="#ffc850" fontSize={12} className="halo">
                    {`s ${fmt(cur.s)}  z ${fmt(cur.z)}`}
                    {chain ? `  ·  Δs ${fmt(cur.s - chain.s)}  Δz ${fmt(cur.z - chain.z)}` : ''}
                    {cur.kind ? `  [${cur.kind}]` : ''}
                  </text>
                </>
              )}
            </g>
          )}
          {names && (
            <g className="nosel" fontSize={11}>
              {e.beams.map((b) => (
                <text key={b.id} x={X((b.s0 + b.s1) / 2)} y={Y(b.z)} dy={-4} textAnchor="middle" fill="var(--label)" className="halo">
                  {b.section}
                </text>
              ))}
              {e.columns.map((c) => (
                <text key={c.id} transform={`translate(${X(c.s1) + 4} ${Y((c.z0 + c.z1) / 2)}) rotate(-90)`} textAnchor="middle" dy={10} fill="var(--labelCol)" className="halo">
                  {c.section}
                </text>
              ))}
            </g>
          )}
          {(showLoads || colorBy === 'value') && (
            <g className="nosel" fontSize={11} fill="var(--load)" pointerEvents="none">
              {[...e.beams, ...e.columns, ...e.slabs].map((x, i) => {
                const ls = ((byId.get(x.id) as { loads?: { pattern: string; value: number }[] } | undefined)?.loads ?? []).filter((l) => loadPats.includes(l.pattern));
                if (!ls.length) return null;
                // slabs carry shell loads (kN/m²), beams and columns frame loads
                const txt = 't' in x ? ls.map((l) => Math.round(l.value * 1000) / 1000).join(' + ') + ' kN/m²' : ls.map((l) => shortFrameLoad(l as never)).join(' + ');
                // column line loads are earth pressure from basement walls: draw them as their load diagram, i-end at the bottom
                // only global X/Y line loads can be drawn in the view; gravity, Z and local-axis loads keep the text label
                const dist = 'z0' in x ? (ls as unknown as FrameLoad[]).filter((l) => l.kind === 'dist' && (l.dir === 'X' || l.dir === 'Y' || l.dir === 'PX' || l.dir === 'PY')) : [];
                if ('z0' in x && dist.length === ls.length) {
                  const L = x.z1 - x.z0,
                    at = (l: FrameLoad, d: number) => x.z0 + (l.rel ? d * L : d),
                    // component of the load direction along +s; ~0 = perpendicular to the view, drawn dashed at full size
                    along = (l: FrameLoad) => (l.dir.endsWith('X') ? e.u.x : e.u.y),
                    flat = (l: FrameLoad) => Math.abs(along(l)) < 0.05,
                    f = (l: FrameLoad) => (flat(l) ? 1 : along(l)),
                    k = 40 / Math.max(...dist.map((l) => Math.max(Math.abs(l.v1 * f(l)), Math.abs(l.v2 * f(l)))), 1e-9),
                    // the diagram sits on the side the load pushes from, as ETABS draws it, off that face of the column
                    x0 = (l: FrameLoad) => ((l.v1 + l.v2) * f(l) < 0 ? X(x.s1) : X(x.s0)),
                    off = (l: FrameLoad, v: number) => x0(l) - k * v * f(l),
                    ends = new Map<string, [number, number, number]>(); // z, label x, value
                  for (const l of dist) for (const [d, v] of [[l.d1, l.v1], [l.d2, l.v2]]) ends.set(`${Math.round(at(l, d))}|${Math.round(off(l, v))}`, [at(l, d), off(l, v), v]);
                  return (
                    <g key={x.id} stroke="var(--load)" strokeWidth={1}>
                      {dist.map((l, j) => {
                        const za = at(l, l.d1),
                          zb = at(l, l.d2),
                          b = x0(l),
                          n = Math.max(2, Math.round((view.k * Math.abs(zb - za)) / 25));
                        return (
                          <g key={j} strokeDasharray={flat(l) ? '4 3' : undefined}>
                            <polygon points={`${b},${Y(za)} ${off(l, l.v1)},${Y(za)} ${off(l, l.v2)},${Y(zb)} ${b},${Y(zb)}`} fill="var(--load)" fillOpacity={0.12} />
                            {Array.from({ length: n + 1 }, (_, i) => {
                              const t = i / n,
                                xa = off(l, l.v1 + (l.v2 - l.v1) * t),
                                y = Y(za + (zb - za) * t),
                                h = Math.sign(b - xa) * 5;
                              return Math.abs(b - xa) < 6 ? null : <path key={i} d={`M${xa} ${y}H${b}M${b - h} ${y - 3}L${b} ${y}L${b - h} ${y + 3}`} fill="none" strokeDasharray="none" />;
                            })}
                          </g>
                        );
                      })}
                      {[...ends.values()].map(([z, lx, v], j) => (
                        <text key={j} x={lx + (lx > X(x.s0) ? 3 : -3)} y={Y(z)} dy={4} textAnchor={lx > X(x.s0) ? 'start' : 'end'} stroke="none" className="halo">
                          {Math.round(v * 100) / 100}
                        </text>
                      ))}
                    </g>
                  );
                }
                if ('z0' in x)
                  return (
                    <text key={x.id} transform={`translate(${X(x.s0) - 4} ${Y((x.z0 + x.z1) / 2)}) rotate(-90)`} textAnchor="middle" className="halo">
                      {txt}
                    </text>
                  );
                return (
                  <text key={x.id + i} x={X((x.s0 + x.s1) / 2)} y={Y(x.z)} dy={'t' in x ? -16 : 14} textAnchor="middle" className="halo">
                    {txt}
                  </text>
                );
              })}
            </g>
          )}
          {snap && (
            <g className="nosel" pointerEvents="none" stroke="var(--sel)" strokeWidth={2}>
              {tool === 'column' ? (
                <line x1={X(snap.s)} x2={X(snap.s)} y1={Y(snap.z0)} y2={Y(snap.z)} strokeDasharray="6 4" />
              ) : (
                start && <line x1={X(start.s)} x2={X(snap.s)} y1={Y(start.z)} y2={Y(snap.z)} strokeDasharray="6 4" />
              )}
              <circle cx={X(snap.s)} cy={Y(snap.z)} r={5} fill="none" />
            </g>
          )}
        </svg>
      )}
      <ColorLegend items={shown} colorBy={colorBy} patterns={patterns} />
    </div>
  );
}
