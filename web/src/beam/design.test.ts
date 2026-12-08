import { describe, expect, it } from 'vitest';
import { emptyBeamDesign, emptyModel, type Demand, type FrameSection, type Model } from '../model/types';
import { designFor, designStory, geomHash, storyInput } from './design';
import { cases, type ParityCase } from './engine/fixtures/parityCases';

const DEMAND_KEYS = ['TopArea_i', 'TopArea_mid', 'TopArea_j', 'BotArea_i', 'BotArea_mid', 'BotArea_j',
  'ShearArea_i', 'ShearArea_mid', 'ShearArea_j'] as const;
const REBAR = ['TopRebar_i', 'TopRebar_mid', 'TopRebar_j', 'BotRebar_i', 'BotRebar_mid', 'BotRebar_j',
  'Stirrup_i', 'Stirrup_mid', 'Stirrup_j'];

/** A one-story EMC model equivalent to a parity case whose beams all sit at the story level. */
function modelOf(c: ParityCase): Model {
  const mod = emptyModel();
  const level = c.frames.find((f) => f.Type === 'Beam')!.Zj * 1000;
  mod.stories = [{ name: 'L1', height: level, isMaster: true, similarTo: '' }];
  mod.frameSections = [];
  const section = (name: string): string => {
    const r = c.results_in[name];
    const sec: FrameSection = r.Shape === 'Circular'
      ? { name: `D${r.Width}`, shape: 'Circle', t2: r.Width, t3: r.Width, material: 'M', fromEtabs: true }
      : { name: `R${r.Width}x${r.Depth}`, shape: 'Rectangle', t2: r.Width, t3: r.Depth, material: 'M', fromEtabs: true };
    if (!mod.frameSections.some((s) => s.name === sec.name)) mod.frameSections.push(sec);
    return sec.name;
  };
  const mm = (x: number) => Math.round(x * 1e6) / 1e3;
  mod.beamDesign = emptyBeamDesign();
  mod.beamDesign.settings.enforce20d = c.settings.enforce_20d_rule;
  mod.beamDesign.settings.minDiffLongitudinal = c.settings.min_diff_longitudinal;
  mod.beamDesign.settings.minDiffStirrups = c.settings.min_diff_stirrups;
  mod.beamDesign.lowered = c.settings.excluded.map((n) => `e${n}`);
  for (const f of c.frames) {
    if (f.Type === 'Beam') {
      mod.beams.push({ id: `e${f.Name}`, name: f.Label, story: 'L1', x1: mm(f.Xi), y1: mm(f.Yi), x2: mm(f.Xj), y2: mm(f.Yj), section: section(f.Name) });
      const r = c.results_in[f.Name];
      mod.beamDesign.demand[`e${f.Name}`] = Object.fromEntries(DEMAND_KEYS.map((k) => [k, r[k]])) as unknown as Demand;
    } else {
      mod.columns.push({ id: `e${f.Name}`, name: f.Label, story: 'L1', x: mm(f.Xi), y: mm(f.Yi), section: section(f.Name), angle: f.Angle ?? 0 });
    }
  }
  return mod;
}

// cases EMC can represent: one level, no sloped beams, no hand edits
const flat = Object.keys(cases).filter((n) => {
  const c = cases[n];
  return !c.edits && c.frames.every((f) => f.Type === 'Column' || (f.Zi === f.Zj && f.Zj === c.frames[0].Zj));
});

describe('beam design adapter', () => {
  it('covers enough parity cases', () => expect(flat.length).toBeGreaterThanOrEqual(8));

  it.each(flat)('designStory reproduces FPG: %s', (name) => {
    const c = cases[name];
    const d = designStory(modelOf(c), 'L1');
    for (const [beam, out] of Object.entries(c.results_out)) {
      for (const k of REBAR) expect(d.results[`e${beam}`][k], `${name} ${beam}.${k}`).toBe(out[k]);
    }
  });

  it('storyInput converts units', () => {
    const mod = emptyModel();
    mod.stories = [{ name: '1F', height: 3200, isMaster: true, similarTo: '' }];
    mod.beams = [{ id: 'b', story: '1F', dz: -600, x1: 0, y1: 0, x2: 5000, y2: 0, section: 'B300x500' }];
    const { frames, results } = storyInput(mod, '1F');
    expect(frames[0]).toMatchObject({ Zi: 2.6, Zj: 2.6, Xj: 5, Story_i: 2.6 });
    expect(results.b).toMatchObject({ Width: 300, Depth: 500, Shape: 'Rectangular' });
  });

  it('beam without demand is in noData and the rest of the line is still designed', () => {
    const mod = modelOf(cases.rule13_continuity);
    delete mod.beamDesign!.demand.e2;
    const d = designStory(mod, 'L1');
    expect([...d.noData]).toEqual(['e2']);
    expect(d.results.e2.DataWarnings).toEqual(['ETABS returned no design results for this beam; it was detailed for zero demand.']);
    expect(d.results.e1.TopRebar_i).toBeTruthy();
    expect(d.results.e3.BotRebar_mid).toBeTruthy();
  });

  it('designFor splits by story and ignores non-beams', () => {
    const mod = emptyModel();
    const b = (id: string, story: string, y: number) => ({ id, story, x1: 0, y1: y, x2: 5000, y2: y, section: 'B300x500' });
    mod.beams = [b('a', 'Story1', 0), b('b', 'Story1', 6000), b('c', 'Story2', 0)];
    mod.columns = [{ id: 'k', story: 'Story1', x: 0, y: 0, section: 'C400x400', angle: 0 }];
    const out = designFor(mod, ['a', 'b', 'c', 'k']);
    expect([...out.keys()]).toEqual(['Story1', 'Story2']);
    expect(Object.keys(out.get('Story1')!.chainOf).sort()).toEqual(['a', 'b']);
    expect(Object.keys(out.get('Story2')!.chainOf)).toEqual(['c']);
  });

  it('override wins and provided area follows', () => {
    const mod = modelOf(cases.rule13_continuity);
    mod.beamDesign!.overrides = { e2: { TopRebar_mid: '3#20', Stirrup_i: '#8@150 2L' } };
    const r = designStory(mod, 'L1').results.e2;
    expect(r.TopRebar_mid).toBe('3#20');
    expect(r.TopRebarArea_mid).toBe(942); // the catalogue's ast for 3#20
    expect(r.Stirrup_i).toBe('#8@150 2L');
    expect(r.ShearArea_i_prov).toBeCloseTo((2 * Math.PI * 16 * 1000) / 150, 0);
  });

  it('integer-like ids are refused', () => {
    const mod = emptyModel();
    mod.beams = [{ id: '12', story: 'Story1', x1: 0, y1: 0, x2: 5000, y2: 0, section: 'B300x500' }];
    expect(() => storyInput(mod, 'Story1')).toThrow(/integer-like/);
  });

  it('geomHash changes when a beam moves, not when demand changes', () => {
    const mod = modelOf(cases.rule13_continuity);
    const h = geomHash(mod);
    mod.beamDesign!.demand = {};
    expect(geomHash(mod)).toBe(h);
    mod.beams[0] = { ...mod.beams[0], x1: mod.beams[0].x1 + 100 };
    expect(geomHash(mod)).not.toBe(h);
  });
});
