import { describe, expect, it } from 'vitest';
import oracle from './fixtures/notation_oracle.json';
import { cases, cat, runCase } from './fixtures/parityCases';
import { autoMergePass, resyncNotations, type Naming } from './notations';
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
  assign?: unknown;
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
