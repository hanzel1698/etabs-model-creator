import { describe, expect, it } from 'vitest';
import oracle from './engine/fixtures/notation_oracle.json';
import { cases } from './engine/fixtures/parityCases';
import { modelOf } from './engine/fixtures/parityModel';
import { beamSimilarityGroups, compareNotations, type DesignKey, type UniqueDesigns } from './engine/notations';
import { framingStories, namingOf, scheduleRows } from './schedule';
import { DEFAULT_BEAM_DESIGN_SETTINGS } from '../model/types';

type Run = { unique_designs: [DesignKey, string, boolean][]; beam_names: [string, string][]; group_map: [string, number][] };
const runs = oracle as unknown as Record<string, Run>;

describe('beam schedule', () => {
  it.each(Object.keys(runs))('similarity groups match FPG: %s', (run) => {
    const u: UniqueDesigns = new Map(runs[run].unique_designs.map(([key, name], i) => [String(i), { key, name }]));
    expect([...beamSimilarityGroups(u)].sort()).toEqual(runs[run].group_map);
  });

  it('the oracle has groups to compare', () => expect(runs['20d_on__custom'].group_map.length).toBeGreaterThan(0));

  it('sorts auto notations by number, custom ones last by prefix', () => {
    const names = ['B10', 'LB3', 'B2', 'MLB1', 'LB1', 'B1'];
    expect(names.sort((a, b) => compareNotations(a, b, new Set(['LB3', 'MLB1', 'LB1'])))).toEqual(['B1', 'B2', 'B10', 'LB1', 'LB3', 'MLB1']);
  });

  // floors modelOf can represent (one level, no edits), as design.test.ts picks them; beam ids gain an 'e'
  const flat = Object.keys(cases).filter((n) => {
    const c = cases[n];
    return runs[n] && !c.edits && c.frames.every((f) => f.Type === 'Column' || (f.Zi === f.Zj && f.Zj === c.frames[0].Zj));
  });
  it('covers a floor where beams share a notation', () => expect(flat.some((n) => runs[n].unique_designs.length < runs[n].beam_names.length)).toBe(true));

  it.each(flat)('rows match FPG names, designs and counts: %s', (name) => {
    const rows = scheduleRows(modelOf(cases[name]), ['L1']);
    const run = runs[name];
    const count = (n: string) => run.beam_names.filter(([, x]) => x === n).length;
    expect(rows.map((r) => [r.notation, [r.width, r.depth, ...r.top, ...r.bottom, ...r.stirrups, r.legs], r.count])).toEqual(
      [...run.unique_designs].sort((a, b) => compareNotations(a[1], b[1], new Set())).map(([k, n]) => [n, k, count(n)]),
    );
    expect(rows.every((r) => r.story === 'L1')).toBe(true);
    // a notation is flagged for review when any of its beams is (the merge can add flags, never clear them)
    for (const r of rows)
      for (const [b, n] of run.beam_names)
        if (n === r.notation) for (const note of cases[name].results_out[b]?.AnchorageReviewNotes ?? []) expect(r.review).toContain(note);
    expect(scheduleRows(modelOf(cases[name]), [])).toEqual([]);
  });

  it('dialog settings: FPG defaults, and the saved story pick keeps model order and drops missing stories', () => {
    expect(namingOf(DEFAULT_BEAM_DESIGN_SETTINGS)).toEqual({ prefix: 'B', mergeThrBot: 200, mergeThrStirrup: 10 });
    const m = modelOf(cases[flat[0]]);
    const all = m.stories.map((s) => s.name);
    expect(framingStories(m)).toEqual(all);
    const bd = { ...m.beamDesign!, settings: { ...m.beamDesign!.settings, framingStories: ['gone', ...all.slice().reverse()] } };
    expect(framingStories({ ...m, beamDesign: bd })).toEqual(all);
  });
});
