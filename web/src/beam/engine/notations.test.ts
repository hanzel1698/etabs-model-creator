import { describe, expect, it } from 'vitest';
import oracle from './fixtures/notation_oracle.json';
import { cases, cat, runCase } from './fixtures/parityCases';
import { assignCustom, autoMergePass, customDefFromResults, customOverrides, resyncNotations, type CustomDef, type Naming } from './notations';
import type { Results } from './detailing';

type Snap = {
  beam_names: [string, string][];
  unique_designs: [unknown[], string, boolean?][];
  rebar_out: Results;
};
type Run = Snap & {
  merge: { merge_thr_bot: number; merge_thr_stirrup: number; user_prefix: string };
  edits?: Results;
  before_resync?: Snap;
  assign?: [string, string | null, boolean, string][];
  definitions_in?: Record<string, CustomDef>;
  definitions_out?: Record<string, CustomDef>;
  custom_beam_notations?: [string, string][];
  after_assign_resync?: Snap;
};
const runs = oracle as unknown as Record<string, Run>;

function expectSnap(n: Naming, results: Results, s: Snap, where: string) {
  expect([...n.beamNames], `${where} beam_names`).toEqual(s.beam_names);
  expect([...n.uniqueDesigns.values()].map((d) => [d.key, d.name]), `${where} unique_designs`).toEqual(s.unique_designs.map(([k, v]) => [k, v]));
  for (const [beam, out] of Object.entries(s.rebar_out))
    for (const [k, v] of Object.entries(out)) expect(results[beam][k], `${where} ${beam}.${k}`).toBe(v);
}

function name(run: string) {
  const base = run.split('__')[0];
  const c = cases[base];
  const r = runs[run];
  const { results, chains, excluded } = runCase({ ...c, edits: undefined });
  const n = autoMergePass(results, chains, excluded, {
    minDiffLongitudinal: c.settings.min_diff_longitudinal,
    mergeThrBot: r.merge.merge_thr_bot,
    mergeThrStirrup: r.merge.merge_thr_stirrup,
    prefix: r.merge.user_prefix,
    cat,
  });
  return { n, results, chains };
}

describe('autoMergePass', () => {
  const plain = Object.keys(runs).filter((k) => !runs[k].assign && !runs[k].edits);
  it.each(plain)('names match FPG: %s', (run) => {
    const { n, results } = name(run);
    expectSnap(n, results, runs[run], run);
  });

  it('merges more with looser thresholds and keeps the prefix rule', () => {
    expect(runs['20d_on__loose'].unique_designs.length).toBeLessThan(runs['20d_on'].unique_designs.length);
    expect(name('20d_on__prefix').n.beamNames.values().next().value).toMatch(/^FB-1B\d+$/);
  });
});

describe('resyncNotations', () => {
  it('hand edits regroup like FPG: split, in-place update, gapless renumber', () => {
    const run = runs['20d_on__edits'];
    const { n, results, chains } = name('20d_on__edits');
    expectSnap(n, results, run.before_resync!, 'before');
    for (const [b, f] of Object.entries(run.edits!)) Object.assign(results[b], f);
    resyncNotations(n, results, chains);
    expectSnap(n, results, run, 'after');
  });
});

describe('custom notations', () => {
  it('define, assign, refuse, release, then name like FPG', () => {
    const run = runs['20d_on__custom'];
    const { n, results, chains } = name('20d_on__custom');
    const seeds = { C1: run.assign![0][0], C2: run.assign![3][0] }; // each definition is seeded from its first assignee
    const defs: Record<string, CustomDef> = {};
    for (const [c, beam] of Object.entries(seeds)) defs[c] = customDefFromResults(results[beam]);
    expect(defs).toEqual(run.definitions_in);
    const assign: Record<string, string> = {};
    for (const [beam, c, ok, msg] of run.assign!)
      expect(assignCustom(defs, assign, results, n, beam, c, '', cat), `${beam} ${c}`).toEqual([ok, msg]);
    expect(defs).toEqual(run.definitions_out);
    expect(Object.entries(assign).sort()).toEqual(run.custom_beam_notations);

    const custom = { customAssign: assign, customOverride: customOverrides(defs, assign, cat) };
    resyncNotations(n, results, chains, custom);
    expectSnap(n, results, run.after_assign_resync!, 'after assign');

    // FPG's pass re-maps from demand first, as designStory does; customOverride then restores the definitions' bars
    const c = cases['20d_on'];
    const fresh = runCase({ ...c, edits: undefined });
    const again = autoMergePass(fresh.results, fresh.chains, fresh.excluded, {
      minDiffLongitudinal: c.settings.min_diff_longitudinal, mergeThrBot: 200, mergeThrStirrup: 10, prefix: 'B', cat, ...custom,
    });
    expectSnap(again, fresh.results, run, 'pass');
    expect([...again.uniqueDesigns.values()].map((d) => !!d.custom)).toEqual(run.unique_designs.map((u) => !!u[2]));
  });
});
