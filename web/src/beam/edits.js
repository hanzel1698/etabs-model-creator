import { emptyBeamDesign } from '../model/types';
import { catalogue, designFor } from './design';
import { checkBeamLineByName } from './engine/checking';
import { beamCardRebarChoices, choicesForField } from './engine/rebar';
/** value null: back to the designed bar (the override key goes, and the beam's entry when empty) */
export function setOverride(b, beamId, field, value) {
    const cur = { ...b.overrides[beamId] };
    if (value === null)
        delete cur[field];
    else
        cur[field] = value;
    const overrides = { ...b.overrides };
    if (Object.keys(cur).length)
        overrides[beamId] = cur;
    else
        delete overrides[beamId];
    return { ...b, overrides };
}
/** The dropdown lists for a beam card; build once per render (not memoised). */
export const rebarChoices = (settings) => beamCardRebarChoices(catalogue({ ...emptyBeamDesign(), settings }));
/** A cell's list; a current value no longer offered (excluded since) stays in it so the select shows it. */
export function choicesFor(choices, field, current) {
    const list = choicesForField(choices, field);
    return current && !list.includes(current) ? [current, ...list] : list;
}
/** Warnings per beam id for every beam line holding one of `beamIds` (empty list = clean). */
export function recheck(model, beamIds) {
    const b = model.beamDesign ?? emptyBeamDesign();
    const choices = rebarChoices(b.settings);
    const out = {};
    for (const d of designFor(model, beamIds).values()) {
        const lines = new Set(beamIds.map((id) => d.chainOf[id]).filter(Boolean));
        const state = { chains: d.chains, results: d.results, frames: d.frames, excluded: d.excluded };
        for (const line of lines) {
            for (const f of d.chains[line])
                out[f.Name] ??= [];
            for (const [, warnings, id] of checkBeamLineByName(state, line))
                (out[id] ??= []).push(...warnings);
        }
        for (const id of Object.keys(out)) {
            for (const [field, value] of Object.entries(b.overrides[id] ?? {}))
                if (d.results[id] && !choicesForField(choices, field).includes(value))
                    out[id].push(`• [Catalogue] ${field} '${value}' is excluded from the bar catalogue for this face.`);
        }
    }
    return out;
}
