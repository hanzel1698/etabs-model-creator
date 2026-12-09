import { describe, expect, it } from 'vitest';
import { emptyModel } from '../model/types';
import { beamRows, designFor, designStory, geomHash, storyInput } from './design';
import { cases } from './engine/fixtures/parityCases';
import { modelOf } from './engine/fixtures/parityModel';
const REBAR = ['TopRebar_i', 'TopRebar_mid', 'TopRebar_j', 'BotRebar_i', 'BotRebar_mid', 'BotRebar_j',
    'Stirrup_i', 'Stirrup_mid', 'Stirrup_j'];
// cases EMC can represent: one level, no sloped beams, no hand edits
const flat = Object.keys(cases).filter((n) => {
    const c = cases[n];
    return !c.edits && c.frames.every((f) => f.Type === 'Column' || (f.Zi === f.Zj && f.Zj === c.frames[0].Zj));
});
describe('beam design adapter', () => {
    it('covers enough parity cases', () => expect(flat.length).toBeGreaterThanOrEqual(8));
    it.each(flat)('designStory reproduces FPG: %s', (name) => {
        const c = cases[name];
        const d = designStory(modelOf(c), 'L1');
        for (const [beam, out] of Object.entries(c.results_out)) {
            for (const k of REBAR)
                expect(d.results[`e${beam}`][k], `${name} ${beam}.${k}`).toBe(out[k]);
        }
    });
    it('storyInput converts units', () => {
        const mod = emptyModel();
        mod.stories = [{ name: '1F', height: 3200, isMaster: true, similarTo: '' }];
        mod.beams = [{ id: 'b', story: '1F', dz: -600, x1: 0, y1: 0, x2: 5000, y2: 0, section: 'B300x500' }];
        const { frames, results } = storyInput(mod, '1F');
        expect(frames[0]).toMatchObject({ Zi: 2.6, Zj: 2.6, Xj: 5, Story_i: 2.6 });
        expect(results.b).toMatchObject({ Width: 300, Depth: 500, Shape: 'Rectangular' });
    });
    it('beam without demand is in noData and the rest of the line is still designed', () => {
        const mod = modelOf(cases.rule13_continuity);
        delete mod.beamDesign.demand.e2;
        const d = designStory(mod, 'L1');
        expect([...d.noData]).toEqual(['e2']);
        expect(d.results.e2.DataWarnings).toEqual(['ETABS returned no design results for this beam; it was detailed for zero demand.']);
        expect(d.results.e1.TopRebar_i).toBeTruthy();
        expect(d.results.e3.BotRebar_mid).toBeTruthy();
    });
    it('designFor splits by story and ignores non-beams', () => {
        const mod = emptyModel();
        const b = (id, story, y) => ({ id, story, x1: 0, y1: y, x2: 5000, y2: y, section: 'B300x500' });
        mod.beams = [b('a', 'Story1', 0), b('b', 'Story1', 6000), b('c', 'Story2', 0)];
        mod.columns = [{ id: 'k', story: 'Story1', x: 0, y: 0, section: 'C400x400', angle: 0 }];
        const out = designFor(mod, ['a', 'b', 'c', 'k']);
        expect([...out.keys()]).toEqual(['Story1', 'Story2']);
        expect(Object.keys(out.get('Story1').chainOf).sort()).toEqual(['a', 'b']);
        expect(Object.keys(out.get('Story2').chainOf)).toEqual(['c']);
    });
    it('beamRows orders a collinear selection along the line and marks column joints', () => {
        const mod = emptyModel();
        const h = (id, x1, x2) => ({ id, story: 'Story1', x1, y1: 0, x2, y2: 0, section: 'B300x500' });
        const v = (id, y1, y2) => ({ id, story: 'Story1', x1: 0, y1, x2: 0, y2, section: 'B300x500' });
        // h2 drawn right-to-left; column only at x=4000
        mod.beams = [h('h3', 8000, 12000), h('h1', 0, 4000), h('h2', 8000, 4000), v('v2', 5000, 10000), v('v1', 0, 5000)];
        mod.columns = [{ id: 'k', story: 'Story1', x: 4000, y: 0, section: 'C400x400', angle: 0 }];
        const ids = ['h3', 'v2', 'h1', 'h2', 'v1'];
        const rows = beamRows(ids, () => 'Story1', designFor(mod, ids));
        expect(rows).toEqual([
            { ids: ['h1', 'h2', 'h3'], col: [true, false] },
            { ids: ['v1', 'v2'], col: [false] },
        ]);
    });
    it('override wins and provided area follows', () => {
        const mod = modelOf(cases.rule13_continuity);
        mod.beamDesign.overrides = { e2: { TopRebar_mid: '3#20', Stirrup_i: '#8@150 2L' } };
        const r = designStory(mod, 'L1').results.e2;
        expect(r.TopRebar_mid).toBe('3#20');
        expect(r.TopRebarArea_mid).toBe(942); // the catalogue's ast for 3#20
        expect(r.Stirrup_i).toBe('#8@150 2L');
        expect(r.ShearArea_i_prov).toBeCloseTo((2 * Math.PI * 16 * 1000) / 150, 0);
    });
    it('integer-like ids are refused', () => {
        const mod = emptyModel();
        mod.beams = [{ id: '12', story: 'Story1', x1: 0, y1: 0, x2: 5000, y2: 0, section: 'B300x500' }];
        expect(() => storyInput(mod, 'Story1')).toThrow(/integer-like/);
    });
    it('geomHash changes when a beam moves, not when demand changes', () => {
        const mod = modelOf(cases.rule13_continuity);
        const h = geomHash(mod);
        mod.beamDesign.demand = {};
        expect(geomHash(mod)).toBe(h);
        mod.beams[0] = { ...mod.beams[0], x1: mod.beams[0].x1 + 100 };
        expect(geomHash(mod)).not.toBe(h);
    });
});
