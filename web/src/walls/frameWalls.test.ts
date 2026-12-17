import { describe, expect, it } from 'vitest';
import { columnBeamSegs, halveLongPanels, slabsInBays, wallBeamSegs } from './frameWalls';
import { addBeams, addColumns, addSlab } from '../model/ops';
import { polyArea } from '../model/geom';
import { emptyModel, type Model, type Pt, type Wall } from '../model/types';

const P = (x: number, y: number): Pt => ({ x, y });
const grid = (pts: Pt[]) => addColumns(emptyModel(), pts, ['Story1'], 'C400x400', 0);
const base = [0, 6000, 12000].flatMap((x) => [0, 5000].map((y) => P(x, y)));
const has = (segs: [Pt, Pt][], a: Pt, b: Pt) =>
  segs.some(([p, q]) => (p.x === a.x && p.y === a.y && q.x === b.x && q.y === b.y) || (p.x === b.x && p.y === b.y && q.x === a.x && q.y === a.y));

describe('columnBeamSegs', () => {
  it('on a 3x2 column grid gives 7 segments', () => {
    const s = columnBeamSegs(grid(base), 'Story1');
    expect(s.length).toBe(7);
    expect(s.filter(([a, b]) => a.y === b.y).length).toBe(4);
    expect(s.filter(([a, b]) => a.x === b.x).length).toBe(3);
    expect(has(s, P(0, 0), P(6000, 0))).toBe(true);
    expect(has(s, P(6000, 0), P(6000, 5000))).toBe(true);
  });
  it('a column 30 mm off the line still joins it', () => {
    const s = columnBeamSegs(grid(base.map((p) => (p.x === 6000 && p.y === 0 ? P(6000, 30) : p))), 'Story1');
    expect(has(s, P(0, 0), P(6000, 30))).toBe(true);
  });
  it('a lone column on its own line gives no segment', () => {
    expect(columnBeamSegs(grid([...base, P(3000, 2500)]), 'Story1').length).toBe(7);
  });
});

const framed = (pts: Pt[]) => {
  const m = grid(pts);
  return addBeams(m, columnBeamSegs(m, 'Story1'), ['Story1'], 'B300x450', 0);
};
const wall = (x1: number, y1: number, x2: number, y2: number, extra: Partial<Wall> = {}): Wall =>
  ({ id: `w${x1}_${y1}_${x2}_${y2}`, story: 'Story1', x1, y1, x2, y2, t: 200, height: 'full', layer: 'S-WALL-200-FULL', ...extra });
const withWalls = (m: Model, ...walls: Wall[]): Model => ({ ...m, walls });

describe('wallBeamSegs', () => {
  it('a mid-bay wall extends to the primaries on both sides', () => {
    const r = wallBeamSegs(withWalls(framed(base), wall(3000, 1000, 3000, 4000)), 'Story1');
    expect(r.segs.length).toBe(1);
    expect(has(r.segs, P(3000, 0), P(3000, 5000))).toBe(true);
    expect(r.freeEnds).toEqual([]);
  });
  it('a T-junction wall stops on the other wall\'s line', () => {
    const r = wallBeamSegs(withWalls(framed(base), wall(3000, 0, 3000, 5000), wall(0, 2500, 3000, 2500)), 'Story1');
    expect(has(r.segs, P(0, 2500), P(3000, 2500))).toBe(true);
    expect(r.segs.some(([a, b]) => a.y === 2500 && b.y === 2500 && Math.max(a.x, b.x) > 3000)).toBe(false);
    expect(r.freeEnds).toEqual([]);
  });
  it('a wall on a column line adds no beam', () => {
    expect(wallBeamSegs(withWalls(framed(base), wall(0, 0, 12000, 0)), 'Story1').segs).toEqual([]);
  });
  it('a wall partly on a primary only beams the uncovered part', () => {
    const r = wallBeamSegs(withWalls(framed(base), wall(6000, 0, 6000, 7000)), 'Story1');
    expect(r.segs.length).toBe(1);
    expect(has(r.segs, P(6000, 5000), P(6000, 7000))).toBe(true);
    expect(r.freeEnds).toEqual([P(6000, 7000)]);
  });
  it('a wall ending on a column is not extended', () => {
    const r = wallBeamSegs(withWalls(framed([...base, P(12000, 2500)]), wall(6000, 2500, 12000, 2500)), 'Story1');
    expect(r.segs.length).toBe(1);
    expect(has(r.segs, P(6000, 2500), P(12000, 2500))).toBe(true);
    expect(r.freeEnds).toEqual([]);
  });
  it('a seg over a column is split there', () => {
    const r = wallBeamSegs(withWalls(grid([P(3000, 2500)]), wall(3000, -2000, 3000, 7000)), 'Story1');
    expect(r.segs.length).toBe(2);
    expect(has(r.segs, P(3000, -2000), P(3000, 2500))).toBe(true);
    expect(has(r.segs, P(3000, 2500), P(3000, 7000))).toBe(true);
    expect(r.freeEnds.length).toBe(2);
  });
  it('story with walls but no columns or beams does not throw', () => {
    const r = wallBeamSegs(withWalls(emptyModel(), wall(0, 0, 4000, 0)), 'Story1');
    expect(r.segs.length).toBe(1);
    expect(has(r.segs, P(0, 0), P(4000, 0))).toBe(true);
    expect(r.freeEnds.length).toBe(2);
  });
  it('unplaced walls get no beam', () => {
    expect(wallBeamSegs(withWalls(framed(base), wall(3000, 1000, 3000, 4000, { unplaced: true })), 'Story1').segs).toEqual([]);
  });
});

