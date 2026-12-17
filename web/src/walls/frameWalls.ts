import { LEVEL_TOL, columnOn, levelZ, storyElevations, type Beam, type FrameLoad, type Model, type Pt, type Wall } from '../model/types';
import { addBeams, addSlab, innerPoint, planarFaces, simplify, splitSlabsByBeams } from '../model/ops';
import { distToSeg, pointInPoly, polyArea } from '../model/geom';
import { columnLines } from './readWalls';

export const FRAME_DEFAULTS = { spanLimit: 6000, gamma: 21, beamDepth: 450 };
export const WALL_PATTERN = 'WALL LOAD';

const CLUSTER = 50; // same cluster tolerance columnLines uses

/** Segments joining neighbouring columns on each X line and Y line of a story, between column centres. */
export function columnBeamSegs(m: Model, story: string): [Pt, Pt][] {
  const cols = m.columns.filter((c) => columnOn(m, c, story));
  const out: [Pt, Pt][] = [];
  for (const dir of ['x', 'y'] as const) {
    const [al, ac] = dir === 'x' ? (['x', 'y'] as const) : (['y', 'x'] as const);
    for (const l of columnLines(cols.map((c) => ({ c: c[ac], s: c[al] })))) {
      const on = cols.filter((c) => Math.abs(c[ac] - l.c) <= CLUSTER).sort((p, q) => p[al] - q[al]);
      for (let i = 0; i + 1 < on.length; i++) out.push([{ x: on[i].x, y: on[i].y }, { x: on[i + 1].x, y: on[i + 1].y }]);
    }
  }
  return out;
}

const TOL = 1;
type Run = { c: number; lo: number; hi: number }; // across coordinate, extent along the line
type Line = { x1: number; y1: number; x2: number; y2: number };
/** 'h' runs along X, 'v' along Y, null when skewed */
const orient = (l: Line) => (Math.abs(l.y2 - l.y1) <= TOL ? 'h' : Math.abs(l.x2 - l.x1) <= TOL ? 'v' : null);
const runOf = (l: Line, h: boolean): Run =>
  h ? { c: (l.y1 + l.y2) / 2, lo: Math.min(l.x1, l.x2), hi: Math.max(l.x1, l.x2) } : { c: (l.x1 + l.x2) / 2, lo: Math.min(l.y1, l.y2), hi: Math.max(l.y1, l.y2) };
const covers = (r: Run, s: number) => r.lo - TOL <= s && s <= r.hi + TOL;
const same = (u: Pt, v: Pt) => Math.abs(u.x - v.x) <= TOL && Math.abs(u.y - v.y) <= TOL;

/** Beams under the story's placed walls: the stretches no collinear beam covers, extended to the next support and split at columns. */
export function wallBeamSegs(m: Model, story: string): { segs: [Pt, Pt][]; freeEnds: Pt[] } {
  const walls = (m.walls ?? []).filter((w) => w.story === story && !w.unplaced);
  const beams = m.beams.filter((b) => b.story === story && !b.dz);
  const cols = m.columns.filter((c) => columnOn(m, c, story));
  const segs: [Pt, Pt][] = [];
  const freeEnds: Pt[] = [];
  for (const w of walls) {
    const o = orient(w);
    if (!o) continue;
    const h = o === 'h';
    const wr = runOf(w, h);
    const pt = (s: number): Pt => (h ? { x: s, y: wr.c } : { x: wr.c, y: s });
    const coll = beams.filter((b) => orient(b) === o).map((b) => runOf(b, h)).filter((r) => Math.abs(r.c - wr.c) <= TOL);
    const colAt = cols.filter((c) => Math.abs((h ? c.y : c.x) - wr.c) <= CLUSTER).map((c) => (h ? c.x : c.y));
    const stops = [
      ...beams.filter((b) => orient(b) && orient(b) !== o).map((b) => runOf(b, !h)),
      ...walls.filter((v) => orient(v) && orient(v) !== o).map((v) => runOf(v, !h)),
    ].filter((r) => covers(r, wr.c)).map((r) => r.c).concat(colAt);
    // subtract the collinear beams from the wall's interval
    let pieces = [[wr.lo, wr.hi]];
    for (const r of coll)
      pieces = pieces.flatMap(([a, b]) => [[a, Math.min(b, r.lo)], [Math.max(a, r.hi), b]].filter(([p, q]) => q - p > TOL));
    for (let [a, b] of pieces) {
      if (!coll.some((r) => covers(r, a))) {
        const s = stops.filter((s) => s <= a + TOL);
        if (s.length) a = Math.max(...s);
        else freeEnds.push(pt(a));
      }
      if (!coll.some((r) => covers(r, b))) {
        const s = stops.filter((s) => s >= b - TOL);
        if (s.length) b = Math.min(...s);
        else freeEnds.push(pt(b));
      }
      const cuts = [a, ...colAt.filter((s) => s > a + TOL && s < b - TOL).sort((p, q) => p - q), b];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const p = pt(cuts[i]), q = pt(cuts[i + 1]);
        if (!segs.some(([u, v]) => (same(u, p) && same(v, q)) || (same(u, q) && same(v, p)))) segs.push([p, q]);
      }
    }
  }
  return { segs, freeEnds };
}

