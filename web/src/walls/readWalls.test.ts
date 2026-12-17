import { describe, expect, it } from 'vitest';
import { cleanWalls, parseWallLayer, type RawWall } from './readWalls';

describe('parseWallLayer', () => {
  it('reads thickness and height kind from the layer name', () => {
    expect(parseWallLayer('S-WALL-200-FULL')).toEqual({ t: 200, height: 'full' });
    expect(parseWallLayer('s-wall-100-toilet')).toEqual({ t: 100, height: 'toilet' });
    expect(parseWallLayer('S-WALL-200-H2400')).toEqual({ t: 200, height: 2400 });
    expect(parseWallLayer('S-WALL-200')).toBeNull();
    expect(parseWallLayer('A-WALL')).toBeNull();
  });
});

describe('cleanWalls', () => {
  const cols = [
    { x: 0, y: 0 },
    { x: 6000, y: 0 },
    { x: 0, y: 5000 },
    { x: 6000, y: 5000 },
  ];
  const o = { tol: 300, angTol: 5 };
  const w = (x1: number, y1: number, x2: number, y2: number, layer = 'S-WALL-200-FULL'): RawWall => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, t: 200, height: 'full', layer });

  it('snaps a skewed, offset wall onto the column line', () => {
    const [r] = cleanWalls([w(0, 120, 6000, 120 + 6000 * Math.tan((2 * Math.PI) / 180))], cols, [], o);
    expect(r.a.y).toBe(0);
    expect(r.b.y).toBe(0);
    expect([r.a.x, r.b.x].sort((p, q) => p - q)).toEqual([0, 6000]);
    expect(r.moved).toBeGreaterThan(120);
    expect(r.unplaced).toBe(false);
  });

  it('extends a short end to the column', () => {
    const [r] = cleanWalls([w(200, 0, 6000, 0)], cols, [], o);
    expect(r.a.x).toBe(0);
  });

  it('joins a T-junction without moving the stem to a column line', () => {
    const r = cleanWalls([w(0, 0, 6000, 0), w(3000, 2500, 3000, 180)], cols, [], o);
    expect(r[1].a).toEqual({ x: 3000, y: 2500 });
    expect(r[1].b).toEqual({ x: 3000, y: 0 });
  });

  it('straightens a wall far from any column line without moving it', () => {
    const [r] = cleanWalls([w(1000, 2500, 5000, 2560)], cols, [], o);
    expect(r.a.y).toBe(2530);
    expect(r.b.y).toBe(2530);
    expect(r.moved).toBeCloseTo(30);
    expect(r.unplaced).toBe(false);
  });

  it('leaves a 30° wall as drawn and flags it', () => {
    const b = { x: 1000 + 2000 * Math.cos(Math.PI / 6), y: 1000 + 2000 * Math.sin(Math.PI / 6) };
    const [r] = cleanWalls([w(1000, 1000, b.x, b.y)], cols, [], o);
    expect(r.unplaced).toBe(true);
    expect(r.a).toEqual({ x: 1000, y: 1000 });
    expect(r.b.x).toBeCloseTo(b.x);
  });

  it('merges collinear overlapping pieces of the same layer', () => {
    const r = cleanWalls([w(0, 0, 3500, 0), w(3000, 0, 6000, 0)], cols, [], o);
    expect(r).toHaveLength(1);
    expect([r[0].a.x, r[0].b.x].sort((p, q) => p - q)).toEqual([0, 6000]);
  });

  it('drops segments shorter than 50 mm', () => {
    expect(cleanWalls([w(1000, 2500, 1030, 2500)], cols, [], o)).toHaveLength(0);
  });
});
