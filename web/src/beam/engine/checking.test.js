import { describe, expect, it } from 'vitest';
import { checkBeamLine } from './checking';
import { cases, runCase } from './fixtures/parityCases';
import oracle from './fixtures/check_oracle.json';
import { groupCollinearBeams } from './chains';
describe('checkBeamLine', () => {
    it.each(Object.keys(cases))('checks match FPG: %s', (name) => {
        const c = cases[name];
        const { results, chains, excluded } = runCase(c);
        const s = { chains, results, frames: c.frames, excluded };
        for (const line of c.chain_order)
            expect(checkBeamLine(s, line), `${name} / ${line}`).toEqual(c.checks[line]);
    });
});
describe('checkBeamLine warning texts', () => {
    // FPG tools/export_check_oracle.py: rule13_continuity mapped, column 11 removed (a secondary
    // joint), and hand edits that trip Rules 2, 3 (both joint kinds), 4 Override, 5, 8, 10, 11,
    // 15 and the [Data] lines, which the parity cases never reach.
    it('matches FPG byte for byte', () => {
        const d = oracle;
        const s = { chains: groupCollinearBeams(d.frames), results: d.results, frames: d.frames, excluded: new Set() };
        for (const line of Object.keys(d.checks))
            expect(checkBeamLine(s, line), line).toEqual(d.checks[line]);
    });
});
