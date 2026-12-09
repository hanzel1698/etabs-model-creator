import { emptyBeamDesign } from '../model/types';
import { sizeOf } from './design';
import { assignCustom, blankCustomDef } from './engine/notations';
const defsOf = (b) => ({ ...(b.customDefs ?? {}) });
const assignOf = (b) => ({ ...(b.customAssign ?? {}) });
/** Adds or replaces a definition (a new one starts blank, its section set by the first beam assigned). */
export function defineCustom(b, name, def = blankCustomDef()) {
    return { ...b, customDefs: { ...defsOf(b), [name.trim()]: def } };
}
/** Renames a definition and the beams that carry it; refused if the new name is blank or taken. */
export function renameCustom(b, from, to) {
    const name = to.trim();
    const defs = defsOf(b);
    if (!defs[from])
        return { design: b, ok: false, message: `'${from}' has no definition.` };
    if (!name)
        return { design: b, ok: false, message: 'A custom notation needs a name.' };
    if (name !== from && defs[name])
        return { design: b, ok: false, message: `'${name}' already exists.` };
    const customDefs = Object.fromEntries(Object.entries(defs).map(([k, v]) => [k === from ? name : k, v]));
    const customAssign = Object.fromEntries(Object.entries(assignOf(b)).map(([id, n]) => [id, n === from ? name : n]));
    return { design: { ...b, customDefs, customAssign }, ok: true, message: '' };
}
/** Deletes a definition; its beams go back to automatic naming. */
export function deleteCustom(b, name) {
    const customDefs = defsOf(b);
    delete customDefs[name];
    const customAssign = Object.fromEntries(Object.entries(assignOf(b)).filter(([, n]) => n !== name));
    return { ...b, customDefs, customAssign };
}
/** Assigns a beam a custom notation (null releases it), with FPG's section gate. */
export function assignCustomBeam(model, beamId, name) {
    const b = model.beamDesign ?? emptyBeamDesign();
    const beam = model.beams.find((x) => x.id === beamId);
    if (!beam)
        return { design: b, ok: false, message: 'No such beam.' };
    const defs = Object.fromEntries(Object.entries(defsOf(b)).map(([k, v]) => [k, { ...v }])); // assignCustom stamps a section
    const assign = assignOf(b);
    const { Width, Depth } = sizeOf(model, beam.section, false);
    const results = { [beamId]: { Type: 'Beam', Width, Depth } };
    const [ok, message] = assignCustom(defs, assign, results, null, beamId, name, beam.name ?? beamId);
    return { design: ok ? { ...b, customDefs: defs, customAssign: assign } : b, ok, message };
}
