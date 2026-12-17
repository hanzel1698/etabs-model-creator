import { columnOn, uid, type Grid, type Model, type Pt, type Wall, type WallHeight } from '../model/types';
import type { DxfData } from '../underlay/dxf';
import type { Region } from '../underlay/store';

export type { WallHeight };

/** A wall line as drawn (model or drawing coordinates, mm). */
export interface RawWall {
  a: Pt;
  b: Pt;
  t: number;
  height: WallHeight;
  layer: string;
}

/** tol: snap distance (mm); angTol: how far off square a wall may be drawn and still count as square (degrees). */
export interface CleanOpts {
  tol: number;
  angTol: number;
}

export const WALL_DEFAULTS = { tol: 300, angTol: 5, reviewMm: 50, toiletH: 2100 };

/** A wall the engineer should look at: moved far from where it was drawn, not square, or doubled by another layer's wall. */
export const needsReview = (w: Wall) => (w.moved ?? 0) > WALL_DEFAULTS.reviewMm || !!w.unplaced || !!w.overlap;

const MIN_LEN = 50; // shorter segments are drafting debris
const CLUSTER = 50; // columns this close across a line stand on the same line

export function parseWallLayer(name: string): { t: number; height: WallHeight } | null {
  const m = /^S-WALL-(\d+)-(FULL|TOILET|H(\d+))$/i.exec(name.trim());
  if (!m) return null;
  const k = m[2].toUpperCase();
  return { t: +m[1], height: k === 'FULL' ? 'full' : k === 'TOILET' ? 'toilet' : +m[3] };
}

/** A column line: constant coordinate `c` across it, spanning lo..hi along it. */
export interface Line {
  c: number;
  lo: number;
  hi: number;
}

/** Lines through 2+ columns whose `across` coordinates agree within CLUSTER. */
export function columnLines(vals: { c: number; s: number }[]): Line[] {
  const v = [...vals].sort((p, q) => p.c - q.c);
  const out: Line[] = [];
  for (let i = 0; i < v.length; ) {
    let j = i;
    while (j + 1 < v.length && v[j + 1].c - v[i].c <= CLUSTER) j++;
    const g = v.slice(i, j + 1);
    if (g.length >= 2) out.push({ c: g.reduce((s, p) => s + p.c, 0) / g.length, lo: Math.min(...g.map((p) => p.s)), hi: Math.max(...g.map((p) => p.s)) });
    i = j + 1;
  }
  return out;
}

type Dir = 'H' | 'V' | null;
interface Work extends RawWall {
  a0: Pt;
  b0: Pt;
  dir: Dir;
  moved: number;
}

// along = coordinate along the wall, across = constant coordinate of a square wall
const along = (p: Pt, d: 'H' | 'V') => (d === 'H' ? p.x : p.y);
const across = (p: Pt, d: 'H' | 'V') => (d === 'H' ? p.y : p.x);
const pt = (al: number, ac: number, d: 'H' | 'V'): Pt => (d === 'H' ? { x: al, y: ac } : { x: ac, y: al });

/**
 * Fit loosely drafted wall lines onto the structural model: square walls snap onto column-to-column lines
 * (or are straightened in place), ends reach nearby columns and perpendicular walls, and overlapping pieces merge.
 * Walls more than angTol off square are left as drawn and flagged unplaced.
 */
