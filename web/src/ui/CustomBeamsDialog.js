import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo, useState } from 'react';
import { useApp, toast } from '../model/store';
import { emptyBeamDesign } from '../model/types';
import { defineCustom, deleteCustom, renameCustom } from '../beam/custom';
import { designFor } from '../beam/design';
import { choicesFor, rebarChoices } from '../beam/edits';
import { blankCustomDef, customDefFromResults } from '../beam/engine/notations';
import { Modal } from './Dialogs';
const POS = [['i', 'Left'], ['mid', 'Middle'], ['j', 'Right']];
const ROWS = [['Top', 'TopRebar'], ['Bottom', 'BotRebar'], ['Stirrup', 'Stirrup']];
const beamsWord = (n) => `${n} beam${n === 1 ? '' : 's'}`;
/** Beam Design → Custom beams: notations you name and define yourself (FPG Custom Beams manager). */
export function CustomBeamsDialog() {
    const model = useApp((s) => s.model);
    const selection = useApp((s) => s.selection);
    const set = useApp((s) => s.setBeamDesign);
    const bd = model.beamDesign ?? emptyBeamDesign();
    const defs = bd.customDefs ?? {};
    const names = Object.keys(defs);
    const [pick, setPick] = useState(names[0] ?? null);
    const cur = pick && defs[pick] ? pick : (names[0] ?? null);
    const [newName, setNewName] = useState('');
    const choices = useMemo(() => rebarChoices(bd.settings), [bd.settings]);
    const uses = (n) => Object.values(bd.customAssign ?? {}).filter((x) => x === n).length;
    const freeName = () => {
        let i = 1;
        while (defs[`C${i}`])
            i++;
        return `C${i}`;
    };
    const seedBeam = model.beams.find((b) => selection.includes(b.id));
    const add = (seed) => {
        const name = freeName();
        let def = blankCustomDef();
        if (seed) {
            const r = seedBeam && designFor(model, [seedBeam.id]).get(seedBeam.story)?.results[seedBeam.id];
            if (!r || !bd.demand[seedBeam.id])
                return toast('Select a beam that has design data to copy from.');
            def = customDefFromResults(r);
        }
        set((b) => defineCustom(b, name, def));
        setPick(name);
    };
    const rename = () => {
        const to = newName.trim();
        if (!cur || !to || to === cur)
            return;
        const n = uses(cur);
        if (n && !confirm(`Rename '${cur}' to '${to}'? ${beamsWord(n)} carry it and will be renamed too.`))
            return;
        const r = renameCustom(bd, cur, to);
        if (!r.ok)
            return toast(r.message);
        set(() => r.design);
        setPick(to);
        setNewName('');
    };
    const remove = () => {
        if (!cur)
            return;
        const n = uses(cur);
        if (!confirm(`Delete '${cur}'?${n ? ` ${beamsWord(n)} carry it and go back to automatic naming.` : ''}`))
            return;
        set((b) => deleteCustom(b, cur));
        setPick(null);
    };
    const edit = (field, value) => set((b) => defineCustom(b, cur, { ...defs[cur], [field]: value }));
    const def = cur ? defs[cur] : null;
    return (_jsx(Modal, { title: "Custom beams", wide: true, children: _jsxs("div", { className: "custom-beams", children: [_jsxs("div", { className: "custom-list", children: [!names.length && _jsx("div", { className: "muted", children: "No custom notations yet." }), names.map((n) => (_jsxs("button", { className: n === cur ? 'on' : '', onClick: () => setPick(n), children: [_jsx("b", { children: n }), ' ', _jsxs("span", { className: "muted", children: [defs[n].width == null ? 'section set on first assign' : `${defs[n].width}×${defs[n].depth}`, " \u00B7 ", beamsWord(uses(n))] })] }, n))), _jsx("button", { onClick: () => add(false), children: "New" }), _jsx("button", { disabled: !seedBeam, onClick: () => add(true), title: "A new notation with the section and bars of the first selected beam", children: "New from selected beam" })] }), def && cur && (_jsxs("div", { className: "custom-edit", children: [_jsxs("div", { className: "custom-name", children: [_jsx("b", { children: cur }), _jsx("input", { placeholder: "New name", value: newName, onChange: (e) => setNewName(e.target.value), onKeyDown: (e) => e.key === 'Enter' && rename() }), _jsx("button", { disabled: !newName.trim() || newName.trim() === cur, onClick: rename, children: "Rename" }), _jsx("span", { style: { flex: 1 } }), _jsx("button", { className: "danger", onClick: remove, children: "Delete" })] }), _jsx("div", { className: "muted", children: def.width == null ? 'Section: taken from the first beam assigned' : `Section ${def.width} × ${def.depth} mm; only beams of this section can carry it` }), _jsxs("table", { className: "beam-grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", {}), POS.map(([, l]) => _jsx("th", { children: l }, l))] }) }), _jsx("tbody", { children: ROWS.map(([label, f]) => (_jsxs("tr", { children: [_jsx("th", { children: label }), POS.map(([p]) => {
                                                const field = `${f}_${p}`;
                                                return (_jsx("td", { children: _jsx("select", { "aria-label": `${cur} ${label} ${p}`, value: def[field], onChange: (e) => edit(field, e.target.value), children: choicesFor(choices, field, def[field]).map((c) => _jsx("option", { children: c }, c)) }) }, p));
                                            })] }, label))) })] }), _jsx("div", { className: "muted", children: "Assign it in Beam design: select beams, then pick it under Custom notation." })] }))] }) }));
}
