import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState } from 'react';
import { useApp, toast } from '../model/store';
import { anyFilter, matchElements, patchIds } from '../model/ops';
import { closeDialog } from './dialogState';
import { Modal, StoryChecks } from './Dialogs';
import { groupSections, SectionOptions } from './sectionGroups';
/** Select columns/beams/slabs by story and section properties, then optionally reassign their section. */
export function SelectByDialog() {
    const model = useApp((s) => s.model);
    const active = useApp((s) => s.activeStory);
    const [f, setF] = useState(anyFilter());
    const [storyMode, setStoryMode] = useState('active');
    const [picked, setPicked] = useState([active]);
    const [newFrame, setNewFrame] = useState('');
    const [newSlab, setNewSlab] = useState('');
    const filter = { ...f, stories: storyMode === 'all' ? null : storyMode === 'active' ? [active] : picked };
    const ids = matchElements(model, filter);
    const idSet = new Set(ids);
    const all = [...model.columns, ...model.beams, ...model.slabs];
    const nCols = model.columns.filter((x) => idSet.has(x.id)).length;
    const nBeams = model.beams.filter((x) => idSet.has(x.id)).length;
    const nSlabs = model.slabs.filter((x) => idSet.has(x.id)).length;
    const onActive = all.filter((x) => idSet.has(x.id) && x.story === active).length;
    // sections in use by the chosen element kinds, with counts
    const used = new Map();
    const bump = (n) => used.set(n, (used.get(n) ?? 0) + 1);
    if (f.kinds.column)
        model.columns.forEach((c) => bump(c.section));
    if (f.kinds.beam)
        model.beams.forEach((b) => bump(b.section));
    const usedFrame = groupSections([...used.keys()].map((name) => ({ name })));
    const usedSlab = new Map();
    if (f.kinds.slab)
        model.slabs.forEach((s) => usedSlab.set(s.section, (usedSlab.get(s.section) ?? 0) + 1));
    const toggleSec = (n) => {
        const cur = f.sections ?? [];
        const next = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n];
        setF({ ...f, sections: next.length ? next : null });
    };
    const num = (v) => (v.trim() === '' ? null : +v);
    const mats = [...new Set([...model.frameSections, ...model.slabSections].map((s) => s.material))];
    const select = (addTo) => {
        const st = useApp.getState();
        // nothing on the active story: jump to the first story that has matches so the selection is visible
        if (ids.length && !onActive) {
            const first = all.find((x) => idSet.has(x.id));
            if (first)
                st.setActiveStory(first.story);
        }
        st.setSelection(addTo ? [...new Set([...st.selection, ...ids])] : ids);
        useApp.setState({ keepSel: true });
        toast(`Selected ${ids.length}: ${nCols} columns, ${nBeams} beams, ${nSlabs} slabs` + (ids.length > onActive && onActive ? ` (${onActive} on ${active}; the rest on other stories).` : '.'));
        closeDialog();
    };
    const reassign = () => {
        const frameIds = [...model.columns, ...model.beams].filter((x) => idSet.has(x.id)).map((x) => x.id);
        const slabIds = model.slabs.filter((x) => idSet.has(x.id)).map((x) => x.id);
        useApp.getState().commit((m) => {
            let out = m;
            if (newFrame && frameIds.length)
                out = patchIds(out, frameIds, { section: newFrame });
            if (newSlab && slabIds.length)
                out = patchIds(out, slabIds, { section: newSlab });
            return out;
        });
        toast(`Reassigned ${(newFrame ? frameIds.length : 0) + (newSlab ? slabIds.length : 0)} elements. Undo (Ctrl+Z) reverts it.`);
        closeDialog();
    };
    const range = (label, key) => (_jsxs("div", { className: "row small", children: [_jsx("span", { style: { width: 130 }, children: label }), _jsx("input", { type: "number", placeholder: "min", value: f[key][0] ?? '', onChange: (e) => setF({ ...f, [key]: [num(e.target.value), f[key][1]] }) }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: "to" }), _jsx("input", { type: "number", placeholder: "max", value: f[key][1] ?? '', onChange: (e) => setF({ ...f, [key]: [f[key][0], num(e.target.value)] }) }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: "mm" })] }));
    const secCheck = (n, count) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: !!f.sections?.includes(n), onChange: () => toggleSec(n) }), " ", n, " ", _jsxs("span", { className: "muted", children: ["(", count, ")"] })] }, n));
    return (_jsxs(Modal, { wide: true, title: "Select by properties", footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { onClick: () => select(true), disabled: !ids.length, children: "Add to selection" }), _jsxs("button", { className: "primary", onClick: () => select(false), disabled: !ids.length, children: ["Select ", ids.length] })] }), children: [_jsxs("div", { className: "chips", children: [_jsx("b", { className: "small", style: { width: 70 }, children: "Elements" }), ['column', 'beam', 'slab'].map((k) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: f.kinds[k], onChange: () => setF({ ...f, kinds: { ...f.kinds, [k]: !f.kinds[k] } }) }), " ", k[0].toUpperCase() + k.slice(1), "s"] }, k)))] }), _jsxs("div", { className: "chips", children: [_jsx("b", { className: "small", style: { width: 70 }, children: "Stories" }), ['active', 'all', 'pick'].map((k) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "radio", checked: storyMode === k, onChange: () => setStoryMode(k) }), " ", k === 'active' ? `Active (${active})` : k === 'all' ? 'All stories' : 'Choose…'] }, k)))] }), storyMode === 'pick' && _jsx(StoryChecks, { value: picked, onChange: setPicked }), _jsxs("div", { className: "chips", children: [_jsx("b", { className: "small", style: { width: 70 }, children: "Loads" }), _jsxs("select", { value: f.load ?? '', onChange: (e) => setF({ ...f, load: e.target.value }), children: [_jsx("option", { value: "", children: "Any" }), model.loadPatterns.map((p) => (_jsxs("option", { value: p.name, children: ["Has a ", p.name, " load"] }, p.name))), _jsx("option", { value: "-", children: "No loads" })] })] }), _jsxs("div", { className: "small", children: [_jsx("b", { children: "Sections" }), " ", _jsx("span", { className: "muted", children: "(tick to limit to these; none ticked means any)" })] }), _jsxs("div", { className: "storycheck", children: [['Columns', 'Beams', 'Other'].flatMap((g) => usedFrame[g].map((s) => secCheck(s.name, used.get(s.name)))), [...usedSlab].map(([n, c]) => secCheck(n, c)), !used.size && !usedSlab.size && _jsx("span", { className: "muted small", children: "No elements of the chosen kinds yet." })] }), _jsx("div", { className: "small", children: _jsx("b", { children: "Section properties" }) }), _jsxs("div", { className: "row small", children: [_jsx("span", { style: { width: 130 }, children: "Shape" }), _jsxs("select", { value: f.shape, onChange: (e) => setF({ ...f, shape: e.target.value }), children: [_jsx("option", { value: "any", children: "Any" }), _jsx("option", { children: "Rectangle" }), _jsx("option", { children: "Circle" }), _jsx("option", { children: "Other" })] }), _jsx("span", { style: { width: 'auto' }, children: "Material" }), _jsxs("select", { value: f.material, onChange: (e) => setF({ ...f, material: e.target.value }), children: [_jsx("option", { value: "", children: "Any" }), mats.map((m) => (_jsx("option", { children: m }, m)))] })] }), range('Depth t3 / slab thk.', 't3'), range('Width t2', 't2'), _jsxs("div", { className: "small", style: { color: 'var(--accent2)' }, children: [ids.length, " match: ", nCols, " columns, ", nBeams, " beams, ", nSlabs, " slabs", ids.length !== onActive ? ` (${onActive} on ${active})` : ''] }), _jsxs("div", { className: "section", style: { borderTop: '1px solid var(--line)', paddingTop: 8 }, children: [_jsx("h4", { children: "Batch reassign the matched elements" }), _jsxs("div", { className: "row small", children: [_jsx("span", { style: { width: 130 }, children: "Columns + beams \u2192" }), _jsxs("select", { value: newFrame, onChange: (e) => setNewFrame(e.target.value), disabled: !nCols && !nBeams, children: [_jsx("option", { value: "", children: "(keep)" }), _jsx(SectionOptions, { sections: model.frameSections, prefer: nBeams && !nCols ? 'Beams' : 'Columns' })] })] }), _jsxs("div", { className: "row small", children: [_jsx("span", { style: { width: 130 }, children: "Slabs \u2192" }), _jsxs("select", { value: newSlab, onChange: (e) => setNewSlab(e.target.value), disabled: !nSlabs, children: [_jsx("option", { value: "", children: "(keep)" }), [...model.slabSections].sort((a, b) => a.thickness - b.thickness).map((s) => (_jsx("option", { children: s.name }, s.name)))] }), _jsx("button", { className: "primary", disabled: !ids.length || (!newFrame && !newSlab), onClick: reassign, children: "Reassign" })] })] })] }));
}
