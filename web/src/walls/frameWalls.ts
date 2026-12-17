import { columnOn, type Model, type Pt } from '../model/types';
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
