import { describe, expect, it } from 'vitest';
import { columnBeamSegs, wallBeamSegs } from './frameWalls';
import { addBeams, addColumns } from '../model/ops';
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