const level = (x: { dz?: number }) => (x.dz ?? 0) === 0;

/** A slab in each closed bay of the story's beams, except bays that already have a slab or lie in a stair region. */
export function slabsInBays(m: Model, story: string, section: string): { model: Model; added: string[] } {
  const segs = m.beams.filter((b) => b.story === story && level(b)).map((b): [Pt, Pt] => [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }]);
  const slabs = m.slabs.filter((s) => s.story === story && level(s));
  let out = m;
  for (const face of planarFaces(segs, true)) {
    const p = innerPoint(face);
    const inStair = m.stairs.some((r) => p.x >= Math.min(r.x1, r.x2) && p.x <= Math.max(r.x1, r.x2) && p.y >= Math.min(r.y1, r.y2) && p.y <= Math.max(r.y1, r.y2));
    if (inStair || slabs.some((s) => pointInPoly(p, s.pts))) continue;
    out = addSlab(out, simplify(face), story, section);
  }
  return { model: out, added: out.slabs.slice(m.slabs.length).map((s) => s.id) };
}

/** Beam across the middle of each rectangular story slab whose long side exceeds `limit`; other long slabs go in `notSplit`. */
export function halveLongPanels(m: Model, story: string, limit: number, beamSection: string): { model: Model; beams: string[]; notSplit: string[] } {
  const notSplit: string[] = [];
  const beams: string[] = [];
  let out = m;
  const long = (pts: Pt[]) => {
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > limit;
  };
  for (const sl of m.slabs.filter((s) => s.story === story && level(s) && long(s.pts))) {
    const pts = simplify(sl.pts);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const rectangle = pts.length === 4 && Math.abs(polyArea(pts)) - (x1 - x0) * (y1 - y0) > -1 && pts.every((p) => (p.x === x0 || p.x === x1) && (p.y === y0 || p.y === y1));
    if (!rectangle) {
      notSplit.push(sl.id);
      continue;
    }
    const seg: [Pt, Pt] = x1 - x0 >= y1 - y0 ? [{ x: (x0 + x1) / 2, y: y0 }, { x: (x0 + x1) / 2, y: y1 }] : [{ x: x0, y: (y0 + y1) / 2 }, { x: x1, y: (y0 + y1) / 2 }];
    const before = new Set(out.slabs.map((s) => s.id));
    const prevBeams = new Set(out.beams.map((b) => b.id));
    const nb = addBeams(out, [seg], [story], beamSection, 0);
    const split = splitSlabsByBeams(nb, [sl.id]);
    if (!split.split) {
      notSplit.push(sl.id);
      continue;
    }
    out = split.model;
    beams.push(...nb.beams.filter((b) => !prevBeams.has(b.id)).map((b) => b.id));
    notSplit.push(...out.slabs.filter((s) => !before.has(s.id) && long(s.pts)).map((s) => s.id));
  }
  return { model: out, beams, notSplit };
}

/** The lowest other beam above `b` (higher than z0) that runs along b's line over b's midpoint, or null. */
function beamAbove(m: Model, el: ReturnType<typeof storyElevations>, b: Beam, z0: number): Beam | null {
  const mid = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
  const L = Math.hypot(b.x2 - b.x1, b.y2 - b.y1) || 1;
  let best: Beam | null = null;
  let bestZ: number | null = null;
  for (const o of m.beams) {
    const z = o.id === b.id ? null : levelZ(el, o);
    if (z === null || z <= z0 + LEVEL_TOL || (bestZ !== null && z >= bestZ)) continue;
    const Lo = Math.hypot(o.x2 - o.x1, o.y2 - o.y1) || 1;
    const sin = Math.abs((b.x2 - b.x1) * (o.y2 - o.y1) - (b.y2 - b.y1) * (o.x2 - o.x1)) / (L * Lo);
    if (sin < 0.01 && distToSeg(mid, { x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 }) <= 10) {
      best = o;
      bestZ = z;
    }
  }
  return best;
}

