import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { toast, useApp, checkProgress, colorGroups, sectionColor, visibleModel, COLOR_BY } from '../model/store';
import { cachedStoryNodes, deleteIds, joinBeams, joinColumns, mergeSlabs, patchIds, setBeamEnd } from '../model/ops';
import { columnOn, levelTag } from '../model/types';
import { logAutoSizes } from '../log/sessionLog';
import { useEffect, useMemo, useState } from 'react';
import { openDialog } from './dialogState';
import { SectionOptions } from './sectionGroups';
import { useUnderlay, saveUnderlayMeta, removeUnderlay } from '../underlay/store';
import { commitBeams, setTool } from '../plan/tools';
import { fitAll } from '../plan/PlanView';
import { dist, fmt } from '../model/geom';
import { autoSizeBeams, noFitNote } from '../model/autoBeam';
import { ChecksSection } from './Checks';
import { LoadsSection, useViewPatterns } from './LoadDialogs';
import { LoadFilterSection } from './LoadFilterSection';
import { elevationAt } from '../elev/elevation';
import { StairProps } from './StairPanel';
import { BathSectionsList, BathZoneProps } from '../bath/SectionsList';
/** Checking mode: how much of this story and of the model has been ticked off, and a reset for a revised drawing set */
function CheckingSection() {
    const checking = useApp((s) => s.checking);
    const model = useApp((s) => s.model);
    const story = useApp((s) => s.activeStory);
    const here = useMemo(() => checking && checkProgress(model, story), [checking, model, story]);
    const all = useMemo(() => checking && checkProgress(model), [checking, model]);
    if (!here || !all)
        return null;
    const row = (label, k) => (_jsxs("tr", { children: [_jsx("td", { children: label }), _jsxs("td", { children: [here[k][0], " / ", here[k][1]] }), _jsxs("td", { children: [all[k][0], " / ", all[k][1]] })] }, k));
    const any = all.columns[0] + all.beams[0] + all.slabs[0] > 0;
    return (_jsxs("div", { className: "section", children: [_jsx("h4", { children: "Checking" }), _jsxs("table", { className: "small", style: { width: '100%' }, children: [_jsx("thead", { children: _jsxs("tr", { className: "muted", children: [_jsx("td", {}), _jsx("td", { children: story }), _jsx("td", { children: "All stories" })] }) }), _jsxs("tbody", { children: [row('Columns', 'columns'), row('Beams', 'beams'), row('Slabs', 'slabs')] })] }), _jsx("div", { className: "chips", style: { marginTop: 8 }, children: _jsx("button", { className: "danger", disabled: !any, title: "Untick every element, e.g. for a revised drawing set (Ctrl+Z brings them back)", onClick: () => confirm('Untick every checked column, beam and slab on all stories?') && useApp.getState().commit((m) => ({ ...m, checked: [] })), children: "Clear checks\u2026" }) })] }));
}
export function RightPanel() {
    return (_jsxs("div", { className: "side right", children: [_jsx(CheckingSection, {}), _jsx(LoadFilterSection, {}), _jsx(ViewByFilter, {}), _jsx(StairProps, {}), _jsx(BathSectionsList, {}), _jsx(BathZoneProps, {}), _jsx(Properties, {}), _jsx(LoadsSection, {}), _jsx(ChecksSection, {}), _jsx(UnderlayPanel, {})] }));
}
/** The View by legend as a filter: untick a section / pattern set / load value to hide its elements (on every story). */
function ViewByFilter() {
    const colorBy = useApp((s) => s.colorBy);
    const model = useApp((s) => s.model);
    const patterns = useViewPatterns();
    const allPatterns = useApp((s) => s.model.loadPatterns);
    const hidden = useApp((s) => s.hidden);
    // the plan shows one story, so its list (and Only) covers just that story; split, 3D and elevation cover all
    // plan also leaves out column wall loads (distributed), as the plan load layer does
    // the elevation lists only what it shows of the selected grid
    const story = useApp((s) => (s.panel === 'plan' ? s.activeStory : null));
    const elev = useApp((s) => s.panel === 'elev');
    const gridId = useApp((s) => s.elevGrid);
    const tol = useApp((s) => s.elevTol);
    const scoped = useMemo(() => {
        if (elev) {
            // same pick as ElevView: a custom elevation, else the grid, else the first grid
            const g = (model.elevations ?? []).find((x) => x.id === gridId) ?? model.grids.find((x) => x.id === gridId) ?? model.grids[0];
            if (!g)
                return model;
            const e = elevationAt(model, g, tol);
            const on = new Set([...e.columns, ...e.beams, ...e.slabs].map((x) => x.id));
            return { ...model, columns: model.columns.filter((c) => on.has(c.id)), beams: model.beams.filter((b) => on.has(b.id)), slabs: model.slabs.filter((x) => on.has(x.id)) };
        }
        return story === null ? model : { ...model, columns: model.columns.filter((c) => columnOn(model, c, story)).map((c) => (c.loads ? { ...c, loads: c.loads.filter((l) => l.kind !== 'dist') } : c)), beams: model.beams.filter((b) => b.story === story), slabs: model.slabs.filter((x) => x.story === story) };
    }, [model, story, elev, gridId, tol]);
    const groups = useMemo(() => colorGroups(scoped, colorBy, patterns), [scoped, colorBy, patterns]);
    const off = useMemo(() => new Set(hidden), [hidden]);
    if (colorBy === 'none' || colorBy === 'zone')
        return null;
    const st = useApp.getState();
    const none = colorBy === 'section' ? '' : colorBy === 'sink' ? 'Columns (no sink)' : colorBy === 'pattern' ? 'No loads' : `No ${patterns.join(', ')} loads`;
    // a click shows just that pattern; Ctrl toggles it in the set (none left ticked goes back to the active pattern)
    const togglePattern = (p, add) => st.setViewPatterns(!add ? [p] : patterns.includes(p) ? patterns.filter((x) => x !== p) : [...patterns, p]);
    // like a window pick: only what is shown on the active story (in elevation: the whole elevation, which `ids` already is); Ctrl adds to the selection
    const select = (ids, name, add) => {
        const v = visibleModel(st);
        const at = st.activeStory;
        const on = new Set([...v.columns.filter((c) => elev || columnOn(v, c, at)), ...v.beams.filter((b) => elev || b.story === at), ...v.slabs.filter((x) => elev || x.story === at)].map((x) => x.id));
        const pick = ids.filter((id) => on.has(id));
        if (!pick.length)
            return toast(`Nothing shown ${elev ? 'in this elevation' : `on ${at}`} is ${name}.`);
        st.setSelection(add ? [...new Set([...useApp.getState().selection, ...pick])] : pick);
    };
    const only = (ids) => {
        // plan and elevation hide only the rest of their own list (one story / this elevation); 3D and split hide everything else
        if (story === null && !elev)
            return st.showOnlyIds(ids);
        const keep = new Set(ids);
        st.unhideIds(ids);
        st.hideIds(groups.flatMap((g) => g.ids).filter((id) => !keep.has(id)));
    };
    return (_jsxs("div", { className: "section view-by", children: [_jsxs("h4", { children: [_jsxs("span", { children: ["View by ", COLOR_BY.find(([k]) => k === colorBy)?.[1].toLowerCase(), story !== null && _jsxs("span", { className: "vb-story", children: [" \u00B7 ", story] })] }), ' ', _jsx("button", { disabled: !hidden.length, onClick: st.showAll, title: "Show every column, beam and slab", children: "All" }), ' ', _jsx("button", { disabled: groups.every(({ ids }) => ids.every((id) => off.has(id))), onClick: () => st.hideIds(groups.flatMap((g) => g.ids)), title: elev ? 'Hide every column, beam and slab in this elevation' : story === null ? 'Hide every column, beam and slab' : `Hide every column, beam and slab on ${story}`, children: "None" })] }), colorBy === 'value' && (_jsx("div", { className: "chips", style: { marginBottom: 6 }, title: "Load pattern whose values are shown; Ctrl+click to show several", children: allPatterns.map((p) => (_jsx("button", { className: patterns.includes(p.name) ? 'on' : '', onClick: (e) => togglePattern(p.name, e.ctrlKey || e.metaKey), children: p.name }, p.name))) })), !groups.length && _jsxs("div", { className: "muted small", children: ["No columns, beams or slabs", story === null ? ' yet' : ` on ${story}`, "."] }), groups.map(({ key, ids }) => {
                const shown = ids.some((id) => !off.has(id));
                return (_jsxs("div", { className: shown ? 'vb-item' : 'vb-item off', children: [_jsxs("label", { title: key ?? none, children: [_jsx("input", { type: "checkbox", checked: shown, onChange: () => (shown ? st.hideIds(ids) : st.unhideIds(ids)) }), _jsx("span", { className: "swatch", style: { background: key === null ? 'var(--muted)' : sectionColor(key) } }), _jsx("span", { className: "vb-name", children: key ?? none })] }), _jsx("span", { className: "vb-count", children: ids.length }), _jsx("button", { title: `Select these ${elev ? 'in this elevation' : 'on the active story'} (Ctrl: add to the selection)`, onClick: (e) => select(ids, key ?? none, e.ctrlKey), children: "Select" }), _jsx("button", { title: elev ? 'Show only these in this elevation' : story === null ? 'Show only these' : `Show only these on ${story}`, onClick: () => only(ids), children: "Only" })] }, key ?? ''));
            })] }));
}
function Properties() {
    const model = useApp((s) => s.model);
    const sel = useApp((s) => s.selection);
    const st = useApp.getState();
    const s = new Set(sel);
    const cols = model.columns.filter((x) => s.has(x.id));
    const beams = model.beams.filter((x) => s.has(x.id));
    const slabs = model.slabs.filter((x) => s.has(x.id));
    const grids = model.grids.filter((x) => s.has(x.id));
    const nodes = cachedStoryNodes(model, st.activeStory).filter((x) => s.has(x.id));
    const frames = [...cols, ...beams];
    const common = (arr, f) => (arr.length && arr.every((x) => f(x) === f(arr[0])) ? String(f(arr[0])) : '');
    if (!sel.length)
        return (_jsxs("div", { className: "section", children: [_jsx("h4", { children: "Properties" }), _jsx("div", { className: "muted small", children: "Nothing selected. Use Select (V): click, or drag a window. L\u2192R selects fully inside, R\u2192L selects crossing." }), _jsxs("div", { className: "muted small", style: { marginTop: 8 }, children: [model.columns.length, " columns \u00B7 ", model.beams.length, " beams \u00B7 ", model.slabs.length, " slabs \u00B7 ", model.grids.length, " grids"] }), _jsx("div", { className: "chips", style: { marginTop: 8 }, children: _jsx("button", { onClick: () => openDialog({ kind: 'selectBy' }), title: "Select by section, story, size, shape or material; batch reassign", children: "Select by\u2026" }) })] }));
    /** Same element kind and section as the current selection, on the active story (Shift: all stories). */
    const selectSimilar = (allStories) => {
        const story = useApp.getState().activeStory;
        const keys = new Set([...cols.map((c) => 'c|' + c.section), ...beams.map((b) => 'b|' + b.section), ...slabs.map((x) => 's|' + x.section)]);
        const on = (x) => allStories || x.story === story;
        const ids = [
            ...model.columns.filter((c) => (allStories || columnOn(model, c, story)) && keys.has('c|' + c.section)),
            ...model.beams.filter((b) => on(b) && keys.has('b|' + b.section)),
            ...model.slabs.filter((x) => on(x) && keys.has('s|' + x.section)),
        ].map((x) => x.id);
        st.setSelection(ids);
    };
    /** Every column at the same plan point as a selected column, on all stories. */
    const selectStack = () => st.setSelection(model.columns.filter((c) => cols.some((s) => dist(s, c) < 1)).map((c) => c.id));
    return (_jsxs("div", { className: "section", children: [_jsxs("h4", { children: ["Selection ", _jsx("span", { className: "muted", children: sel.length })] }), _jsx("div", { className: "small muted", style: { marginBottom: 6 }, children: [cols.length && `${cols.length} col`, beams.length && `${beams.length} beam`, slabs.length && `${slabs.length} slab`, grids.length && `${grids.length} grid`, nodes.length && `${nodes.length} node`].filter(Boolean).join(' · ') }), sel.length === 1 && [...frames, ...slabs][0]?.name && (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Name" }), _jsx("span", { children: [...frames, ...slabs][0].name })] })), frames.length > 0 && (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Section" }), _jsxs("select", { value: common(frames, (x) => x.section), onChange: (e) => st.commit((m) => patchIds(m, frames.map((x) => x.id), { section: e.target.value })), children: [_jsx("option", { value: "", disabled: true, children: "(mixed)" }), _jsx(SectionOptions, { sections: model.frameSections, prefer: cols.length && !beams.length ? 'Columns' : beams.length && !cols.length ? 'Beams' : undefined })] })] })), cols.length > 0 && (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Angle\u00B0" }), _jsx("input", { type: "number", value: common(cols, (x) => x.angle), placeholder: "mixed", step: 15, onChange: (e) => st.commit((m) => patchIds(m, cols.map((x) => x.id), { angle: +e.target.value || 0 })) })] })), slabs.length > 0 && (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Slab" }), _jsxs("select", { value: common(slabs, (x) => x.section), onChange: (e) => st.commit((m) => patchIds(m, slabs.map((x) => x.id), { section: e.target.value })), children: [_jsx("option", { value: "", disabled: true, children: "(mixed)" }), [...model.slabSections].sort((a, b) => a.thickness - b.thickness).map((x) => (_jsx("option", { children: x.name }, x.name)))] })] })), cols.length + beams.length + slabs.length > 0 && (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Story" }), _jsxs("select", { value: common([...frames, ...slabs], (x) => x.story), onChange: (e) => st.commit((m) => patchIds(m, sel, { story: e.target.value })), children: [_jsx("option", { value: "", disabled: true, children: "(mixed)" }), model.stories.map((x) => (_jsx("option", { children: x.name }, x.name)))] })] })), [...frames, ...slabs].some((x) => x.dz) && (_jsxs("div", { className: "small muted", children: ["Off the story level: ", [...new Set([...frames, ...slabs].map((x) => levelTag(model, x) || `${x.story} level`))].join(', '), ". Changing the story puts it on that story's level."] })), cols.length === 1 && cols[0].base && _jsxs("div", { className: "small muted", children: ["Joined column: ", cols[0].base, " \u2013 ", cols[0].story, ". Changing its story makes it a one-story column there."] }), beams.length === 1 && _jsx(BeamEnds, { b: beams[0] }), beams.length === 1 && _jsxs("div", { className: "small muted", children: ["Length ", fmt(dist({ x: beams[0].x1, y: beams[0].y1 }, { x: beams[0].x2, y: beams[0].y2 })), " mm"] }), nodes.length > 0 && _jsx(NodeCoords, { nodes: nodes }), grids.length === 1 && (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Label" }), _jsx("input", { type: "text", value: grids[0].label, onChange: (e) => st.commit((m) => ({ ...m, grids: m.grids.map((g) => (g.id === grids[0].id ? { ...g, label: e.target.value } : g)) })) })] })), grids.length > 0 && (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Bubble" }), _jsxs("select", { value: common(grids, (g) => g.bubble), onChange: (e) => {
                            const ids = new Set(grids.map((g) => g.id));
                            st.commit((m) => ({ ...m, grids: m.grids.map((g) => (ids.has(g.id) ? { ...g, bubble: e.target.value } : g)) }));
                        }, children: [_jsx("option", { value: "", disabled: true, children: "(mixed)" }), _jsx("option", { value: "start", children: "Start" }), _jsx("option", { value: "end", children: "End" }), _jsx("option", { value: "both", children: "Both" })] })] })), _jsxs("div", { className: "chips", style: { marginTop: 6 }, children: [cols.length + beams.length + slabs.length > 0 && (_jsx("button", { onClick: (e) => selectSimilar(e.shiftKey), title: "Select every element of the same kind and section on this story (Shift+click: all stories)", children: "Select similar" })), cols.length > 0 && (_jsx("button", { onClick: selectStack, title: "Select every column at the same grid point as the selected column(s), on all stories", children: "Same point" })), _jsx("button", { onClick: () => openDialog({ kind: 'selectBy' }), children: "Select by\u2026" }), sel.length > nodes.length && (_jsxs(_Fragment, { children: [_jsx("button", { onClick: () => openDialog({ kind: 'replicate' }), title: "E", children: "Replicate\u2026" }), _jsx("button", { onClick: () => openDialog({ kind: 'move' }), children: "Move\u2026" }), cols.length > 1 && (_jsx("button", { onClick: joinSelectedColumns, title: "Join the selected columns stacked at one point on consecutive stories into one column spanning those stories", children: "Join columns" })), beams.length > 1 && (_jsx("button", { onClick: joinSelectedBeams, title: "Join the selected beams that lie end to end on one line into one beam, auto-sized for its new length", children: "Join beams" })), slabs.length > 1 && (_jsx("button", { onClick: mergeSelectedSlabs, title: "Join the selected slabs that share an edge into one slab", children: "Merge slabs" })), _jsx("button", { className: "danger", onClick: () => {
                                    st.commit((m) => deleteIds(m, sel));
                                    st.setSelection([]);
                                }, title: "Del", children: "Delete" })] }))] })] }));
}
export function joinSelectedBeams() {
    const s = useApp.getState();
    const sel = new Set(s.selection);
    const ids = s.model.beams.filter((x) => sel.has(x.id)).map((x) => x.id);
    if (ids.length < 2)
        return toast('Select two or more beams to join.');
    const r = joinBeams(s.model, ids);
    if (!r.joined)
        return toast('Nothing joined: the beams must lie on one line and touch end to end.');
    const sized = autoSizeBeams(r.model, r.ids, s.active.beam);
    s.commit(() => sized.model);
    s.setSelection(r.ids);
    const secs = [...new Set([...sized.sizes.values()].map((x) => x.section))].join(', ');
    const left = ids.length - r.from;
    toast(`${r.from} beams joined into ${r.joined} (auto-sized: ${secs}).` + (left ? ` ${left} left as they were.` : '') + mixedNote(r.mixedLoads, 'beam') + noFitNote(sized.sizes, s.active.beam));
    logAutoSizes(sized.model, r.ids, s.active.beam);
}
export function joinSelectedColumns() {
    const s = useApp.getState();
    const sel = new Set(s.selection);
    const ids = s.model.columns.filter((x) => sel.has(x.id)).map((x) => x.id);
    if (ids.length < 2)
        return toast('Select two or more columns to join (stacked on consecutive stories: pick them in 3D, or Shift+click Select similar).');
    const r = joinColumns(s.model, ids);
    if (!r.joined)
        return toast('Nothing joined: the columns must stand at the same point on consecutive stories.');
    s.commit(() => r.model);
    s.setSelection(r.ids);
    const left = ids.length - r.from;
    toast(`${r.from} columns joined into ${r.joined}.` +
        (r.mixed ? ` ${r.mixed} had pieces of different sections and took the lowest piece's.` : '') +
        (left ? ` ${left} left as they were.` : '') +
        mixedNote(r.mixedLoads, 'column'));
}
export function mergeSelectedSlabs() {
    const s = useApp.getState();
    const sel = new Set(s.selection);
    const ids = s.model.slabs.filter((x) => sel.has(x.id)).map((x) => x.id);
    if (ids.length < 2)
        return toast('Select two or more slabs to merge.');
    const r = mergeSlabs(s.model, ids);
    if (!r.merged)
        return toast('Nothing merged: the slabs must share edges and form one outline without holes.');
    s.commit(() => r.model);
    s.setSelection(r.model.slabs.slice(-r.merged).map((x) => x.id));
    const left = ids.length - r.from;
    toast(`${r.from} slabs merged into ${r.merged}.` + (left ? ` ${left} left as they were.` : '') + mixedNote(r.mixedLoads, 'slab'));
}
/** Loads dropped by a join or merge whose pieces carried different (or partial) loads. */
const mixedNote = (n, what) => (n ? ` ⚠ ${n} joined ${what}${n > 1 ? 's' : ''} lost their loads (the pieces differed): assign them again.` : '');
/** Editable end coordinates of a single beam; a value applies on Enter or when the field loses focus. */
function BeamEnds({ b }) {
    const fields = [
        ['X1', 'x1', 1, 'x'],
        ['Y1', 'y1', 1, 'y'],
        ['X2', 'x2', 2, 'x'],
        ['Y2', 'y2', 2, 'y'],
    ];
    return (_jsx(_Fragment, { children: fields.map(([label, key, end, axis]) => (_jsx(CoordInput, { label: label, value: b[key], onSet: (v) => {
                const p = end === 1 ? { x: b.x1, y: b.y1 } : { x: b.x2, y: b.y2 };
                commitBeams((m) => setBeamEnd(m, b.id, end, { ...p, [axis]: v }));
            } }, key))) }));
}
function CoordInput({ label, value, onSet }) {
    const shown = fmt(value, 1);
    const [text, setText] = useState(shown);
    useEffect(() => setText(shown), [shown]);
    const apply = () => {
        const v = parseFloat(text);
        if (isFinite(v) && fmt(v, 1) !== shown)
            onSet(v);
        setText(shown); // a rejected value (e.g. a zero-length beam) snaps back; an accepted one updates via `shown`
    };
    return (_jsxs("div", { className: "row", children: [_jsx("span", { children: label }), _jsx("input", { type: "text", value: text, onChange: (e) => setText(e.target.value), onBlur: apply, onKeyDown: (e) => e.key === 'Enter' && e.target.blur() })] }));
}
const NODE_FROM = { grid: 'grid intersection', column: 'column centre', beam: 'beam intersection' };
function NodeCoords({ nodes }) {
    if (nodes.length === 1) {
        const n = nodes[0];
        return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "row", children: [_jsx("span", { children: "X" }), _jsx("input", { type: "text", readOnly: true, value: fmt(n.x, 1) })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Y" }), _jsx("input", { type: "text", readOnly: true, value: fmt(n.y, 1) })] }), _jsxs("div", { className: "small muted", children: [n.from.map((f) => NODE_FROM[f]).join(' · '), " (mm)"] })] }));
    }
    return (_jsxs("div", { className: "node-list small", children: [_jsx("div", { className: "muted", children: "X, Y (mm)" }), nodes.slice(0, 200).map((n) => (_jsxs("div", { children: [fmt(n.x, 1), ", ", fmt(n.y, 1)] }, n.id))), nodes.length > 200 && _jsxs("div", { className: "muted", children: ["\u2026 ", nodes.length - 200, " more"] })] }));
}
function UnderlayPanel() {
    const u = useUnderlay();
    const story = useApp((s) => s.activeStory);
    const invert = useApp((s) => s.invertPdf);
    if (u.kind === 'none')
        return (_jsxs("div", { className: "section", children: [_jsx("h4", { children: "Underlay" }), _jsxs("div", { className: "muted small", children: ["No underlay loaded. Use ", _jsx("b", { children: "Underlay\u2026" }), " to load a DXF (recommended: vector, real units, snapping) or a PDF (one page per story)."] })] }));
    const reg = u.regions.find((r) => r.stories.includes(story));
    const sheet = u.sheets.find((s) => s.story === story);
    return (_jsxs("div", { className: "section", children: [_jsxs("h4", { children: ["Underlay ", _jsx("button", { onClick: () => openDialog({ kind: 'underlay' }), children: "Setup" })] }), _jsxs("div", { className: "small", style: { marginBottom: 6, wordBreak: 'break-all' }, children: [u.kind.toUpperCase(), " \u00B7 ", u.fileName] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Opacity" }), _jsx("input", { type: "range", min: 0.05, max: 1, step: 0.05, value: u.opacity, onChange: (e) => (u.set({ opacity: +e.target.value }), saveUnderlayMeta()) })] }), u.kind === 'dxf' && (_jsxs(_Fragment, { children: [_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: u.setupMode, onChange: () => (u.set({ setupMode: !u.setupMode }), requestAnimationFrame(() => fitAll())) }), " Show whole DXF (setup)"] }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: u.showText, onChange: () => (u.set({ showText: !u.showText }), saveUnderlayMeta()) }), " Show DXF text"] }), _jsxs("div", { className: "small muted", style: { margin: '4px 0' }, children: [story, ": ", reg ? 'region assigned' : u.regions.length ? 'no region assigned' : 'whole drawing (no regions)'] }), _jsxs("div", { className: "chips", children: [_jsx("button", { onClick: () => setTool('calibrate'), title: "Click two ends of a known line, then type its real length in mm", children: "Calibrate scale" }), _jsx("button", { onClick: () => setTool('region'), children: "Define story region" })] })] })), u.kind === 'pdf' && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "small muted", style: { margin: '4px 0' }, children: [story, ": ", sheet ? `page ${sheet.page}, ${fmt(sheet.s, 3)} mm/pt` : 'no page assigned'] }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: invert, onChange: useApp.getState().toggleInvertPdf }), " Dark (invert) PDF"] }), _jsx("div", { className: "chips", children: _jsx("button", { onClick: () => setTool('calibrate'), children: "Calibrate + origin" }) })] })), _jsx("div", { className: "chips", style: { marginTop: 6 }, children: _jsx("button", { className: "danger", onClick: () => confirm('Remove the underlay?') && removeUnderlay(), children: "Remove" }) })] }));
}
