import { describe, expect, it } from 'vitest';
import type { Beam } from '../model/types';
import { framingDrawings, splitStepped } from './framingPlan';
import { cases } from './engine/fixtures/parityCases';
import { modelOf } from './engine/fixtures/parityModel';
import { designStory } from './design';
import { namingOf } from './schedule';
import { DEFAULT_BEAM_DESIGN_SETTINGS } from '../model/types';

const beam = (id: string, dz?: number, sink?: number): Beam => ({ id, story: 'L1', x1: 0, y1: 0, x2: 1000, y2: 0, section: 'B', dz, sink });

describe('framing plan', () => {
  it('splits off beams more than 300 mm below the commonest level; a sunk beam stays on the main plan', () => {
    const r = splitStepped([beam('a'), beam('b', -5), beam('c', -300), beam('d', -301), beam('e', -600, 150), beam('f', -1000)]);
    expect(r.main.map((b) => b.id)).toEqual(['a', 'b', 'c', 'e']);
    expect(r.stepped.map((b) => b.id)).toEqual(['d', 'f']);
  });

  it('the main level is the commonest one, not zero', () => {
    const r = splitStepped([beam('a', -1500), beam('b', -1500), beam('c', 0), beam('d', -1900)]);
    expect(r.stepped.map((b) => b.id)).toEqual(['d']);
  });

  const naming = namingOf(DEFAULT_BEAM_DESIGN_SETTINGS);
  const m = modelOf(cases.rule13_continuity);

  it('labels every beam with its notation (red with * when flagged), and puts model info in the legend', () => {
    const d = designStory(m, 'L1', naming);
    const ds = framingDrawings(m, ['L1'], naming, ['Model X', 'Generated today']);
    expect(ds.map((x) => x.title)).toEqual(['FRAMING PLAN']);
    const labels = ds[0].prims.flatMap((p) => (p.t === 'text' && p.beam && p.size > 2 ? [p] : []));
    const want = m.beams.map((b) => {
      const n = d.naming!.beamNames.get(b.id)!;
      return d.results[b.id].AnchorageReviewFlag ? `${n} *` : n;
    });
    expect(labels.map((p) => p.s).sort()).toEqual(want.sort());
    expect(labels.every((p) => (p.s.endsWith('*') ? p.color === '#DC2626' : p.color !== '#DC2626'))).toBe(true);
    expect(ds[0].legend.at(-1)!.rows[0].label).toEqual(['Model X', 'Generated today']);
  });

  it('a stepped beam gets its own sheet, drawn at the same extents', () => {
    const m2 = { ...m, beams: m.beams.map((b, i) => (i === 0 ? { ...b, dz: -900 } : b)) };
    const ds = framingDrawings(m2, ['L1'], naming, []);
    expect(ds.map((x) => x.title)).toEqual(['FRAMING PLAN', 'FRAMING PLAN - STEPPED DOWN BEAMS']);
    expect(ds[1].prims.filter((p) => p.t === 'text' && p.beam && p.size > 2)).toHaveLength(1);
    expect(ds[1].box).toEqual(ds[0].box);
  });

  it('skips stories not picked', () => expect(framingDrawings(m, [], naming, [])).toEqual([]));
});