/** Elevation of the lowest other beam above `b` (higher than z0) that runs along b's line over b's midpoint, or null. */
export function beamAboveZ(m: Model, el: ReturnType<typeof storyElevations>, b: Beam, z0: number): number | null {
  const o = beamAbove(m, el, b, z0);
  return o ? levelZ(el, o) : null;
}

/** Wall height, mm: toilet or custom as set; full runs up to the soffit of the beam above, else to the next level less a beam depth. */
export function wallHeight(m: Model, w: Wall, toiletH: number): number {
  if (w.height === 'toilet') return toiletH;
  if (typeof w.height === 'number') return w.height;
  const el = storyElevations(m);
  const z0 = el[w.story].top;
  const tmp: Beam = { id: '_wall', story: w.story, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, section: '' };
  const above = beamAbove(m, el, tmp, z0);
  if (above) return levelZ(el, above)! - (m.frameSections.find((s) => s.name === above.section)?.t3 ?? 0) - z0;
  const next = m.stories.find((s) => el[s.name].top > z0 + LEVEL_TOL);
  return (next ? el[next.name].top - z0 : m.stories.find((s) => s.name === w.story)?.height ?? 3000) - FRAME_DEFAULTS.beamDepth;
}

type Part = { d1: number; d2: number; v: number };

/** The maximum load over each stretch of overlapping parts; equal neighbours merged, zero stretches dropped. */
export function envelope(parts: Part[]): Part[] {
  const xs = [...new Set(parts.flatMap((p) => [p.d1, p.d2]))].sort((a, b) => a - b);
  const out: Part[] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const mid = (xs[i] + xs[i + 1]) / 2;
    const v = Math.max(0, ...parts.filter((p) => p.d1 <= mid && mid <= p.d2).map((p) => p.v));
    if (v <= 0) continue;
    const last = out[out.length - 1];
    if (last && last.v === v && last.d2 === xs[i]) last.d2 = xs[i + 1];
    else out.push({ d1: xs[i], d2: xs[i + 1], v });
  }
  return out;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Replaces the story's generated wall loads with a line load per wall stretch on each collinear beam. */
export function wallLoads(m: Model, story: string, gamma: number, toiletH: number): { model: Model; loaded: number; handLoaded: string[] } {
  const mine = (b: Beam) => b.story === story && !b.dz;
  const beams = m.beams.map((b) => (mine(b) && b.loads ? { ...b, loads: b.loads.filter((l) => l.src !== 'wall') } : b));
  const parts = new Map<string, Part[]>();
  let loaded = 0;
  for (const w of (m.walls ?? []).filter((w) => w.story === story && !w.unplaced)) {
    const h = wallHeight(m, w, toiletH);
    if (h <= 0) continue;
    const v = r3(((w.t / 1000) * (h / 1000)) * gamma);
    let hit = false;
    for (const b of beams.filter(mine)) {
      const L = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
      if (L <= TOL) continue;
      const ux = (b.x2 - b.x1) / L, uy = (b.y2 - b.y1) / L;
      const at = (x: number, y: number) => ({ t: (x - b.x1) * ux + (y - b.y1) * uy, off: Math.abs((x - b.x1) * uy - (y - b.y1) * ux) });
      const p = at(w.x1, w.y1), q = at(w.x2, w.y2);
      if (p.off > TOL || q.off > TOL) continue;
      const d1 = Math.max(0, Math.min(p.t, q.t)), d2 = Math.min(L, Math.max(p.t, q.t));
      if (d2 - d1 <= TOL) continue;
      parts.set(b.id, [...(parts.get(b.id) ?? []), { d1, d2, v }]);
      hit = true;
    }
    if (hit) loaded++;
  }
  const handLoaded: string[] = [];
  const out = beams.map((b) => {
    const env = envelope(parts.get(b.id) ?? []);
    if (!env.length) return b;
    if (b.loads?.some((l) => !l.src && l.pattern === WALL_PATTERN)) handLoaded.push(b.id);
    const add: FrameLoad[] = env.map((e) => ({ pattern: WALL_PATTERN, kind: 'dist', force: 'F', dir: 'Gravity', rel: false, d1: r3(e.d1), d2: r3(e.d2), v1: e.v, v2: e.v, src: 'wall' }));
    return { ...b, loads: [...(b.loads ?? []), ...add] };
  });
  return { model: { ...m, beams: out }, loaded, handLoaded };
}
