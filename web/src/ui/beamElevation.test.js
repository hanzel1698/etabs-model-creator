import { describe, expect, it } from 'vitest';
import { rowElevation } from './BeamDesignPanel';
describe('rowElevation', () => {
    it('hangs beams from the story level', () => {
        const e = rowElevation([{ id: 'a', depth: 600 }, { id: 'b', depth: 400 }]);
        expect(e.g.get('b')).toEqual({ top: 0, depth: 400, sunk: false });
        expect([e.hi, e.lo]).toEqual([0, -600]);
    });
    it('drops a sunk beam by its sink, on top of dz', () => {
        const e = rowElevation([{ id: 'a', depth: 600 }, { id: 'b', dz: -50, sink: 300, depth: 400 }]);
        expect(e.g.get('b')).toEqual({ top: -350, depth: 400, sunk: true });
        expect(e.lo).toBe(-750);
    });
    it('raises an upstand without calling it cast lower', () => {
        const e = rowElevation([{ id: 'a', sink: -100, depth: 450 }]);
        expect(e.g.get('a')).toEqual({ top: 100, depth: 450, sunk: false });
        expect(e.hi).toBe(100);
    });
});
