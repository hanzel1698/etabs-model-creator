import { describe, expect, it } from 'vitest';
import { cleanWalls, parseWallLayer, wallsFromDrawing, type RawWall } from './readWalls';
import { emptyModel, type Model } from '../model/types';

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

  it('drops a stub that collapses to under 50 mm after snapping', () => {
    expect(cleanWalls([w(100, 0, 280, 0)], cols, [], o)).toHaveLength(0);
  });

  it('keeps a T-junction when a column is near but the wall it meets is closer', () => {
    const r = cleanWalls([w(1000, 2530, 5000, 2530), w(3000, 4900, 3000, 2530)], [...cols, { x: 3150, y: 2350 }], [], o);
    expect(r[1].b).toEqual({ x: 3000, y: 2530 });
  });

  it('flags collinear overlapping walls on different layers', () => {
    const r = cleanWalls([w(0, 0, 6000, 0), w(0, 0, 6000, 0, 'S-WALL-100-TOILET'), w(0, 5000, 6000, 5000)], cols, [], o);
    expect(r.map((x) => x.overlap)).toEqual([true, true, false]);
  });

  it('drops segments shorter than 50 mm', () => {
    expect(cleanWalls([w(1000, 2500, 1030, 2500)], cols, [], o)).toHaveLength(0);
  });
});

describe('wallsFromDrawing', () => {
  const model = (): Model => ({
    ...emptyModel(),
    stories: [
      { name: 'F0', height: 3000, isMaster: true, similarTo: '' },
      { name: 'F1', height: 3000, isMaster: true, similarTo: '' },
      { name: 'F2', height: 3000, isMaster: false, similarTo: 'F1' },
    ],
    columns: [
      { id: 'c1', story: 'F1', x: 0, y: 0, section: 'C', angle: 0 },
      { id: 'c2', story: 'F1', x: 6000, y: 0, section: 'C', angle: 0 },
      { id: 'c3', story: 'F2', x: 0, y: 0, section: 'C', angle: 0 },
      { id: 'c4', story: 'F2', x: 6000, y: 0, section: 'C', angle: 0 },
      { id: 'c5', story: 'F2', x: 3000, y: 0, section: 'C', angle: 0 },
    ] as Model['columns'],
  });
  const region = { id: 'r', stories: ['F1', 'F2'], rect: { minX: 100000, minY: -1000, maxX: 110000, maxY: 9000 }, ref: { x: 100000, y: 0 } };
  const seg = (layer: string, x1: number, y1: number, x2: number, y2: number) => ({ layer, a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
  const o = { tol: 300, angTol: 5 };

  it('gives each floor of a shared region its own copy in model coordinates', () => {
    const r = wallsFromDrawing(model(), [seg('S-WALL-200-FULL', 100000, 100, 106000, 100)], [region], o);
    expect(r.walls.map((w) => w.story)).toEqual(['F1', 'F2']);
    expect(r.walls[0]).toMatchObject({ x1: 0, y1: 0, x2: 6000, y2: 0, t: 200, height: 'full', layer: 'S-WALL-200-FULL', moved: 100 });
    expect(new Set(r.walls.map((w) => w.id)).size).toBe(2);
  });

  it('keeps a segment whose midpoint is inside the region and counts the rest as outside', () => {
    const r = wallsFromDrawing(model(), [seg('S-WALL-100-TOILET', 99500, 4000, 102000, 4000), seg('S-WALL-100-TOILET', 90000, 4000, 99800, 4000)], [region], o);
    expect(r.walls.filter((w) => w.story === 'F1')).toHaveLength(1);
    expect(r.outside).toBe(1);
  });

  it('lists floors with no region', () => {
    expect(wallsFromDrawing(model(), [], [region], o).noRegion).toEqual(['F0']);
  });

  it('lists an unreadable layer once and makes no wall from it', () => {
    const r = wallsFromDrawing(model(), [seg('S-WALL-XX', 100000, 4000, 102000, 4000), seg('S-WALL-XX', 100000, 6000, 102000, 6000)], [region], o);
    expect(r.badLayers).toEqual(['S-WALL-XX']);
    expect(r.walls).toHaveLength(0);
  });

  it("uses only each floor's own columns", () => {
    // ends 250 mm short of x=3000: only F2 has a column there to reach
    const r = wallsFromDrawing(model(), [seg('S-WALL-200-FULL', 100000, 0, 102750, 0)], [region], o);
    expect(r.walls.find((w) => w.story === 'F1')!.x2).toBe(2750);
    expect(r.walls.find((w) => w.story === 'F2')!.x2).toBe(3000);
  });
});