const rect = (w: number, h: number): Pt[] => [P(0, 0), P(w, 0), P(w, h), P(0, h)];
const beamsOf = (m: Model, w: number, h: number) =>
  addBeams(emptyModel(), [[P(0, 0), P(w, 0)], [P(w, 0), P(w, h)], [P(w, h), P(0, h)], [P(0, h), P(0, 0)]], ['Story1'], 'B300x450', 0);
const withSlab = (w: number, h: number, pts: Pt[] = rect(w, h)) => addSlab(beamsOf(emptyModel(), w, h), pts, 'Story1', 'S150');

describe('slabsInBays', () => {
  it('one bay of four beams gets one slab', () => {
    const r = slabsInBays(beamsOf(emptyModel(), 6000, 5000), 'Story1', 'S150');
    expect(r.added.length).toBe(1);
    expect(Math.abs(polyArea(r.model.slabs[0].pts))).toBeCloseTo(30e6);
  });
  it('a bay that already has a slab is skipped', () => {
    expect(slabsInBays(withSlab(6000, 5000), 'Story1', 'S150').added).toEqual([]);
  });
  it('a bay inside a stair region is skipped', () => {
    const m = { ...beamsOf(emptyModel(), 6000, 5000), stairs: [{ id: 's', name: 'STAIR-01', x1: 6100, y1: 5100, x2: -100, y2: -100, flights: [], landings: [] }] } as unknown as Model;
    expect(slabsInBays(m, 'Story1', 'S150').added).toEqual([]);
  });
});

describe('halveLongPanels', () => {
  it('8000x4000 slab with limit 6000 is halved', () => {
    const r = halveLongPanels(withSlab(8000, 4000), 'Story1', 6000, 'B300x450');
    expect(r.beams.length).toBe(1);
    const b = r.model.beams.find((x) => x.id === r.beams[0])!;
    expect([b.x1, b.y1, b.x2, b.y2].join()).toBe([4000, 0, 4000, 4000].join());
    expect(r.model.slabs.map((s) => Math.abs(polyArea(s.pts)))).toEqual([16e6, 16e6]);
    expect(r.notSplit).toEqual([]);
  });
  it('5000x4000 slab is left alone', () => {
    const r = halveLongPanels(withSlab(5000, 4000), 'Story1', 6000, 'B300x450');
    expect(r.beams).toEqual([]);
    expect(r.notSplit).toEqual([]);
  });
  it('14000x4000 slab is halved once and listed', () => {
    const r = halveLongPanels(withSlab(14000, 4000), 'Story1', 6000, 'B300x450');
    expect(r.beams.length).toBe(1);
    expect(r.notSplit.length).toBe(2);
  });
  it('an L-shaped slab over the limit is listed, not split', () => {
    const L = [P(0, 0), P(8000, 0), P(8000, 2000), P(2000, 2000), P(2000, 4000), P(0, 4000)];
    const m = withSlab(8000, 4000, L);
    const r = halveLongPanels(m, 'Story1', 6000, 'B300x450');
    expect(r.beams).toEqual([]);
    expect(r.notSplit).toEqual([m.slabs[0].id]);
  });
});