export function cleanWalls(walls: RawWall[], cols: Pt[], grids: Grid[], o: CleanOpts): (RawWall & { moved: number; unplaced: boolean; overlap: boolean })[] {
  // shortcut: skewed ('G') grids and columns are ignored, so walls on them are only straightened; add general-angle lines when a project needs them
  const near = (g: Grid, d: 'X' | 'Y') => cols.some((c) => Math.abs((d === 'X' ? c.x : c.y) - (d === 'X' ? g.x1 : g.y1)) <= CLUSTER);
  const lines = {
    V: [
      ...columnLines(cols.map((c) => ({ c: c.x, s: c.y }))),
      ...grids.filter((g) => g.dir === 'X' && near(g, 'X')).map((g) => ({ c: g.x1, lo: Math.min(g.y1, g.y2), hi: Math.max(g.y1, g.y2) })),
    ],
    H: [
      ...columnLines(cols.map((c) => ({ c: c.y, s: c.x }))),
      ...grids.filter((g) => g.dir === 'Y' && near(g, 'Y')).map((g) => ({ c: g.y1, lo: Math.min(g.x1, g.x2), hi: Math.max(g.x1, g.x2) })),
    ],
  };

  const ws: Work[] = [];
  for (const w of walls) {
    const dx = w.b.x - w.a.x,
      dy = w.b.y - w.a.y;
    if (Math.hypot(dx, dy) < MIN_LEN) continue;
    const ang = (Math.abs((Math.atan2(dy, dx) * 180) / Math.PI) + 180) % 180; // 0..180
    const dir: Dir = Math.min(ang, 180 - ang) <= o.angTol ? 'H' : Math.abs(ang - 90) <= o.angTol ? 'V' : null;
    ws.push({ ...w, a: { ...w.a }, b: { ...w.b }, a0: w.a, b0: w.b, dir, moved: 0 });
  }

  // 1. snap square walls onto the nearest column line within tol, else straighten about the midpoint
  for (const w of ws) {
    if (!w.dir) continue;
    const d = w.dir;
    const mAc = (across(w.a, d) + across(w.b, d)) / 2,
      mAl = (along(w.a, d) + along(w.b, d)) / 2;
    let c = mAc,
      best = o.tol;
    for (const l of lines[d])
      if (mAl >= l.lo - o.tol && mAl <= l.hi + o.tol && Math.abs(l.c - mAc) <= best) (best = Math.abs(l.c - mAc)), (c = l.c);
    w.a = pt(along(w.a, d), c, d);
    w.b = pt(along(w.b, d), c, d);
  }

  // 2. ends: to a column within tol or onto a perpendicular wall's line within tol, whichever is the shorter shift
  //    along the wall (so a T-junction holds even with a column standing near it); ties go to the column
  for (const w of ws) {
    if (!w.dir) continue;
    const d = w.dir,
      pd: 'H' | 'V' = d === 'H' ? 'V' : 'H';
    for (const k of ['a', 'b'] as const) {
      const p = w[k],
        al = along(p, d),
        ac = across(p, d);
      let to: number | null = null,
        shift = Infinity,
        cd = o.tol;
      for (const c of cols) {
        const dist = Math.hypot(c.x - p.x, c.y - p.y);
        if (dist <= cd) (cd = dist), (to = along(c, d)), (shift = Math.abs(along(c, d) - al));
      }
      for (const q of ws) {
        if (q === w || q.dir !== pd) continue;
        const qc = across(q.a, pd), // the perpendicular wall's line, as a coordinate along w
          lo = Math.min(along(q.a, pd), along(q.b, pd)),
          hi = Math.max(along(q.a, pd), along(q.b, pd));
        if (ac >= lo - o.tol && ac <= hi + o.tol && Math.abs(qc - al) <= o.tol && Math.abs(qc - al) < shift) (shift = Math.abs(qc - al)), (to = qc);
      }
      if (to !== null) w[k] = pt(to, ac, d);
    }
  }
  // a stub that snapping squeezed to (almost) nothing, e.g. a nib beside a column
  for (let i = ws.length - 1; i >= 0; i--) if (Math.hypot(ws[i].b.x - ws[i].a.x, ws[i].b.y - ws[i].a.y) < MIN_LEN) ws.splice(i, 1);
  for (const w of ws) w.moved = Math.max(Math.hypot(w.a.x - w.a0.x, w.a.y - w.a0.y), Math.hypot(w.b.x - w.b0.x, w.b.y - w.b0.y));

  // 3. merge collinear overlapping or touching pieces of the same layer
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < ws.length; i++)
      for (let j = i + 1; j < ws.length; j++) {
        const p = ws[i],
          q = ws[j];
        if (!p.dir || p.dir !== q.dir || p.layer !== q.layer) continue;
        const d = p.dir;
        if (Math.abs(across(p.a, d) - across(q.a, d)) > 1) continue;
        const [p0, p1] = [along(p.a, d), along(p.b, d)].sort((x, y) => x - y),
          [q0, q1] = [along(q.a, d), along(q.b, d)].sort((x, y) => x - y);
        if (q0 > p1 + 1 || p0 > q1 + 1) continue;
        const c = across(p.a, d);
        ws[i] = { ...p, a: pt(Math.min(p0, q0), c, d), b: pt(Math.max(p1, q1), c, d), moved: Math.max(p.moved, q.moved) };
        ws.splice(j, 1);
        merged = true;
        break outer;
      }
  }

  // 4. walls of different layers on the same stretch of line: both get flagged, or their loads would add up twice
  const overlap = ws.map(() => false);
  for (let i = 0; i < ws.length; i++)
    for (let j = i + 1; j < ws.length; j++) {
      const p = ws[i],
        q = ws[j];
      if (!p.dir || p.dir !== q.dir || p.layer === q.layer) continue;
      const d = p.dir;
      if (Math.abs(across(p.a, d) - across(q.a, d)) > 1) continue;
      const [p0, p1] = [along(p.a, d), along(p.b, d)].sort((x, y) => x - y),
        [q0, q1] = [along(q.a, d), along(q.b, d)].sort((x, y) => x - y);
      if (Math.min(p1, q1) - Math.max(p0, q0) > 1) overlap[i] = overlap[j] = true;
    }

  return ws.map(({ a, b, t, height, layer, moved, dir }, i) => ({ a, b, t, height, layer, moved, unplaced: !dir, overlap: overlap[i] }));
}

