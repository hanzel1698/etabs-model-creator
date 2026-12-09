// Bathroom section check: section cuts, sinks, ducts and upstands. All app-only; none of it is pushed to ETABS.
import { create } from 'zustand';
import { uid } from '../model/types';
/** The section shown in the Section view (and drawn bold on the plan). */
export const useBath = create((set) => ({
    active: null,
    setActive: (active) => set({ active }),
}));
/** A-A, B-B … Z-Z, then AA-AA. */
export function nextSectionLabel(m) {
    const used = new Set((m.sectionLines ?? []).map((s) => s.label));
    for (let i = 0;; i++) {
        const l = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26));
        if (!used.has(`${l}-${l}`))
            return `${l}-${l}`;
    }
}
export function addSection(m, story, a, b) {
    const s = { id: uid(), story, label: nextSectionLabel(m), a, b };
    return { m: { ...m, sectionLines: [...(m.sectionLines ?? []), s] }, id: s.id };
}
export const patchSection = (m, id, p) => ({ ...m, sectionLines: (m.sectionLines ?? []).map((s) => (s.id === id ? { ...s, ...p } : s)) });
export const setSectionsHidden = (m, ids, hidden) => ({ ...m, sectionLines: (m.sectionLines ?? []).map((s) => (ids.includes(s.id) ? { ...s, hidden: hidden || undefined } : s)) });
export const removeSection = (m, id) => ({ ...m, sectionLines: (m.sectionLines ?? []).filter((s) => s.id !== id) });
/** Sink in mm, down-positive; 0 clears it. */
export const setBeamSink = (m, ids, sink) => ({ ...m, beams: m.beams.map((b) => (ids.includes(b.id) ? { ...b, sink: sink || undefined } : b)) });
export const setSlabSink = (m, ids, sink) => ({ ...m, slabs: m.slabs.map((s) => (ids.includes(s.id) ? { ...s, sink: sink || undefined } : s)) });
export const setDuct = (m, ids, duct) => ({ ...m, slabs: m.slabs.map((s) => (ids.includes(s.id) ? { ...s, duct: duct || undefined } : s)) });
export function addUpstand(m, beamId, t0, t1, depth) {
    const [a, b] = [Math.max(0, Math.min(t0, t1)), Math.min(1, Math.max(t0, t1))];
    return { ...m, upstands: [...(m.upstands ?? []), { id: uid(), beamId, t0: a, t1: b, depth }] };
}
export const removeUpstands = (m, beamId) => ({ ...m, upstands: (m.upstands ?? []).filter((u) => u.beamId !== beamId) });
