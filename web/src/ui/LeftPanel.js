import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { toast, useApp, COLOR_BY } from '../model/store';
import { storyElevations } from '../model/types';
import { logAutoSizes } from '../log/sessionLog';
import { openDialog } from './dialogState';
import { SectionOptions } from './sectionGroups';
import { autoBeamsOnGrids, splitSlabsByBeams } from '../model/ops';
import { joinSelectedBeams, joinSelectedColumns, mergeSelectedSlabs } from './RightPanel';
import { fitAll } from '../plan/PlanView';
import { commitBeams, setTool } from '../plan/tools';
import { autoSizeBeams, noFitNote } from '../model/autoBeam';
import { fmt } from '../model/geom';
import { StairSide, StairsList } from './StairSide';
export function LeftPanel() {
    return useApp((s) => !!s.activeStair) ? _jsx(StairSide, {}) : _jsx(BuildingSide, {});
}
function BuildingSide() {
    const model = useApp((s) => s.model);
    const active = useApp((s) => s.activeStory);
    const also = useApp((s) => s.alsoStories);
    const act = useApp((s) => s.active);
    const angle = useApp((s) => s.columnAngle);
    const tool = useApp((s) => s.tool);
    const auto = useApp((s) => s.autoBeam);
    const autoSplit = useApp((s) => s.autoSplitSlabs);
    const st = useApp.getState();
    const el = storyElevations(model);
    const stories = [...model.stories].reverse();
    return (_jsxs("div", { className: "side", children: [_jsxs("div", { className: "section", children: [_jsxs("h4", { children: ["Stories ", _jsx("button", { onClick: () => openDialog({ kind: 'stories' }), children: "Edit" })] }), _jsxs("div", { className: "stories", children: [stories.map((s) => (_jsxs("div", { className: 'story ' + (s.name === active ? 'active' : ''), onClick: () => st.setActiveStory(s.name), children: [_jsx("input", { type: "checkbox", title: "Also draw on this story", checked: s.name === active || also.includes(s.name), disabled: s.name === active, onClick: (e) => e.stopPropagation(), onChange: (e) => st.setAlsoStories(e.target.checked ? [...also, s.name] : also.filter((x) => x !== s.name)) }), s.name, _jsx("span", { className: "elev", children: fmt(el[s.name].top) })] }, s.name))), _jsxs("div", { className: "story muted small", children: ["Base ", _jsx("span", { className: "elev", children: fmt(model.baseElevation) })] })] }), _jsx("div", { className: "row small muted", style: { marginTop: 4 }, children: "Ticked stories also receive new elements." }), _jsxs("div", { className: "chips", children: [_jsx("button", { onClick: () => st.setAlsoStories(model.stories.map((s) => s.name)), children: "Tick all" }), _jsx("button", { onClick: () => st.setAlsoStories(model.stories.filter((s) => s.similarTo === active || s.name === active).map((s) => s.name)), children: "Similar" }), _jsx("button", { onClick: () => st.setAlsoStories([]), children: "None" })] })] }), _jsx(StairsList, {}), _jsxs("div", { className: "section", children: [_jsxs("h4", { children: ["Active sections ", _jsx("button", { onClick: () => openDialog({ kind: 'sections' }), children: "Manage" })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Column" }), _jsx("select", { value: act.column, onChange: (e) => st.setActive('column', e.target.value), children: _jsx(SectionOptions, { sections: model.frameSections, prefer: "Columns" }) })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Angle\u00B0" }), _jsx("input", { type: "number", value: angle, step: 15, onChange: (e) => st.setColumnAngle(+e.target.value || 0) })] }), tool === 'column' && _jsx(ColumnAlign, {}), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Beam" }), _jsx("select", { value: act.beam, onChange: (e) => st.setActive('beam', e.target.value), children: _jsx(SectionOptions, { sections: model.frameSections, prefer: "Beams" }) })] }), _jsxs("label", { className: "small", title: AUTO_TIP, children: [_jsx("input", { type: "checkbox", checked: auto, onChange: st.toggleAutoBeam }), " Auto beam size"] }), auto && (_jsx("div", { className: "row small muted", style: { marginBottom: 6 }, children: "New beams get the smallest listed section that fits their supports and span; the beam width above is the preferred width." })), _jsxs("label", { className: "small", title: "When a new or moved beam runs across a slab, divide that slab into the panels the beams make (each piece keeps the slab's section).", children: [_jsx("input", { type: "checkbox", checked: autoSplit, onChange: st.toggleAutoSplitSlabs }), " Split slabs at new beams"] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Slab" }), _jsx("select", { value: act.slab, onChange: (e) => st.setActive('slab', e.target.value), children: [...model.slabSections].sort((a, b) => a.thickness - b.thickness).map((s) => (_jsx("option", { children: s.name }, s.name))) })] })] }), _jsxs("div", { className: "section", children: [_jsx("h4", { children: "Quick build" }), _jsxs("div", { className: "chips", children: [_jsx("button", { onClick: () => openDialog({ kind: 'grids' }), children: "Generate grids\u2026" }), _jsx("button", { title: "Beams along grid lines between consecutive columns on the active story", onClick: () => {
                                    for (const s of [active, ...also])
                                        commitBeams((m) => autoBeamsOnGrids(m, s, act.beam));
                                }, children: "Beams on grids" }), _jsx("button", { title: 'Re-size the selected beams (or every beam on the ticked stories) with the Auto rules.\n' + AUTO_TIP, onClick: () => {
                                    const s = useApp.getState();
                                    const m = s.model;
                                    const sel = new Set(s.selection);
                                    const stories = new Set([active, ...also]);
                                    let ids = m.beams.filter((b) => sel.has(b.id)).map((b) => b.id);
                                    if (!ids.length)
                                        ids = m.beams.filter((b) => stories.has(b.story)).map((b) => b.id);
                                    if (!ids.length)
                                        return toast('No beams to size.');
                                    const r = autoSizeBeams(m, ids, s.active.beam);
                                    const before = new Map(m.beams.map((b) => [b.id, b.section]));
                                    const changed = r.model.beams.filter((b) => before.get(b.id) !== b.section).length;
                                    if (changed)
                                        s.commit(() => r.model);
                                    toast(`Auto-sized ${ids.length} beam${ids.length > 1 ? 's' : ''}: ${changed} changed.` + noFitNote(r.sizes, s.active.beam));
                                    logAutoSizes(r.model, ids, s.active.beam);
                                }, children: "Auto-size beams" }), _jsx("button", { title: "Join the selected beams that lie end to end on one line into one beam, auto-sized for its new length", onClick: joinSelectedBeams, children: "Join selected beams" }), _jsx("button", { title: "Join the selected columns stacked at one point on consecutive stories into one column spanning those stories", onClick: joinSelectedColumns, children: "Join selected columns" }), _jsx("button", { title: "Divide the selected slabs (or every slab on the ticked stories) into the panels their story's beams make", onClick: () => {
                                    const s = useApp.getState();
                                    const m = s.model;
                                    const sel = new Set(s.selection);
                                    const stories = new Set([active, ...also]);
                                    let ids = m.slabs.filter((x) => sel.has(x.id)).map((x) => x.id);
                                    if (!ids.length)
                                        ids = m.slabs.filter((x) => stories.has(x.story)).map((x) => x.id);
                                    if (!ids.length)
                                        return toast('No slabs to split.');
                                    const r = splitSlabsByBeams(m, ids);
                                    if (!r.split)
                                        return toast('No beams run fully across these slabs.');
                                    s.commit(() => r.model);
                                    s.setSelection([]);
                                    toast(`${r.split} slab${r.split > 1 ? 's' : ''} split into ${r.pieces} panels.`);
                                }, children: "Split slabs at beams" }), _jsx("button", { title: "Join the selected slabs that share an edge into one slab (same story, no holes)", onClick: mergeSelectedSlabs, children: "Merge selected slabs" }), _jsx("button", { title: "Show bubbles at both ends of every grid line", disabled: !model.grids.some((g) => g.bubble !== 'both'), onClick: () => st.commit((m) => ({ ...m, grids: m.grids.map((g) => (g.bubble === 'both' ? g : { ...g, bubble: 'both' })) })), children: "All grid bubbles \u2192 both" }), _jsx("button", { title: "Pick a point (e.g. grid A/1); the whole model moves so it becomes (0,0)", onClick: () => setTool('origin'), children: "Move model to origin\u2026" })] })] }), _jsxs("div", { className: "section", children: [_jsx("h4", { children: "View" }), _jsx(ViewControls, {})] })] }));
}
const AUTO_TIP = [
    'Auto beam sizes:',
    '• primary (an end on a column): width ≥ 300, depth ≥ 450',
    '• secondary (carried by primary beams): width 250',
    '• tertiary (carried by secondary beams): width 200',
    '• depth = span / 10 in 100 mm steps, 400 to 800 (300 only for spans up to 1500)',
    '• ground floor periphery beams: depth ≥ plinth height',
    'Each beam gets the smallest listed B section at least that wide and deep (none are created);',
    'if none is big enough it keeps the active beam section.',
].join('\n');
/** Column tool option: keep new columns on a vertical/horizontal line through a picked point. */
function ColumnAlign() {
    const al = useApp((s) => s.colAlign);
    const set = useApp((s) => s.setColAlign);
    const faces = al.mode === 'y' ? ['Bottom face', 'Top face'] : ['Left face', 'Right face'];
    return (_jsxs("div", { style: { borderLeft: '2px solid #ff9f43', paddingLeft: 6, marginBottom: 6 }, children: [_jsxs("div", { className: "row", children: [_jsx("span", { children: "Align" }), _jsxs("select", { value: al.mode, onChange: (e) => set({ mode: e.target.value }), children: [_jsx("option", { value: "off", children: "Off" }), _jsx("option", { value: "x", children: "Vertical (same X)" }), _jsx("option", { value: "y", children: "Horizontal (same Y)" })] })] }), al.mode !== 'off' && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "row", children: [_jsx("span", { children: "On line" }), _jsxs("select", { value: al.anchor, onChange: (e) => set({ anchor: e.target.value }), children: [_jsx("option", { value: "center", children: "Centre" }), _jsx("option", { value: "min", children: faces[0] }), _jsx("option", { value: "max", children: faces[1] })] })] }), _jsxs("div", { className: "row small", children: [_jsx("button", { className: al.picking ? 'on' : '', onClick: () => set({ picking: !al.picking }), title: "Then click a point on the plan (snaps to underlay, grids, columns...)", children: al.picking ? 'Click a point…' : al.ref ? 'Re-pick point' : 'Pick point' }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: al.ref ? `${al.mode === 'x' ? 'X' : 'Y'} = ${fmt(al.mode === 'x' ? al.ref.x : al.ref.y)}` : 'no point yet' })] })] }))] }));
}
/** Grid bubble diameter in mm: slider for quick changes, number box for an exact size (applied on Enter/blur). */
function BubbleSize() {
    const d = useApp((s) => s.gridBubble);
    const set = useApp((s) => s.setGridBubble);
    const [draft, setDraft] = useState(String(d));
    useEffect(() => setDraft(String(d)), [d]);
    return (_jsxs("div", { className: "row", title: "Grid bubble diameter (mm). The label text scales with it.", children: [_jsx("span", { children: "Grid \u00D8" }), _jsx("input", { type: "range", min: 100, max: 3000, step: 50, value: d, style: { minWidth: 0, width: 0 }, onChange: (e) => set(+e.target.value) }), _jsx("input", { type: "number", style: { width: 62, flex: 'none' }, min: 50, step: 50, value: draft, onChange: (e) => setDraft(e.target.value), onBlur: () => set(+draft), onKeyDown: (e) => e.key === 'Enter' && set(+draft) })] }));
}
function ViewControls() {
    const show = useApp((s) => s.show);
    const rot = useApp((s) => s.viewRotation);
    const ts = useApp((s) => s.textScale);
    const colorBy = useApp((s) => s.colorBy);
    const hidden = useApp((s) => s.hidden.length);
    const st = useApp.getState();
    const toggles = [
        ['sectionLabels', 'Section labels'],
        ['grids', 'Grid lines'],
        ['gridLabels', 'Grid bubbles'],
        ['gridDims', 'Grid dimensions'],
        ['ghostBelow', 'Story below (ghost)'],
        ['underlay', 'Underlay'],
        ['columns', 'Columns'],
        ['beams', 'Beams'],
        ['slabs', 'Slabs'],
        ['nodes', 'Nodes'],
        ['uniqueIds', 'Unique IDs'],
        ['loads', 'Loads (active pattern; always on in View by load values)'],
        ['sinks', 'Sink Tags'],
        ['catchFlags', 'Catch Markers'],
        ['sinkAnomaly', 'Sink Anomaly'],
        ['bathSections', 'Bath Sections'],
        ['bathZones', 'Bath Zones'],
    ];
    return (_jsxs(_Fragment, { children: [toggles.map(([k, l]) => k === 'sectionLabels' ? (_jsxs("div", { className: "beam-dirs wrap", children: [_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: show.sectionLabels, onChange: () => st.toggleShow('sectionLabels') }), " ", l] }), [['labelColumns', 'Columns'], ['labelBeams', 'Beams'], ['labelSlabs', 'Slabs']].map(([d, t]) => (_jsx("button", { className: show[d] ? 'dir wide on' : 'dir wide', "aria-pressed": show[d], title: `Show section labels on ${t.toLowerCase()}`, disabled: !show.sectionLabels, onClick: () => st.toggleShow(d), children: t }, d)))] }, k)) : k === 'sinks' ? (_jsxs("div", { className: "beam-dirs wrap", children: [_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: show.sinks, onChange: () => st.toggleShow('sinks') }), " ", l] }), [['sinkBeams', 'Beams'], ['sinkSlabs', 'Slabs']].map(([d, t]) => (_jsx("button", { className: show[d] ? 'dir wide on' : 'dir wide', "aria-pressed": show[d], title: `Show sink tags on ${t.toLowerCase()}`, disabled: !show.sinks, onClick: () => st.toggleShow(d), children: t }, d)))] }, k)) : k === 'beams' ? (_jsxs("div", { className: "beam-dirs", children: [_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: show.beams, onChange: () => st.toggleShow('beams') }), " ", l] }), ['beamsX', 'beamsY'].map((d) => (_jsx("button", { className: show[d] ? 'dir on' : 'dir', "aria-pressed": show[d], title: `Show beams running along ${d.slice(-1)}`, disabled: !show.beams, onClick: () => st.toggleShow(d), children: d.slice(-1) }, d)))] }, k)) : (_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: show[k], onChange: () => st.toggleShow(k) }), " ", l] }, k))), _jsxs("div", { className: "chips", children: [_jsx("button", { title: "Hide the selected columns, beams and slabs (H)", onClick: () => (st.selection.length ? st.hideIds(st.selection) : st.setToast('Select the elements to hide.')), children: "Hide selected" }), _jsx("button", { title: "Hide every column, beam and slab that is not selected (I)", onClick: () => (st.selection.length ? st.showOnlyIds(st.selection) : st.setToast('Select the elements to show.')), children: "Show only selected" }), _jsxs("button", { title: "Unhide everything hidden by selection (U)", disabled: !hidden, onClick: st.showAll, children: ["Show all", hidden ? ` (${hidden} hidden)` : ''] })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "View by" }), _jsx("select", { value: colorBy, onChange: (e) => st.setColorBy(e.target.value), children: COLOR_BY.map(([k, l]) => (_jsx("option", { value: k, children: l }, k))) })] }), _jsxs("div", { className: "row", style: { marginTop: 6 }, children: [_jsx("span", { children: "Text size" }), _jsx("input", { type: "range", min: 0.4, max: 3, step: 0.1, value: ts, onChange: (e) => st.setTextScale(+e.target.value) })] }), _jsx(BubbleSize, {}), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Rotate\u00B0" }), _jsx("input", { type: "number", value: rot, step: 15, onChange: (e) => st.setViewRotation(+e.target.value || 0) })] }), _jsxs("div", { className: "chips", children: [_jsxs("button", { title: "Rotate 90\u00B0 anticlockwise", onClick: () => st.setViewRotation(rot + 90), children: [_jsx(RotIcon, { ccw: true }), " 90"] }), _jsxs("button", { title: "Rotate 90\u00B0 clockwise", onClick: () => st.setViewRotation(rot - 90), children: [_jsx(RotIcon, {}), " 90"] }), _jsx("button", { title: "Align the view to the selected grid/beam", onClick: () => {
                            const m = st.model;
                            const id = st.selection[0];
                            const g = m.grids.find((x) => x.id === id) ?? m.beams.find((x) => x.id === id);
                            if (!g)
                                return st.setToast('Select a grid or beam to align the view to.');
                            const a = (Math.atan2(g.y2 - g.y1, g.x2 - g.x1) * 180) / Math.PI;
                            st.setViewRotation(-a);
                        }, children: "Align to selection" }), _jsx("button", { onClick: () => st.setViewRotation(0), children: "Reset" }), _jsx("button", { onClick: () => fitAll(), title: "F", children: "Fit" })] })] }));
}
// Circular arrow with a clear arrowhead (Feather rotate-cw/ccw, MIT); mirrored for anticlockwise.
function RotIcon({ ccw }) {
    return (_jsxs("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2.5", strokeLinecap: "round", strokeLinejoin: "round", style: { verticalAlign: '-2px', transform: ccw ? 'scaleX(-1)' : undefined }, "aria-hidden": true, children: [_jsx("polyline", { points: "23 4 23 10 17 10" }), _jsx("path", { d: "M20.49 15a9 9 0 1 1-2.12-9.36L23 10" })] }));
}
