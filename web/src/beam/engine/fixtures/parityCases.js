// Shared by the detailing and checking parity tests.
import parity from './parity.json';
import { groupCollinearBeams } from '../chains';
import { applyRebarMapping } from '../detailing';
export const cases = parity.cases;
export const cat = parity.rebar_options;
/** FPG's results dict is built in frame order; JSON sort_keys lost that order. */
export function runCase(c) {
    const results = {};
    for (const f of c.frames)
        results[f.Name] = structuredClone(c.results_in[f.Name]);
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
    for (const [beam, fields] of Object.entries(c.edits ?? {}))
        Object.assign(results[beam], fields);
    return { results, chains, excluded };
}