/**
 * Walls for every story from the drawing's S-WALL segments: each story takes the segments whose midpoint lies in
 * its own region (not the "underlay below" one), shifted to model coordinates and fitted to that story's columns.
 */
export function wallsFromDrawing(m: Model, segs: DxfData['walls'], regions: Region[], o: CleanOpts): { walls: Wall[]; badLayers: string[]; outside: number; noRegion: string[] } {
  const badLayers = [...new Set(segs.filter((s) => !parseWallLayer(s.layer)).map((s) => s.layer))];
  const good = segs.filter((s) => parseWallLayer(s.layer));
  const mid = (s: (typeof segs)[number]) => ({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 });
  const inside = (r: Region, p: Pt) => p.x >= r.rect.minX && p.x <= r.rect.maxX && p.y >= r.rect.minY && p.y <= r.rect.maxY;
  const outside = good.filter((s) => !regions.some((r) => inside(r, mid(s)))).length;
  const walls: Wall[] = [];
  const noRegion: string[] = [];
  for (const st of m.stories) {
    const r = regions.find((x) => x.stories.includes(st.name));
    if (!r) {
      noRegion.push(st.name);
      continue;
    }
    const raw: RawWall[] = good
      .filter((s) => inside(r, mid(s)))
      .map((s) => ({ a: { x: s.a.x - r.ref.x, y: s.a.y - r.ref.y }, b: { x: s.b.x - r.ref.x, y: s.b.y - r.ref.y }, layer: s.layer, ...parseWallLayer(s.layer)! }));
    const cols = m.columns.filter((c) => columnOn(m, c, st.name)).map((c) => ({ x: c.x, y: c.y }));
    for (const w of cleanWalls(raw, cols, m.grids, o))
      walls.push({
        id: uid(),
        story: st.name,
        x1: w.a.x,
        y1: w.a.y,
        x2: w.b.x,
        y2: w.b.y,
        t: w.t,
        height: w.height,
        layer: w.layer,
        ...(w.moved >= 1 && { moved: Math.round(w.moved) }),
        ...(w.unplaced && { unplaced: true as const }),
        ...(w.overlap && { overlap: true as const }),
      });
  }
  return { walls, badLayers, outside, noRegion };
}
