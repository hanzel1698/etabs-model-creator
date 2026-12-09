import { describe, expect, it } from 'vitest';
import { emptyBeamDesign } from '../model/types';
import { assignCustomBeam, defineCustom, deleteCustom, renameCustom } from './custom';
import { designStory } from './design';
import { cases } from './engine/fixtures/parityCases';
import { modelOf } from './engine/fixtures/parityModel';
import { blankCustomDef } from './engine/notations';
import { scheduleRows } from './schedule';
const C1 = { ...blankCustomDef(), TopRebar_i: '3#25', TopRebar_j: '3#20', Stirrup_i: '#10@100 2L' };
describe('custom notations on the model', () => {
    const base = modelOf(cases['20d_on']);
    const byId = (m) => new Map(m.beams.map((b) => [b.id, b]));
    const beams = base.beams.filter((b) => b.story === 'L1');
    const sec = (id) => byId(base).get(id).section;
    const [a, b2] = beams.filter((x) => x.section === beams[0].section);
    const other = beams.find((x) => x.section !== a.section);
    const withDesign = (m, d = m.beamDesign) => ({ ...m, beamDesign: d });
    it('define, assign with the section gate, then rename and delete', () => {
        let m = withDesign(base, defineCustom(base.beamDesign ?? emptyBeamDesign(), ' C1 ', C1));
        expect(m.beamDesign.customDefs.C1.width).toBeNull();
        const r1 = assignCustomBeam(m, a.id, 'C1');
        expect(r1.ok).toBe(true);
        m = withDesign(m, r1.design);
        expect(m.beamDesign.customDefs.C1.width).not.toBeNull(); // first assignee stamps the section
        expect(base.beamDesign?.customDefs).toBeUndefined(); // pure
        m = withDesign(m, assignCustomBeam(m, b2.id, 'C1').design);
        const refused = assignCustomBeam(m, other.id, 'C1');
        expect([refused.ok, refused.message]).toEqual([false, expect.stringContaining('Section mismatch')]);
        expect(refused.design).toBe(m.beamDesign);
        expect(sec(other.id)).not.toBe(sec(a.id));
        expect(assignCustomBeam(m, a.id, 'NOPE').ok).toBe(false);
        const renamed = renameCustom(m.beamDesign, 'C1', 'LB1');
        expect(renamed.ok).toBe(true);
        expect(renamed.design.customAssign).toEqual({ [a.id]: 'LB1', [b2.id]: 'LB1' });
        expect(renameCustom(renamed.design, 'LB1', ' ').ok).toBe(false);
        const released = assignCustomBeam(withDesign(m, renamed.design), b2.id, null).design;
        expect(released.customAssign).toEqual({ [a.id]: 'LB1' });
        const gone = deleteCustom(released, 'LB1');
        expect([gone.customDefs, gone.customAssign]).toEqual([{}, {}]);
    });
    it('assigned beams carry the definition, named or not, and get one schedule row', () => {
        let m = withDesign(base, defineCustom(base.beamDesign ?? emptyBeamDesign(), 'C1', C1));
        m = withDesign(m, assignCustomBeam(m, a.id, 'C1').design);
        m = withDesign(m, assignCustomBeam(m, b2.id, 'C1').design);
        for (const d of [designStory(m, 'L1'), designStory(m, 'L1', {})])
            for (const id of [a.id, b2.id]) {
                expect(d.results[id].TopRebar_i).toBe('3#25');
                expect(d.results[id].Stirrup_i).toBe('#10@100 2L');
            }
        expect(designStory(m, 'L1', {}).naming.beamNames.get(a.id)).toBe('C1');
        const rows = scheduleRows(m, ['L1']);
        expect(rows.filter((r) => r.notation === 'C1').map((r) => r.count)).toEqual([2]);
        expect(rows.at(-1).notation).toBe('C1'); // custom rows sort last
    });
    it('an old project without custom fields still designs', () => {
        expect(base.beamDesign?.customDefs).toBeUndefined();
        expect(() => scheduleRows(base, ['L1'])).not.toThrow();
    });
});
describe('custom notations in the store', () => {
    it('survive undo, redo, save and reload', async () => {
        const { useApp } = await import('../model/store');
        const { emptyModel } = await import('../model/types');
        const s = () => useApp.getState();
        const m0 = modelOf(cases['20d_on']);
        const [a] = m0.beams.filter((x) => x.story === 'L1');
        s().setModel(m0);
        s().enterBeamDesign();
        s().setBeamDesign((b) => defineCustom(b, 'C1', C1));
        const r = assignCustomBeam(s().model, a.id, 'C1');
        s().setBeamDesign(() => r.design);
        const bars = () => designStory(s().model, 'L1', {}).results[a.id].TopRebar_i;
        expect(bars()).toBe('3#25');
        s().undo();
        expect(s().model.beamDesign.customAssign ?? {}).toEqual({});
        expect(bars()).toBe('3#20'); // the designed bar again
        s().redo();
        expect(s().model.beamDesign.customAssign).toEqual({ [a.id]: 'C1' });
        // save writes JSON.stringify(model); open does setModel({ ...emptyModel(), ...j.model }) (model/persist.ts)
        const saved = JSON.parse(JSON.stringify({ model: s().model }));
        const before = scheduleRows(s().model, ['L1']);
        s().exitBeamDesign();
        s().setModel(emptyModel());
        s().setModel({ ...emptyModel(), ...saved.model });
        expect(s().model.beamDesign.customDefs.C1).toEqual({ ...C1, width: expect.any(Number), depth: expect.any(Number) });
        expect(bars()).toBe('3#25');
        expect(scheduleRows(s().model, ['L1'])).toEqual(before);
    });
});
