import { describe, expect, it } from 'vitest';
import { checkBeamLine } from './checking';
import { cases, runCase } from './fixtures/parityCases';
import oracle from './fixtures/check_oracle.json';
import { groupCollinearBeams, type Frame } from './chains';
import type { Results } from './detailing';

describe('checkBeamLine', () => {
  it.each(Object.keys(cases))('checks match FPG: %s', (name) => {
    const c = cases[name];
    const { results, chains, excluded } = runCase(c);
    const s = { chains, results, frames: c.frames, excluded };
    for (const line of c.chain_order) expect(checkBeamLine(s, line), `${name} / ${line}`).toEqual(c.checks[line]);
  });
});

describe('checkBeamLine warning texts', () => {
  // FPG check_beam_line run on rule13_continuity's mapped results with column 11 removed
  // (a secondary joint) and hand edits that trip Rules 3 (both joint kinds), 4 Override,
  // 5, 8, 10, 11, 15 and the [Data] lines, which the parity cases never reach.
  it('matches FPG byte for byte', () => {
    const d = oracle as unknown as { frames: Frame[]; results: Results; checks: Record<string, [string, string[]][]> };
    const s = { chains: groupCollinearBeams(d.frames), results: d.results, frames: d.frames, excluded: new Set<string>() };
    for (const line of Object.keys(d.checks)) expect(checkBeamLine(s, line), line).toEqual(d.checks[line]);
  });
});
