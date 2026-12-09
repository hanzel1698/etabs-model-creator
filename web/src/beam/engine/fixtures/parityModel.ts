// A parity case as an EMC model (one story 'L1', ids prefixed 'e' so none is integer-like).
import { emptyBeamDesign, emptyModel, type Demand, type FrameSection, type Model } from '../../../model/types';
import type { ParityCase } from './parityCases';

const DEMAND_KEYS = ['TopArea_i', 'TopArea_mid', 'TopArea_j', 'BotArea_i', 'BotArea_mid', 'BotArea_j',
  'ShearArea_i', 'ShearArea_mid', 'ShearArea_j'] as const;

/** A one-story EMC model equivalent to a parity case whose beams all sit at the story level. */
export function modelOf(c: ParityCase): Model {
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
