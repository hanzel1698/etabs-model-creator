import { describe, expect, it, vi } from 'vitest';
import { useApp } from '../model/store';
import { emptyModel } from '../model/types';
import { geomHash, isBeamDesignStale } from './design';
const model = () => ({
    ...emptyModel(),
    beams: [{ id: 'b1', story: 'Story1', x1: 0, y1: 0, x2: 5000, y2: 0, section: 'B300x500' }],
});
describe('beam design mode', () => {
    it('enter/exit toggles the mode and clears the selection', () => {
        useApp.getState().setModel(model());
        useApp.setState({ selection: ['b1'], checking: true });
        useApp.getState().enterBeamDesign();
        expect(useApp.getState()).toMatchObject({ beamDesignOpen: true, selection: [], checking: false, activeStair: null });
        useApp.setState({ selection: ['b1'] });
        useApp.getState().exitBeamDesign();
        expect(useApp.getState()).toMatchObject({ beamDesignOpen: false, selection: [] });
    });
    it('checking mode cannot be switched on while beam design is open', () => {
        useApp.getState().setModel(model());
        useApp.getState().enterBeamDesign();
        useApp.getState().toggleChecking();
        expect(useApp.getState().checking).toBe(false);
        useApp.getState().exitBeamDesign();
        useApp.getState().toggleChecking();
        expect(useApp.getState().checking).toBe(true);
        useApp.setState({ checking: false });
    });
    it('undo and redo stop at the building edits made before entering the mode', () => {
        vi.stubGlobal('window', globalThis); // the refusal shows a toast
        const s = () => useApp.getState();
        s().setModel(model());
        s().commit((m) => ({ ...m, beams: [] })); // building edit, before the mode
        s().enterBeamDesign();
        s().setBeamDesign((b) => ({ ...b, overrides: { b1: { TopRebar_mid: '3#20' } } }));
        s().undo(); // takes back the beam design edit
        expect(s().model.beamDesign?.overrides ?? {}).toEqual({});
        s().undo(); // would bring the beam back: refused
        expect(s().model.beams).toEqual([]);
        expect(s().toast).toMatch(/read-only in beam design/);
        s().redo();
        expect(s().model.beamDesign?.overrides).toEqual({ b1: { TopRebar_mid: '3#20' } });
        s().exitBeamDesign();
        s().undo();
        s().undo(); // outside the mode the building edit undoes as before
        expect(s().model.beams).toHaveLength(1);
        s().enterBeamDesign();
        s().redo(); // would remove the beam again: refused
        expect(s().model.beams).toHaveLength(1);
        s().exitBeamDesign();
    });
    it('refuses geometry edits but takes beam design edits', () => {
        vi.stubGlobal('window', globalThis); // the refusal shows a toast
        useApp.getState().setModel(model());
        useApp.getState().enterBeamDesign();
        const before = useApp.getState().model;
        useApp.getState().commit((m) => ({ ...m, beams: [] }));
        expect(useApp.getState().model).toBe(before);
        expect(useApp.getState().toast).toMatch(/read-only in beam design/);
        useApp.getState().setBeamDesign((b) => ({ ...b, overrides: { b1: { TopRebar_mid: '3#20' } } }));
        expect(useApp.getState().model.beamDesign?.overrides).toEqual({ b1: { TopRebar_mid: '3#20' } });
        expect(useApp.getState().model.beams).toBe(before.beams);
        useApp.getState().exitBeamDesign();
    });
    it('overrides survive save → load', () => {
        useApp.getState().setModel(model());
        useApp.getState().setBeamDesign((b) => ({ ...b, overrides: { b1: { Stirrup_i: '#8@100 2L' } } }));
        // persist.ts writes JSON.stringify(model) and loads it with setModel({ ...emptyModel(), ...json })
        const saved = JSON.parse(JSON.stringify(useApp.getState().model));
        useApp.getState().setModel({ ...emptyModel(), ...saved });
        expect(useApp.getState().model.beamDesign).toMatchObject({ overrides: { b1: { Stirrup_i: '#8@100 2L' } } });
    });
    it('is stale after a beam moves', () => {
        useApp.getState().setModel(model());
        useApp.getState().setBeamDesign((b) => ({ ...b, geomHash: geomHash(useApp.getState().model) }));
        expect(isBeamDesignStale(useApp.getState().model)).toBe(false);
        useApp.getState().commit((m) => ({ ...m, beams: m.beams.map((b) => ({ ...b, x2: 6000 })) }));
        expect(isBeamDesignStale(useApp.getState().model)).toBe(true);
    });
    it('a model without beam design data is not stale', () => {
        useApp.getState().setModel(model());
        expect(isBeamDesignStale(useApp.getState().model)).toBe(false);
    });
});
