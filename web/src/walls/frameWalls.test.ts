import { describe, expect, it } from 'vitest';
import { columnBeamSegs, envelope, frameFromWalls, halveLongPanels, slabsInBays, wallBeamSegs, wallHeight, wallLoads, type FrameOpts } from './frameWalls';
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
  it('columns 0.5 mm apart on the wall line give no zero-length beam', () => {
    const m = grid([P(3000, 2500)]);
    const r = wallBeamSegs(withWalls({ ...m, columns: [...m.columns, { ...m.columns[0], id: 'c2', y: 2500.5 }] }, wall(3000, 0, 3000, 5000)), 'Story1');
    expect(r.segs.every(([a, b]) => Math.hypot(b.x - a.x, b.y - a.y) > 1)).toBe(true);
    expect(r.segs.length).toBe(2);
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
  it('a stair rect in the middle of the bay leaves it without a slab', () => {
    const m = { ...beamsOf(emptyModel(), 6000, 5000), stairs: [{ id: 's', name: 'STAIR-01', x1: 2000, y1: 1500, x2: 4000, y2: 3500, flights: [], landings: [] }] } as unknown as Model;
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
  it('a rectangle with a vertex 0.3 mm off is still halved', () => {
    const r = halveLongPanels(withSlab(8000, 4000, [P(0, 0), P(8000, 0.3), P(8000, 4000), P(0, 4000)]), 'Story1', 6000, 'B300x450');
    expect(r.beams.length).toBe(1);
    expect(r.model.slabs.length).toBe(2);
  });
  it('a trapezoid over the limit is listed, not split', () => {
    const m = withSlab(8000, 4000, [P(0, 0), P(8000, 0), P(7000, 4000), P(0, 4000)]);
    const r = halveLongPanels(m, 'Story1', 6000, 'B300x450');
    expect(r.beams).toEqual([]);
    expect(r.notSplit).toEqual([m.slabs[0].id]);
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

describe('envelope', () => {
  it('keeps the larger load over the overlap', () => {
    expect(envelope([{ d1: 0, d2: 4000, v: 5 }, { d1: 2000, d2: 6000, v: 3 }])).toEqual([{ d1: 0, d2: 4000, v: 5 }, { d1: 4000, d2: 6000, v: 3 }]);
  });
});

const twoStories = (): Model => {
  const m = emptyModel();
  return { ...m, stories: [{ ...m.stories[0], name: 'Story1', height: 3000 }, { ...m.stories[0], name: 'Story2', height: 3000 }], loadPatterns: [...m.loadPatterns, { name: 'WALL LOAD', type: 'SuperDead', selfWeight: 0 }] };
};
const sec = (m: Model, t2: number, t3: number): Model => ({ ...m, frameSections: [...m.frameSections, { name: `B${t2}x${t3}`, shape: 'Rectangle', t2, t3, material: '4000Psi', fromEtabs: false }] });

describe('wallHeight', () => {
  it('full subtracts the beam above\'s depth', () => {
    const m = addBeams(sec(twoStories(), 300, 500), [[P(0, 0), P(6000, 0)]], ['Story2'], 'B300x500', 0);
    expect(wallHeight(m, wall(1000, 0, 4000, 0), 2100)).toBe(2500);
  });
  it('full with no beam above uses 450', () => {
    expect(wallHeight(twoStories(), wall(1000, 0, 4000, 0), 2100)).toBe(2550);
  });
  it('full on the top story uses the story height less 450', () => {
    expect(wallHeight(twoStories(), wall(1000, 0, 4000, 0, { story: 'Story2' }), 2100)).toBe(2550);
  });
  it('toilet and custom heights', () => {
    expect(wallHeight(twoStories(), wall(0, 0, 1000, 0, { height: 'toilet' }), 2100)).toBe(2100);
    expect(wallHeight(twoStories(), wall(0, 0, 1000, 0, { height: 2400 }), 2100)).toBe(2400);
  });
});

describe('wallLoads', () => {
  const beamsOf = (m: Model) => m.beams.filter((b) => b.story === 'Story1');
  it('a 200 full wall on a 6 m beam gives 10.5 kN/m over its own length only', () => {
    let m = addBeams(sec(twoStories(), 300, 500), [[P(0, 0), P(6000, 0)]], ['Story2'], 'B300x500', 0);
    m = withWalls(addBeams(m, [[P(0, 0), P(6000, 0)]], ['Story1'], 'B300x450', 0), wall(1000, 0, 4000, 0));
    const r = wallLoads(m, 'Story1', 21, 2100);
    const l = beamsOf(r.model)[0].loads!;
    expect(l.length).toBe(1);
    expect(l[0]).toMatchObject({ pattern: 'WALL LOAD', kind: 'dist', force: 'F', dir: 'Gravity', rel: false, d1: 1000, d2: 4000, v1: 10.5, v2: 10.5, src: 'wall' });
    expect(r.loaded).toBe(1);
  });
  it('a wall across a column loads both beams', () => {
    const m = withWalls(addBeams(twoStories(), [[P(0, 0), P(6000, 0)], [P(6000, 0), P(12000, 0)]], ['Story1'], 'B300x450', 0), wall(0, 0, 12000, 0));
    const bs = beamsOf(wallLoads(m, 'Story1', 21, 2100).model);
    expect(bs.map((b) => [b.loads![0].d1, b.loads![0].d2])).toEqual([[0, 6000], [0, 6000]]);
  });
  it('re-running replaces, hand loads stay and are listed', () => {
    let m = withWalls(addBeams(twoStories(), [[P(0, 0), P(6000, 0)]], ['Story1'], 'B300x450', 0), wall(0, 0, 6000, 0));
    const hand = { pattern: 'WALL LOAD', kind: 'dist' as const, force: 'F' as const, dir: 'Gravity' as const, rel: false, d1: 0, d2: 6000, v1: 1, v2: 1 };
    m = { ...m, beams: m.beams.map((b) => ({ ...b, loads: [hand] })) };
    const r = wallLoads(wallLoads(m, 'Story1', 21, 2100).model, 'Story1', 21, 2100);
    const b = beamsOf(r.model)[0];
    expect(b.loads!.filter((l) => l.src === 'wall').length).toBe(1);
    expect(b.loads!.filter((l) => !l.src).length).toBe(1);
    expect(r.handLoaded).toEqual([b.id]);
  });
  it('overlapping 200 full and 100 toilet walls are not added together', () => {
    const m = withWalls(addBeams(twoStories(), [[P(0, 0), P(6000, 0)]], ['Story1'], 'B300x450', 0), wall(0, 0, 4000, 0), wall(2000, 0, 6000, 0, { t: 100, height: 'toilet' }));
    const l = beamsOf(wallLoads(m, 'Story1', 21, 2100).model)[0].loads!;
    expect(l.map((x) => [x.d1, x.d2, x.v1])).toEqual([[0, 4000, 10.71], [4000, 6000, 4.41]]);
  });
});

describe('frameFromWalls', () => {
  const sections = ['B230x400', 'B250x500', 'B300x450', 'B300x600', 'B300x700', 'B300x800'];
  const listed = (m: Model): Model => ({ ...m, frameSections: [...m.frameSections, ...sections.map((n) => ({ name: n, shape: 'Rectangle' as const, t2: +n.slice(1).split('x')[0], t3: +n.split('x')[1], material: '4000Psi', fromEtabs: false }))] });
  const building = (pts: Pt[] = base): Model => {
    const m = addColumns(listed(twoStories()), pts, ['Story1', 'Story2'], 'C400x400', 0);
    return { ...m, walls: ['Story1', 'Story2'].map((story) => wall(3000, 1000, 3000, 4000, { id: `w${story}`, story })) };
  };
  const opts = (o: Partial<FrameOpts> = {}): FrameOpts => ({ stories: ['Story1', 'Story2'], slabStories: ['Story2'], spanLimit: 6000, gamma: 21, toiletH: 2100, beamSection: 'B300x450', slabSection: 'S150', ...o });
  const run = (m: Model, o?: Partial<FrameOpts>) => {
    const r = frameFromWalls(m, opts(o));
    if ('error' in r) throw new Error(r.error);
    return r;
  };

  it('missing WALL LOAD returns error and no model', () => {
    const m = building();
    const r = frameFromWalls({ ...m, loadPatterns: m.loadPatterns.filter((p) => p.name !== 'WALL LOAD') }, opts());
    expect(r).toEqual({ error: 'Define the WALL LOAD pattern in ETABS and read the model again.' });
  });

  it('two-story run frames, slabs, sizes and loads', () => {
    const m = building();
    const { model, report } = run(m);
    const per = Object.fromEntries(report.perStory.map((s) => [s.story, s]));
    expect(per.Story1).toMatchObject({ columnBeams: 7, wallBeams: 1, slabsAdded: 0, wallsLoaded: 1 });
    expect(per.Story2.columnBeams).toBe(7);
    expect(per.Story2.slabsAdded).toBeGreaterThan(0);
    const names = new Set(model.frameSections.map((s) => s.name));
    expect(model.beams.every((b) => names.has(b.section))).toBe(true);
    const above = model.beams.find((b) => b.story === 'Story2' && b.x1 === 3000 && b.x2 === 3000)!;
    const d = model.frameSections.find((s) => s.name === above.section)!.t3;
    const under = model.beams.find((b) => b.story === 'Story1' && b.x1 === 3000 && b.x2 === 3000)!;
    expect(under.loads!.map((l) => [l.d1, l.d2, l.v1])).toEqual([[1000, 4000, Math.round(0.2 * ((3000 - d) / 1000) * 21 * 1000) / 1000]]);
    expect(d).not.toBe(450);
  });

  it('running twice changes nothing the second time', () => {
    const once = run(building()).model;
    const twice = run(once);
    expect(twice.model.beams.map((b) => b.id)).toEqual(once.beams.map((b) => b.id));
    expect(twice.model.slabs.map((s) => s.id)).toEqual(once.slabs.map((s) => s.id));
    expect(twice.model.beams.map((b) => b.loads ?? [])).toEqual(once.beams.map((b) => b.loads ?? []));
    expect(twice.report.perStory.every((s) => s.columnBeams + s.wallBeams + s.slabsAdded + s.slabsSplit + s.halved === 0)).toBe(true);
  });

  it('a deleted open-bay slab is refilled on re-run, but not when the story is unticked for slabs', () => {
    const once = run(building()).model;
    const gone = { ...once, slabs: once.slabs.slice(1) };
    const again = run(gone);
    expect(again.model.slabs.length).toBe(once.slabs.length);
    expect(again.report.perStory.find((s) => s.story === 'Story2')!.slabsAdded).toBe(1);
    const unticked = run(gone, { slabStories: [] });
    expect(unticked.model.slabs.length).toBe(once.slabs.length - 1);
  });

  it('long column beam is listed', () => {
    const m = { ...addColumns(listed(twoStories()), [P(0, 0), P(9000, 0)], ['Story1'], 'C400x400', 0), walls: [] };
    const { model, report } = run(m, { stories: ['Story1'], slabStories: [] });
    expect(report.longColumnBeams).toEqual(model.beams.map((b) => b.id));
  });

  it('an existing slab crossed by a new wall beam is split', () => {
    let m = building();
    m = addSlab(m, rect(6000, 5000), 'Story2', 'S150');
    const { report } = run(m);
    expect(report.perStory.find((s) => s.story === 'Story2')!.slabsSplit).toBe(1);
  });

  it('a slab left whole over an existing beam is not split by a new beam in another bay', () => {
    let m = building();
    m = addBeams(m, [...columnBeamSegs(m, 'Story2'), [P(9000, 0), P(9000, 5000)]], ['Story2'], 'B300x450', 0);
    m = addSlab(m, [P(6000, 0), P(12000, 0), P(12000, 5000), P(6000, 5000)], 'Story2', 'S150');
    const id = m.slabs[0].id;
    const { model, report } = run(m);
    expect(model.slabs.some((s) => s.id === id)).toBe(true);
    expect(report.perStory.find((s) => s.story === 'Story2')!.wallBeams).toBe(1);
  });
  it('free ends are listed once per point', () => {
    const m = { ...twoStories(), walls: [wall(0, 0, 2000, 0), wall(2000, 0, 4000, 0)] };
    const { report } = run(m, { stories: ['Story1'], slabStories: [] });
    expect(report.freeEnds).toEqual([{ story: 'Story1', at: P(0, 0) }, { story: 'Story1', at: P(2000, 0) }, { story: 'Story1', at: P(4000, 0) }]);
  });
});
