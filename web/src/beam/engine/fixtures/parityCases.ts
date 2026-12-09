// Shared by the detailing and checking parity tests.
import parity from './parity.json';
import { groupCollinearBeams, type Frame } from '../chains';
import { applyRebarMapping, type Results } from '../detailing';
import type { RebarOption } from '../rebar';

export type ParityCase = {
  settings: { enforce_20d_rule: boolean; min_diff_longitudinal: number; min_diff_stirrups: number; excluded: string[] };
  frames: Frame[];
  results_in: Results;
  results_out: Results;
  checks: Record<string, [string, string[]][]>;
  chain_order: string[];
  edits?: Results;
};

export const cases = parity.cases as unknown as Record<string, ParityCase>;
export const cat = parity.rebar_options as unknown as RebarOption[];

/** FPG's results dict is built in frame order; JSON sort_keys lost that order. */
export function runCase(c: ParityCase) {
  const results: Results = {};
  for (const f of c.frames) results[f.Name] = structuredClone(c.results_in[f.Name]);
  const chains = groupCollinearBeams(structuredClone(c.frames));
  const excluded = new Set(c.settings.excluded);
  applyRebarMapping(results, {
    excluded,
    chains,
    minDiffLongitudinal: c.settings.min_diff_longitudinal,
    minDiffStirrups: c.settings.min_diff_stirrups,
    enforce20d: c.settings.enforce_20d_rule,
    cat,
  });
  // FPG's exporter applies the hand edits after mapping, before results_out and the checks are taken
  for (const [beam, fields] of Object.entries(c.edits ?? {})) Object.assign(results[beam], fields);
  return { results, chains, excluded };
}
