import { describe, expect, it } from 'vitest';
import { cases, runCase } from './fixtures/parityCases';
describe('applyRebarMapping', () => {
    it.each(Object.keys(cases))('detailing matches FPG: %s', (name) => {
        const c = cases[name];
        const { results } = runCase(c);
        for (const [beam, out] of Object.entries(c.results_out)) {
            for (const [k, v] of Object.entries(out)) {
                const got = results[beam][k];
                const where = `${name} ${beam}.${k}`;
                if (typeof v === 'number')
                    expect(got, where).toBeCloseTo(v, 6);
                else if (Array.isArray(v))
                    expect(got, where).toEqual(v);
                else
                    expect(got, where).toBe(v);
            }
        }
    });
});
