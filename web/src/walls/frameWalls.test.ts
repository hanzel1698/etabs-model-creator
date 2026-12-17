import { describe, expect, it } from 'vitest';
import { columnBeamSegs } from './frameWalls';
import { addColumns } from '../model/ops';
import { emptyModel, type Pt } from '../model/types';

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
