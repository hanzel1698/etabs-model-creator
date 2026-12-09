import { describe, expect, it } from 'vitest';
import { emptyBeamDesign } from '../model/types';
import { choicesFor, rebarChoices, recheck, setOverride } from './edits';
import { cases } from './engine/fixtures/parityCases';
import { modelOf } from './engine/fixtures/parityModel';
const flat = Object.keys(cases).filter((n) => {
    const c = cases[n];
    return !c.edits && c.frames.every((f) => f.Type === 'Column' || (f.Zi === f.Zj && f.Zj === c.frames[0].Zj));
});
describe('overrides', () => {
    it('reset removes the override key, and the beam when it was the last', () => {
        let b = setOverride(emptyBeamDesign(), 'x', 'TopRebar_mid', '3#20');
        b = setOverride(b, 'x', 'Stirrup_i', '#8@100 2L');
        expect(b.overrides).toEqual({ x: { TopRebar_mid: '3#20', Stirrup_i: '#8@100 2L' } });
        b = setOverride(b, 'x', 'TopRebar_mid', null);
        expect(b.overrides).toEqual({ x: { Stirrup_i: '#8@100 2L' } });
        expect(setOverride(b, 'x', 'Stirrup_i', null).overrides).toEqual({});
    });
});
describe('recheck', () => {
    it.each(flat)('matches FPG check_beam_line: %s', (name) => {
        const c = cases[name];
        const mod = modelOf(c);
        const out = recheck(mod, mod.beams.map((b) => b.id));
        const want = Object.fromEntries(mod.beams.map((b) => [b.id, []]));
        for (const rows of Object.values(c.checks))
            for (const [label, w] of rows)
                want[`e${label}`] = w;
        expect(out).toEqual(want);
    });
    it('clean line returns no warnings', () => {
        expect(recheck(modelOf(cases.rule13_continuity), ['e2'])).toEqual({ e1: [], e2: [], e3: [], e4: [] });
    });
    it('flags a broken Rule 9', () => {
        const mod = modelOf(cases.rule13_continuity);
        mod.beamDesign = setOverride(mod.beamDesign, 'e2', 'TopRebar_mid', '2#25');
        expect(recheck(mod, ['e2']).e2.some((w) => w.startsWith('• [Rule 9]'))).toBe(true);
    });
    it('an override of a bar excluded later is kept, offered and flagged', () => {
        const mod = modelOf(cases.rule13_continuity);
        mod.beamDesign = setOverride(mod.beamDesign, 'e2', 'BotRebar_mid', '2#25');
        mod.beamDesign.settings.excludedCombs = { '2#25': { bottom: true } };
        expect(mod.beamDesign.overrides.e2.BotRebar_mid).toBe('2#25');
        const choices = rebarChoices(mod.beamDesign.settings);
        expect(choicesFor(choices, 'BotRebar_mid')).not.toContain('2#25');
        expect(choicesFor(choices, 'BotRebar_mid', '2#25')[0]).toBe('2#25');
        expect(recheck(mod, ['e2']).e2).toContain("• [Catalogue] BotRebar_mid '2#25' is excluded from the bar catalogue for this face.");
    });
    it('two beams of one name in a line each get only their own warnings', () => {
        const mod = modelOf(cases.rule13_continuity);
        mod.beams.forEach((b) => (b.name = 'B1'));
        mod.beamDesign = setOverride(mod.beamDesign, 'e3', 'TopRebar_mid', '2#25');
        let out = {};
        expect(() => (out = recheck(mod, ['e2']))).not.toThrow();
        expect(out.e3.some((w) => w.startsWith('• [Rule 9]'))).toBe(true);
        expect(out.e2).toEqual([]);
        expect(out.e1).toEqual([]);
    });
});
