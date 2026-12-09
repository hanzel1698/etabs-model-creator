import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useDialog, openDialog, closeDialog, useMovePick } from './dialogState';
import { bySize, sectionGroup } from './sectionGroups';
import { SelectByDialog } from './SelectByDialog';
import { PropertiesDialog } from './PropertiesDialog';
import { PlanSheetsDialog } from './PlanSheetsDialog';
import { CustomBeamsDialog } from './CustomBeamsDialog';
import { FramingPlanDialog } from './FramingPlanDialog';
import { Is875Dialog } from './Is875';
import { FrameLoadDialog, JointLoadDialog, LoadPatternsDialog, ShellLoadDialog } from './LoadDialogs';
import { StairParamsDialog, StairPushDialog, StairResultsDialog, StairSetLoadsDialog } from './StairPanel';
import { useApp, toast } from '../model/store';
import { SinkDialog, UpstandDialog } from '../bath/BathDialogs';
import { SectionsExportDialog } from '../bath/SectionsExportDialog';
import { generateGrids, lift, moveIds, oppositeLabelStart, replicate } from '../model/ops';
import { parseSpacing, fmt } from '../model/geom';
import { columnStories, levelZ, uid, storyElevations } from '../model/types';
import { useUnderlay, saveUnderlayMeta, rescaleDxf, rectOf, withStories } from '../underlay/store';
import { setTool, redrawRegion, startMovePick, endMovePick, movePicking } from '../plan/tools';
import { bridge, bridgeUrl, DEFAULT_BRIDGE } from '../etabs/bridgeClient';
import { toPayload, applyImport, importAssignments, importElements, importLoads, jointKeys } from '../etabs/mapping';
import { fitAll } from '../plan/PlanView';
import { log as sessionLog } from '../log/sessionLog';
import { modelIssues } from '../model/checks';
export function Modal({ title, children, footer, wide, hidden }) {
    // hidden keeps the dialog (and its state) mounted while the plan is used to pick a value for it
    return (_jsx("div", { className: "modal-bg", style: hidden ? { display: 'none' } : undefined, onPointerDown: (e) => e.target === e.currentTarget && closeDialog(), children: _jsxs("div", { className: 'modal' + (wide ? ' wide' : ''), onKeyDown: (e) => e.stopPropagation(), children: [_jsxs("header", { children: [title, _jsx("button", { onClick: closeDialog, children: "\u2715" })] }), _jsx("div", { className: "body", children: children }), footer && _jsx("footer", { children: footer })] }) }));
}
export function Dialogs() {
    const d = useDialog((s) => s.d);
    if (!d)
        return null;
    switch (d.kind) {
        case 'region':
            return _jsx(RegionDialog, { d: d });
        case 'regionStories':
            return _jsx(RegionStoriesDialog, { id: d.regionId });
        case 'grids':
            return _jsx(GridsDialog, {});
        case 'replicate':
            return _jsx(ReplicateDialog, {});
        case 'selectBy':
            return _jsx(SelectByDialog, {});
        case 'move':
            return _jsx(MoveDialog, {});
        case 'sections':
            return _jsx(SectionsDialog, {});
        case 'stories':
            return _jsx(StoriesDialog, {});
        case 'refPlanes':
            return _jsx(RefPlanesDialog, {});
        case 'underlay':
            return _jsx(UnderlayDialog, {});
        case 'etabs':
            return _jsx(EtabsDialog, {});
        case 'bathSink':
            return _jsx(SinkDialog, { target: d.target, ids: d.ids });
        case 'bathUpstand':
            return _jsx(UpstandDialog, { beamId: d.beamId });
        case 'planSheets':
            return _jsx(PlanSheetsDialog, {});
        case 'customBeams':
            return _jsx(CustomBeamsDialog, {});
        case 'framingPlan':
            return _jsx(FramingPlanDialog, {});
        case 'bathSectionsPdf':
            return _jsx(SectionsExportDialog, {});
        case 'loadPatterns':
            return _jsx(LoadPatternsDialog, {});
        case 'is875':
            return _jsx(Is875Dialog, {});
        case 'frameLoad':
            return _jsx(FrameLoadDialog, { edit: d.edit });
        case 'shellLoad':
            return _jsx(ShellLoadDialog, { edit: d.edit });
        case 'jointLoad':
            return _jsx(JointLoadDialog, { edit: d.edit });
        case 'stairParams':
            return _jsx(StairParamsDialog, {});
        case 'stairResults':
            return _jsx(StairResultsDialog, {});
        case 'stairPush':
            return _jsx(StairPushDialog, {});
        case 'stairSetLoads':
            return _jsx(StairSetLoadsDialog, {});
        case 'elementProps':
            return _jsx(PropertiesDialog, { id: d.id });
        default:
            return null;
    }
}
export function StoryChecks({ value, onChange }) {
    const stories = useApp((s) => s.model.stories);
    const [range, setRange] = useState('');
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "storycheck", children: [...stories].reverse().map((s) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: value.includes(s.name), onChange: (e) => onChange(e.target.checked ? [...value, s.name] : value.filter((x) => x !== s.name)) }), s.name] }, s.name))) }), _jsxs("div", { className: "row", children: [_jsx("button", { onClick: () => onChange(stories.map((s) => s.name)), children: "All" }), _jsx("button", { onClick: () => onChange([]), children: "None" }), _jsx("input", { type: "text", placeholder: "Range e.g. 3-10 (story numbers, bottom = 1)", value: range, onChange: (e) => setRange(e.target.value) }), _jsx("button", { onClick: () => {
                            const m = range.match(/^\s*(\d+)\s*[-–to]+\s*(\d+)\s*$/);
                            if (!m)
                                return;
                            const a = Math.min(+m[1], +m[2]), b = Math.max(+m[1], +m[2]);
                            onChange([...new Set([...value, ...stories.slice(a - 1, b).map((s) => s.name)])]);
                        }, children: "Add range" })] })] }));
}
// ---------------- DXF region ----------------
function RegionDialog({ d }) {
    const active = useApp((s) => s.activeStory);
    const [stories, setStories] = useState([active]);
    const save = () => {
        const u = useUnderlay.getState();
        // a story can belong to one region only
        u.set({ regions: withStories(u.regions, stories, { id: uid(), stories, rect: rectOf(d.rect.a, d.rect.b), ref: d.ref }), setupMode: false });
        saveUnderlayMeta();
        closeDialog();
        setTool('select');
        requestAnimationFrame(() => fitAll());
        toast(`Region assigned to ${stories.join(', ')}. Its reference point is now the model origin (0,0). Tick “Show whole DXF” to define more regions.`);
    };
    return (_jsxs(Modal, { title: "Assign region to stories", footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", disabled: !stories.length, onClick: save, children: "Assign" })] }), children: [_jsx("div", { className: "small muted", children: "The boxed plan will be shown on these stories, with the picked reference point placed at the model origin (0,0). Tick all typical floors that share this plan." }), _jsx(StoryChecks, { value: stories, onChange: setStories })] }));
}
/** Change which stories an existing region is shown on, keeping its box and reference point. */
function RegionStoriesDialog({ id }) {
    const reg = useUnderlay((u) => u.regions.find((r) => r.id === id));
    const [stories, setStories] = useState(reg?.stories ?? []);
    if (!reg)
        return null;
    const taken = useUnderlay.getState().regions.filter((r) => r.id !== id).flatMap((r) => r.stories.filter((s) => stories.includes(s)));
    const save = () => {
        const u = useUnderlay.getState();
        u.set({ regions: withStories(u.regions, stories, reg) });
        saveUnderlayMeta();
        closeDialog();
        toast(`Region now shown on ${stories.join(', ')}.`);
    };
    return (_jsxs(Modal, { title: "Region stories", footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", disabled: !stories.length, onClick: save, children: "Save" })] }), children: [_jsx("div", { className: "small muted", children: "The region keeps its box and reference point. A story can be in one region only, so ticking a story here takes it out of its current region." }), _jsx(StoryChecks, { value: stories, onChange: setStories }), taken.length > 0 && _jsxs("div", { className: "small muted", children: ["Moves from another region: ", taken.join(', ')] })] }));
}
// ---------------- grids ----------------
function GridsDialog() {
    const [xs, setXs] = useState('4@6000');
    const [ys, setYs] = useState('3@5000');
    const [xl, setXl] = useState('A');
    const [yl, setYl] = useState('1');
    const [ylTouched, setYlTouched] = useState(false);
    const [ext, setExt] = useState(1500);
    const [replace, setReplace] = useState(true);
    const gen = () => {
        const g = generateGrids({ xSpacing: parseSpacing(xs), ySpacing: parseSpacing(ys), x0: 0, y0: 0, xLabelStart: xl, yLabelStart: yl, extend: ext });
        useApp.getState().commit((m) => ({ ...m, grids: replace ? g : [...m.grids, ...g] }));
        closeDialog();
        requestAnimationFrame(() => fitAll());
    };
    return (_jsxs(Modal, { title: "Generate grids", footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: gen, children: "Create" })] }), children: [_jsx("div", { className: "small muted", children: "Spacings in mm, separated by commas. Use n@s for repeats, e.g. \u201C3@6000, 4500\u201D. Grid lines start at the origin." }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "X spacing" }), _jsx("input", { type: "text", value: xs, onChange: (e) => setXs(e.target.value) })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "X labels" }), _jsx("input", { type: "text", value: xl, onChange: (e) => (setXl(e.target.value), !ylTouched && e.target.value.trim() && setYl(oppositeLabelStart(e.target.value))) })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Y spacing" }), _jsx("input", { type: "text", value: ys, onChange: (e) => setYs(e.target.value) })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Y labels" }), _jsx("input", { type: "text", value: yl, onChange: (e) => (setYl(e.target.value), setYlTouched(true)) })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Overhang" }), _jsx("input", { type: "number", value: ext, onChange: (e) => setExt(+e.target.value) })] }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: replace, onChange: () => setReplace(!replace) }), " Replace existing grids"] }), _jsxs("div", { className: "small muted", children: ["X: ", parseSpacing(xs).length + 1, " lines, total ", fmt(parseSpacing(xs).reduce((a, b) => a + b, 0)), " \u00B7 Y: ", parseSpacing(ys).length + 1, " lines, total ", fmt(parseSpacing(ys).reduce((a, b) => a + b, 0))] })] }));
}
// ---------------- replicate / move ----------------
function ReplicateDialog() {
    const sel = useApp((s) => s.selection);
    const active = useApp((s) => s.activeStory);
    const [mode, setMode] = useState('stories');
    const [dxs, setDx] = useState('0');
    const [dys, setDy] = useState('0');
    const dx = +dxs || 0, dy = +dys || 0;
    const [n, setN] = useState(1);
    const [stories, setStories] = useState([]);
    const [planes, setPlanes] = useState([]);
    const refPlanes = useApp((s) => s.model.refPlanes);
    const run = () => {
        const st = useApp.getState();
        const ids = sel.filter((id) => !st.model.grids.some((g) => g.id === id));
        const zs = st.model.refPlanes.filter((r) => planes.includes(r.id)).map((r) => r.z);
        let created = [];
        st.commit((m) => {
            const r = replicate(m, ids, mode === 'linear' ? { dx, dy, n, stories: null } : { dx, dy, n: 1, stories, planes: zs });
            created = r.created;
            return r.model;
        });
        toast(`Created ${created.length} elements.`);
        closeDialog();
    };
    return (_jsxs(Modal, { title: `Replicate ${sel.length} selected`, footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: run, disabled: mode === 'stories' && !stories.length && !planes.length, children: "Replicate" })] }), children: [_jsxs("div", { className: "chips", children: [_jsx("button", { className: mode === 'stories' ? 'on' : '', onClick: () => setMode('stories'), children: "To levels (Z)" }), _jsx("button", { className: mode === 'linear' ? 'on' : '', onClick: () => setMode('linear'), children: "Linear (X / Y)" })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "dx (mm)" }), _jsx("input", { type: "number", value: dxs, onChange: (e) => setDx(e.target.value) })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "dy (mm)" }), _jsx("input", { type: "number", value: dys, onChange: (e) => setDy(e.target.value) })] }), mode === 'linear' ? (_jsxs("div", { className: "row", children: [_jsx("span", { children: "Copies" }), _jsx("input", { type: "number", min: 1, value: n, onChange: (e) => setN(Math.max(1, +e.target.value)) })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "small muted", children: ["Copies the selection (from ", active, ") onto the ticked stories and reference planes, shifted by dx/dy (usually 0). Elements that already exist are skipped."] }), _jsx(StoryChecks, { value: stories, onChange: setStories }), refPlanes.length > 0 && (_jsxs(_Fragment, { children: [_jsx("div", { className: "small muted", children: "Reference planes: copies sit off the story they lie in; a column runs from the story level below up to the plane." }), _jsx("div", { className: "storycheck", children: [...refPlanes].sort((a, b) => b.z - a.z).map((r) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: planes.includes(r.id), onChange: (e) => setPlanes(e.target.checked ? [...planes, r.id] : planes.filter((x) => x !== r.id)) }), r.name, " (", fmt(r.z), ")"] }, r.id))) })] }))] }))] }));
}
function MoveDialog() {
    const sel = useApp((s) => s.selection);
    const [dxs, setDx] = useState('0');
    const [dys, setDy] = useState('0');
    const dx = +dxs || 0, dy = +dys || 0;
    const [to, setTo] = useState('');
    const model = useApp((s) => s.model);
    const el = storyElevations(model);
    const ids = new Set(sel);
    // the selection's levels (a column's top), low → high: the lowest goes to the chosen level, the others keep their height above it
    const zs = [...new Set([...model.columns, ...model.beams, ...model.slabs].flatMap((x) => (ids.has(x.id) ? levelZ(el, x) ?? [] : [])))].sort((a, b) => a - b);
    const levels = [
        ...model.stories.map((s) => ({ key: 's:' + s.name, name: s.name, z: el[s.name].top, plane: false })),
        ...model.refPlanes.map((r) => ({ key: 'p:' + r.id, name: r.name, z: r.z, plane: true })),
    ].sort((a, b) => b.z - a.z);
    const nameAt = (z) => levels.find((l) => Math.abs(l.z - z) <= 1)?.name ?? `${fmt(z)} mm`;
    const target = levels.find((l) => l.key === to);
    const dz = target && zs.length ? target.z - zs[0] : 0;
    const choices = levels.filter((l) => !zs.length || Math.abs(l.z - zs[0]) > 1);
    const run = () => {
        const st = useApp.getState();
        if (dz) {
            const cols = new Set(st.model.columns.map((c) => c.id));
            const stuck = [...st.model.columns, ...st.model.beams, ...st.model.slabs].filter((x) => ids.has(x.id) && !lift(st.model, x, dz, cols.has(x.id)));
            if (stuck.length)
                return toast(`${stuck.length} of the selection cannot go to ${target.name} (from ${[...new Set(stuck.map((x) => x.story))].join(', ')}): a column top needs a story under it, and a joined column moves only between story levels.`);
        }
        st.commit((m) => moveIds(m, sel, dx, dy, dz));
        closeDialog();
    };
    const hidden = useMovePick((s) => !!s.done);
    // closing the dialog some other way while picking must not leave the plan in pick mode
    useEffect(() => () => void (movePicking() && endMovePick()), []);
    // pick a base point and a destination in the plan; the vector between them fills dx and dy
    const pick = () => {
        const panel = useApp.getState().panel;
        if (panel !== 'plan' && panel !== 'split')
            return toast('Switch to the plan view to pick the move.');
        startMovePick((x, y) => (setDx(String(+x.toFixed(3))), setDy(String(+y.toFixed(3)))));
    };
    return (_jsxs(Modal, { hidden: hidden, title: `Move ${sel.length} selected`, footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: run, children: "Move" })] }), children: [_jsxs("div", { className: "row", children: [_jsx("span", { children: "dx (mm)" }), _jsx("input", { type: "number", value: dxs, onChange: (e) => setDx(e.target.value) })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "dy (mm)" }), _jsx("input", { type: "number", value: dys, onChange: (e) => setDy(e.target.value) })] }), _jsx("div", { className: "row", children: _jsx("button", { onClick: pick, title: "Click a base point, then its destination; dx and dy fill from the two points (snaps to grids, columns, beam ends...)", children: "\u2316 Pick dx, dy on plan" }) }), zs.length > 0 && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "row", children: [_jsx("span", { children: "To level" }), _jsxs("select", { value: to, onChange: (e) => setTo(e.target.value), children: [_jsx("option", { value: "", children: zs.length > 1 ? 'Same levels' : `${nameAt(zs[0])} (stay)` }), _jsx("optgroup", { label: "Stories", children: choices.filter((l) => !l.plane).map((l) => _jsx("option", { value: l.key, children: l.name }, l.key)) }), choices.some((l) => l.plane) && (_jsx("optgroup", { label: "Reference planes", children: choices.filter((l) => l.plane).map((l) => _jsxs("option", { value: l.key, children: [l.name, " (", fmt(l.z), ")"] }, l.key)) }))] })] }), _jsxs("div", { className: "small muted", children: [zs.length > 1 ? `The selection spans ${nameAt(zs[0])} to ${nameAt(zs[zs.length - 1])}: ${nameAt(zs[0])} moves to the chosen level and the rest keep their height above it. ` : '', dz ? `That is ${dz > 0 ? 'up' : 'down'} ${fmt(Math.abs(dz))} mm. ` : '', target?.plane ? 'On a reference plane, elements sit off the story they lie in; a column runs from the story level below up to the plane. ' : '', "Grids stay in place vertically."] })] }))] }));
}
// ---------------- sections ----------------
function SectionsDialog() {
    const model = useApp((s) => s.model);
    const [f, setF] = useState(() => [...model.frameSections].sort(bySize));
    const [sl, setSl] = useState(model.slabSections);
    const save = () => {
        useApp.getState().commit((m) => ({ ...m, frameSections: [...f].sort(bySize), slabSections: sl }));
        closeDialog();
    };
    const drop = (s, del) => (s.fromEtabs ? _jsx("span", { className: "muted small", children: "ETABS" }) : _jsx("button", { className: "danger", onClick: del, title: "Not in ETABS", children: "\u2715" }));
    return (_jsxs(Modal, { wide: true, title: "Sections", footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: save, children: "Save" })] }), children: [_jsx("div", { className: "small muted", children: "Sections come from ETABS: define them there, then use Import from ETABS with Materials + sections ticked. A section with \u2715 is not in ETABS, so elements using it fail to push. Depth t3 / width t2 in mm." }), _jsxs("table", { className: "grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Frame section" }), _jsx("th", { children: "Shape" }), _jsx("th", { children: "t3 depth" }), _jsx("th", { children: "t2 width" }), _jsx("th", { children: "Material" }), _jsx("th", {})] }) }), _jsx("tbody", { children: ['Columns', 'Beams', 'Other'].flatMap((grp) => {
                            const rows = f.filter((s) => sectionGroup(s.name) === grp);
                            if (grp === 'Other' && !rows.length)
                                return [];
                            return [
                                _jsx("tr", { className: "group-row", children: _jsxs("td", { colSpan: 6, children: [grp, " ", _jsxs("span", { className: "muted", children: ["(", rows.length, grp === 'Columns' ? ', names starting with C' : grp === 'Beams' ? ', names starting with B' : '', ")"] })] }) }, 'h-' + grp),
                                ...rows.map((s) => (_jsxs("tr", { children: [_jsx("td", { children: s.name }), _jsx("td", { children: s.shape }), _jsx("td", { children: s.t3 }), _jsx("td", { children: s.shape === 'Circle' ? '' : s.t2 }), _jsx("td", { children: s.material }), _jsx("td", { children: drop(s, () => setF(f.filter((x) => x !== s))) })] }, s.name))),
                            ];
                        }) })] }), _jsxs("table", { className: "grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Slab section" }), _jsx("th", { children: "Thickness" }), _jsx("th", { children: "Material" }), _jsx("th", {})] }) }), _jsx("tbody", { children: sl.map((s) => (_jsxs("tr", { children: [_jsx("td", { children: s.name }), _jsx("td", { children: s.thickness }), _jsx("td", { children: s.material }), _jsx("td", { children: drop(s, () => setSl(sl.filter((x) => x !== s))) })] }, s.name))) })] })] }));
}
// ---------------- stories ----------------
function StoriesDialog() {
    const model = useApp((s) => s.model);
    const [base, setBase] = useState(model.baseElevation);
    // kept as strings so the fields can be blank until the user fills them
    const [fnd, setFnd] = useState({
        foundingDepth: model.foundation ? String(model.foundation.foundingDepth) : '',
        footingThickness: String(model.foundation?.footingThickness ?? 600),
        plinthHeight: model.foundation ? String(model.foundation.plinthHeight) : '',
    });
    const fndNums = () => {
        const n = { foundingDepth: parseFloat(fnd.foundingDepth), footingThickness: parseFloat(fnd.footingThickness), plinthHeight: parseFloat(fnd.plinthHeight) };
        return [n.foundingDepth, n.footingThickness, n.plinthHeight].every(isFinite) ? n : null;
    };
    const [rows, setRows] = useState(model.stories.map((s) => ({ ...s, orig: s.name })));
    // founding depth - footing thickness + plinth height is the ground floor level, so it gets its own
    // bottom story (footing top → GF level) under the floor-to-floor stories; a saved foundation means
    // the bottom story is that one
    const [fndRow, setFndRow] = useState(model.foundation ? model.stories[0]?.name ?? null : null);
    const setFoundation = (p) => {
        const next = { ...fnd, ...p };
        setFnd(next);
        const fd = parseFloat(next.foundingDepth), ft = parseFloat(next.footingThickness), ph = parseFloat(next.plinthHeight);
        const h = fd - ft + ph - base;
        if (![fd, ft, ph].every(isFinite) || h <= 0)
            return;
        if (fndRow && rows[0]?.orig === fndRow)
            return setRows([{ ...rows[0], height: h }, ...rows.slice(1)]);
        let name = 'GF';
        for (let n = 2; rows.some((x) => x.name === name); n++)
            name = `GF${n}`;
        const orig = `__new${uid()}`;
        setFndRow(orig);
        setRows([{ name, orig, height: h, isMaster: false, similarTo: '' }, ...rows]);
    };
    const [addN, setAddN] = useState(1);
    const [addH, setAddH] = useState(3000);
    const up = (i, p) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
    const save = () => {
        const names = rows.map((r) => r.name.trim());
        if (new Set(names).size !== names.length || names.some((n) => !n))
            return toast('Story names must be unique and not empty.');
        const rename = new Map(rows.map((r) => [r.orig, r.name.trim()]));
        const keep = new Set(rows.map((r) => r.orig));
        useApp.getState().commit((m) => {
            const fix = (arr) => arr.filter((x) => keep.has(x.story)).map((x) => ({ ...x, story: rename.get(x.story) }));
            // a joined column keeps the stories of its span that are left (still by their old names; fix renames the top)
            const span = (c) => {
                if (!c.base)
                    return c;
                const left = columnStories(m, c).filter((n) => keep.has(n));
                const { base, baseDz, ...one } = c;
                if (!left.length)
                    return one;
                const top = left[left.length - 1];
                const bd = left[0] === base && baseDz ? { baseDz } : {}; // the bottom offset belongs to the base story
                return left.length > 1 ? { ...one, ...bd, story: top, base: rename.get(left[0]) } : { ...one, ...(top === base ? bd : {}), story: top };
            };
            return {
                ...m,
                baseElevation: base,
                foundation: fndNums() ?? m.foundation,
                stories: rows.map(({ orig, ...s }) => ({ ...s, name: s.name.trim(), similarTo: s.similarTo ? rename.get(s.similarTo) ?? '' : '' })),
                columns: fix(m.columns.map(span)),
                beams: fix(m.beams),
                slabs: fix(m.slabs),
                jointLoads: fix(m.jointLoads),
            };
        });
        const st = useApp.getState();
        if (!st.model.stories.some((s) => s.name === st.activeStory))
            st.setActiveStory(st.model.stories[0]?.name ?? '');
        closeDialog();
    };
    const el = storyElevations({ ...model, baseElevation: base, stories: rows });
    const gf = fndNums();
    const display = rows.map((r, i) => ({ r, i })).reverse();
    /** Insert a new story at `index` (rows are bottom → top), with the given height. Stories above move up. */
    const insertAt = (index, height) => {
        let n = rows.length + 1;
        while (rows.some((x) => x.name === `Story${n}`))
            n++;
        const master = rows.find((x) => x.isMaster)?.orig ?? '';
        const row = { name: `Story${n}`, orig: `__new${uid()}`, height, isMaster: false, similarTo: master };
        setRows([...rows.slice(0, index), row, ...rows.slice(index)]);
    };
    return (_jsxs(Modal, { wide: true, title: "Stories", footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: save, children: "Save" })] }), children: [_jsx("div", { className: "small muted", children: "Top story first. \u201C+ above / + below\u201D inserts a story of the same height next to that one; the stories above it move up. Deleting a story deletes its elements. Renames carry through to elements." }), _jsxs("table", { className: "grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Name" }), _jsx("th", { children: "Height" }), _jsx("th", { children: "Elevation" }), _jsx("th", { children: "Master" }), _jsx("th", { children: "Similar to" }), _jsx("th", { children: "Insert" }), _jsx("th", {})] }) }), _jsx("tbody", { children: display.map(({ r, i }) => (_jsxs("tr", { children: [_jsx("td", { children: _jsx("input", { type: "text", value: r.name, onChange: (e) => up(i, { name: e.target.value }) }) }), _jsx("td", { children: _jsx("input", { type: "number", value: r.height, onChange: (e) => up(i, { height: +e.target.value }) }) }), _jsx("td", { className: "muted", children: fmt(el[r.name]?.top ?? 0) }), _jsx("td", { children: _jsx("input", { type: "checkbox", checked: r.isMaster, onChange: (e) => up(i, { isMaster: e.target.checked, similarTo: e.target.checked ? '' : r.similarTo }) }) }), _jsx("td", { children: _jsxs("select", { value: r.similarTo, disabled: r.isMaster, onChange: (e) => up(i, { similarTo: e.target.value }), children: [_jsx("option", { value: "", children: "None" }), rows.filter((x) => x.isMaster && x !== r).map((x) => _jsx("option", { value: x.orig, children: x.name }, x.orig))] }) }), _jsxs("td", { style: { whiteSpace: 'nowrap' }, children: [_jsx("button", { title: `Insert a story above ${r.name}`, onClick: () => insertAt(i + 1, r.height), children: "+ above" }), ' ', _jsx("button", { title: `Insert a story below ${r.name}`, onClick: () => insertAt(i, r.height), children: "+ below" })] }), _jsx("td", { children: _jsx("button", { className: "danger", disabled: rows.length < 2, onClick: () => setRows(rows.filter((_, j) => j !== i)), children: "\u2715" }) })] }, r.orig))) })] }), _jsxs("div", { className: "section", children: [_jsx("h4", { children: "Ground floor elevation" }), _jsxs("div", { className: "row small", children: [_jsx("span", { style: { width: 110 }, children: "Founding depth" }), _jsx("input", { type: "number", placeholder: "e.g. 1500", value: fnd.foundingDepth, onChange: (e) => setFoundation({ foundingDepth: e.target.value }) }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: "mm" })] }), _jsxs("div", { className: "row small", children: [_jsx("span", { style: { width: 110 }, children: "Footing thickness" }), _jsx("input", { type: "number", value: fnd.footingThickness, onChange: (e) => setFoundation({ footingThickness: e.target.value }) }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: "mm" })] }), _jsxs("div", { className: "row small", children: [_jsx("span", { style: { width: 110 }, children: "Plinth height" }), _jsx("input", { type: "number", placeholder: "e.g. 500", value: fnd.plinthHeight, onChange: (e) => setFoundation({ plinthHeight: e.target.value }) }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: "mm" })] }), _jsxs("div", { className: "row small", children: [_jsx("span", { style: { width: 110 }, children: "Base elev." }), _jsx("input", { type: "number", value: base, onChange: (e) => setBase(+e.target.value) }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: "mm" })] }), _jsxs("div", { className: "small muted", children: ["Ground floor level = founding depth \u2212 footing thickness + plinth height", gf ? ` = ${fmt(gf.foundingDepth - gf.footingThickness + gf.plinthHeight)}` : '', ". Filling these adds a bottom story from the footing top up to ground floor level; your floor-to-floor stories sit above it. Base elev. defaults to 0."] })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Add" }), _jsx("input", { type: "number", min: 1, value: addN, onChange: (e) => setAddN(Math.max(1, +e.target.value)) }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: "stories of" }), _jsx("input", { type: "number", value: addH, onChange: (e) => setAddH(+e.target.value) }), _jsx("button", { onClick: () => {
                            const out = [...rows];
                            const master = out.find((x) => x.isMaster)?.orig ?? '';
                            for (let k = 0; k < addN; k++) {
                                let i = out.length + 1;
                                while (out.some((x) => x.name === `Story${i}`))
                                    i++;
                                out.push({ name: `Story${i}`, orig: `__new${uid()}`, height: addH, isMaster: false, similarTo: master });
                            }
                            setRows(out);
                        }, children: "on top" })] })] }));
}
// ---------------- reference planes ----------------
/** Where an elevation sits relative to the stories, e.g. "Story2 + 1500" or "below base". */
export function levelOf(m, z) {
    const el = storyElevations(m);
    let at = 'Base', zAt = m.baseElevation;
    for (const s of m.stories)
        if (el[s.name].top <= z + 1e-6)
            (at = s.name), (zAt = el[s.name].top);
    if (z < m.baseElevation - 1e-6)
        return `Base − ${fmt(m.baseElevation - z)}`;
    return Math.abs(z - zAt) < 1e-6 ? `at ${at}` : `${at} + ${fmt(z - zAt)}`;
}
function RefPlanesDialog() {
    const model = useApp((s) => s.model);
    const [rows, setRows] = useState(model.refPlanes);
    const el = storyElevations(model);
    const [from, setFrom] = useState(model.stories[0]?.name ?? 'Base');
    const [offset, setOffset] = useState(1500);
    const up = (i, p) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
    const nextName = () => {
        let n = rows.length + 1;
        while (rows.some((r) => r.name === `RP${n}`))
            n++;
        return `RP${n}`;
    };
    const add = () => {
        const z = (from === 'Base' ? model.baseElevation : el[from]?.top ?? model.baseElevation) + offset;
        setRows([...rows, { id: uid(), name: nextName(), z }].sort((a, b) => a.z - b.z));
    };
    const save = () => {
        const names = rows.map((r) => r.name.trim());
        if (new Set(names).size !== names.length || names.some((n) => !n))
            return toast('Reference plane names must be unique and not empty.');
        const zs = rows.map((r) => r.z);
        if (zs.some((z) => !isFinite(z)))
            return toast('Every reference plane needs an elevation.');
        if (new Set(zs).size !== zs.length)
            return toast('Two reference planes are at the same elevation.');
        useApp.getState().commit((m) => ({ ...m, refPlanes: rows.map((r) => ({ ...r, name: r.name.trim() })).sort((a, b) => a.z - b.z) }));
        closeDialog();
    };
    const display = [...rows.map((r, i) => ({ r, i }))].sort((a, b) => b.r.z - a.r.z);
    return (_jsxs(Modal, { title: "Reference planes", footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", onClick: save, children: "Save" })] }), children: [_jsx("div", { className: "small muted", children: "Horizontal planes at a given elevation, between or beyond the story levels (e.g. a landing or a mezzanine). They are pushed to ETABS as reference planes (Grid Definitions - Reference Planes), where you can draw and snap on them. Highest first." }), _jsxs("table", { className: "grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Name" }), _jsx("th", { children: "Elevation (Z)" }), _jsx("th", { children: "Level" }), _jsx("th", {})] }) }), _jsxs("tbody", { children: [display.map(({ r, i }) => (_jsxs("tr", { children: [_jsx("td", { children: _jsx("input", { type: "text", value: r.name, onChange: (e) => up(i, { name: e.target.value }) }) }), _jsx("td", { children: _jsx("input", { type: "number", value: r.z, onChange: (e) => up(i, { z: e.target.valueAsNumber }) }) }), _jsx("td", { className: "muted", children: isFinite(r.z) ? levelOf(model, r.z) : '' }), _jsx("td", { children: _jsx("button", { className: "danger", onClick: () => setRows(rows.filter((_, j) => j !== i)), children: "\u2715" }) })] }, r.id))), !rows.length && (_jsx("tr", { children: _jsx("td", { colSpan: 4, className: "muted small", children: "No reference planes yet." }) }))] })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Add at" }), _jsxs("select", { value: from, onChange: (e) => setFrom(e.target.value), children: [_jsxs("option", { value: "Base", children: ["Base (", fmt(model.baseElevation), ")"] }), [...model.stories].reverse().map((s) => _jsxs("option", { value: s.name, children: [s.name, " (", fmt(el[s.name].top), ")"] }, s.name))] }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: "+" }), _jsx("input", { type: "number", value: offset, onChange: (e) => setOffset(+e.target.value) }), _jsx("span", { className: "muted", style: { width: 'auto' }, children: "mm" }), _jsx("button", { onClick: add, children: "Add" })] })] }));
}
// ---------------- underlay setup ----------------
function UnderlayDialog() {
    const u = useUnderlay();
    const stories = useApp((s) => s.model.stories);
    const setLayers = (visible) => {
        const layers = u.dxf.layers.map((l, i) => ({ ...l, visible: visible(l, i) }));
        u.set({ dxf: { ...u.dxf, layers }, hiddenLayers: layers.filter((l) => !l.visible).map((l) => l.name) });
        saveUnderlayMeta();
    };
    if (u.kind === 'dxf' && u.dxf)
        return (_jsxs(Modal, { title: "DXF underlay", footer: _jsx("button", { className: "primary", onClick: closeDialog, children: "Done" }), children: [_jsxs("div", { className: "row", children: [_jsx("span", { children: "Units" }), _jsxs("select", { value: u.dxfScale, onChange: (e) => rescaleDxf(+e.target.value), children: [_jsx("option", { value: 1, children: "mm (\u00D71)" }), _jsx("option", { value: 10, children: "cm (\u00D710)" }), _jsx("option", { value: 1000, children: "m (\u00D71000)" }), _jsx("option", { value: 25.4, children: "inch (\u00D725.4)" }), _jsx("option", { value: 304.8, children: "feet (\u00D7304.8)" }), ![1, 10, 1000, 25.4, 304.8].includes(u.dxfScale) && _jsxs("option", { value: u.dxfScale, children: ["calibrated (\u00D7", fmt(u.dxfScale, 4), ")"] })] }), _jsx("button", { onClick: () => (closeDialog(), setTool('calibrate')), title: "Click two ends of a known line, then type its real length in mm", children: "Calibrate\u2026" })] }), _jsxs("div", { className: "small muted", children: ["Drawing size: ", fmt((u.dxf.bbox.maxX - u.dxf.bbox.minX) / 1000, 1), " m \u00D7 ", fmt((u.dxf.bbox.maxY - u.dxf.bbox.minY) / 1000, 1), " m \u00B7 ", u.dxf.segs.length, " segments. Check the measured sizes look right."] }), _jsxs("div", { className: "row small", children: [_jsx("b", { style: { flex: 1 }, children: "Layers" }), _jsx("button", { onClick: () => setLayers(() => true), title: "Show every layer", children: "Select all" }), _jsx("button", { onClick: () => setLayers(() => false), title: "Hide every layer", children: "Select none" }), _jsx("button", { onClick: () => setLayers((l) => !l.visible), title: "Show the hidden layers and hide the shown ones", children: "Select inverse" })] }), _jsx("div", { className: "layerlist", children: u.dxf.layers.map((l, i) => (_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: l.visible, onChange: () => setLayers((x, j) => (j === i ? !x.visible : x.visible)) }), l.name] }, l.name))) }), _jsxs("div", { className: "small", children: [_jsx("b", { children: "Story regions" }), " (", u.regions.length, ")"] }), u.regions.map((r) => (_jsxs("div", { className: "row small", children: [_jsx("span", { style: { width: 'auto', flex: 1 }, children: r.stories.join(', ') }), _jsx("button", { onClick: () => openDialog({ kind: 'regionStories', regionId: r.id }), title: "Change which stories use this region", children: "Stories\u2026" }), _jsx("button", { onClick: () => (closeDialog(), redrawRegion(r.id)), title: "Pick a new box and reference point, keeping its stories", children: "Redraw" }), _jsx("button", { className: "danger", onClick: () => (u.set({ regions: u.regions.filter((x) => x.id !== r.id) }), saveUnderlayMeta()), children: "\u2715" })] }, r.id))), _jsxs("div", { className: "small muted", children: ["All plans are in one model space: use ", _jsx("b", { children: "Define story region" }), " to box each story's plan and click its reference point (e.g. the A/1 grid intersection). The point maps to the model origin, so every story lines up."] }), _jsx("div", { className: "chips", children: _jsx("button", { className: "primary", onClick: () => (closeDialog(), setTool('region')), children: "Define story region" }) })] }));
    if (u.kind === 'pdf')
        return (_jsxs(Modal, { title: "PDF underlay", footer: _jsx("button", { className: "primary", onClick: closeDialog, children: "Done" }), children: [_jsxs("div", { className: "small muted", children: [u.pdfPages, " page(s). Assign a page to each story, then on each story use ", _jsx("b", { children: "Calibrate + origin" }), ": click two points of a known distance, type it, then click the reference point (e.g. grid A/1)."] }), _jsxs("table", { className: "grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Story" }), _jsx("th", { children: "Page" }), _jsx("th", { children: "mm / pt" })] }) }), _jsx("tbody", { children: [...stories].reverse().map((s) => {
                                const sh = u.sheets.find((x) => x.story === s.name);
                                return (_jsxs("tr", { children: [_jsx("td", { children: s.name }), _jsx("td", { children: _jsxs("select", { value: sh?.page ?? 0, onChange: (e) => {
                                                    const page = +e.target.value;
                                                    const others = u.sheets.filter((x) => x.story !== s.name);
                                                    const copy = u.sheets.find((x) => x.page === page);
                                                    u.set({ sheets: page ? [...others, { story: s.name, page, s: copy?.s ?? sh?.s ?? 35.2778, ref: copy?.ref ?? sh?.ref ?? { x: 0, y: 0 } }] : others });
                                                    saveUnderlayMeta();
                                                }, children: [_jsx("option", { value: 0, children: "\u2014" }), Array.from({ length: u.pdfPages }, (_, i) => _jsxs("option", { value: i + 1, children: ["Page ", i + 1] }, i))] }) }), _jsx("td", { className: "muted", children: sh ? fmt(sh.s, 3) : '' })] }, s.name));
                            }) })] })] }));
    return null;
}
// ---------------- ETABS ----------------
function EtabsDialog() {
    const [status, setStatus] = useState(null);
    const [busy, setBusy] = useState('');
    const [log, setLog] = useState([]);
    const [url, setUrl] = useState(bridgeUrl());
    const [imp, setImp] = useState({ sections: true, assignments: true, stories: true, grids: true, refPlanes: true, patterns: true, loads: false, elements: true });
    const [push, setPush] = useState({ updateStories: false, pushGrids: false, pushRefPlanes: false, supports: 'none', loads: true });
    const [unowned, setUnowned] = useState([]);
    const [picked, setPicked] = useState(new Set());
    const model = useApp((s) => s.model);
    const add = (...l) => {
        l.forEach((x) => sessionLog('etabs', x, x.startsWith('✖') ? 'error' : x.startsWith('⚠') ? 'warn' : 'info'));
        setLog((x) => [...x, ...l]);
    };
    const run = async (label, fn) => {
        setBusy(label);
        try {
            await fn();
        }
        catch (e) {
            add('✖ ' + e.message);
        }
        finally {
            setBusy('');
        }
    };
    const check = () => run('Connecting…', async () => {
        const s = await bridge.status();
        setStatus(s);
        add(s.attached ? `✔ Attached: ${s.model || '(unsaved model)'}` : `Bridge running, ETABS not attached: ${s.message}`);
    });
    useEffect(() => {
        check();
    }, []);
    const doImport = () => run('Importing…', async () => {
        const r = await bridge.import();
        let el = null;
        let reassigned = 0;
        let reloaded = 0;
        useApp.getState().commit((m) => {
            let out = applyImport(m, r, imp);
            if (imp.assignments)
                ({ model: out, updated: reassigned } = importAssignments(out, r));
            if (imp.loads)
                ({ model: out, updated: reloaded } = importLoads(out, r)); // after the patterns, so new ones count
            if (!imp.elements)
                return out;
            el = importElements(out, r);
            return el.model;
        });
        const st = useApp.getState();
        if (!st.model.stories.some((s) => s.name === st.activeStory))
            st.setActiveStory(st.model.stories[0]?.name ?? '');
        const e = el;
        const names = (ws) => (ws ? ` — ${ws.slice(0, 20).join(', ')}${ws.length > 20 ? `, … ${ws.length - 20} more` : ''}` : '');
        const skipped = e ? Object.entries(e.skipped).map(([why, n]) => `${n} skipped: ${why}${names(e.which[why])}`) : [];
        // report only the ticked categories; the bridge always reads everything
        const parts = [
            imp.stories && `${r.stories.length} stories`,
            imp.grids && `${r.grids.length} grids`,
            imp.refPlanes && `${r.refPlanes?.length ?? 0} reference planes`,
            imp.sections && `${r.materials.length} materials, ${r.frameSections.length} frame + ${r.slabSections.length} slab sections`,
            imp.patterns && `${r.patterns?.length ?? 0} load patterns`,
            imp.assignments && `${reassigned} section assignments changed`,
            imp.loads && `loads changed on ${reloaded} elements`,
            e && `${e.columns} columns, ${e.beams} beams, ${e.slabs} slabs`,
        ].filter(Boolean);
        add(parts.length ? `✔ Imported ${parts.join(', ')}` : '⚠ Nothing ticked to import', ...skipped, ...(imp.refPlanes && !r.refPlanes ? ['⚠ The bridge is an older version that does not send reference planes. Restart python bridge/bridge.py and import again.'] : []), ...((imp.elements || imp.loads) && !r.frames ? ['⚠ The bridge is an older version that does not send columns, beams or slabs. Restart python bridge/bridge.py and import again.'] : []), ...r.warnings.map((w) => '⚠ ' + w));
        requestAnimationFrame(() => fitAll());
    });
    const doPush = () => run('Pushing…', async () => {
        const sent = useApp.getState().model;
        const p = toPayload(sent, push);
        add(`→ Pushing ${p.frames.length} frames, ${p.areas.length} slabs, ${p.deleteGuids.length} deletions${p.loads ? ', loads' : ''}…`);
        const r = await bridge.push(p);
        useApp.getState().commit((m) => ({ ...m, pushedIds: r.pushedGuids, ...(p.loads ? { pushedJointKeys: jointKeys(sent) } : {}) }), { main: true }); // bookkeeping, must land even inside a stair
        const ld = r.loads ? `; loads rewritten on ${r.loads.frames} frames, ${r.loads.areas} slabs, ${r.loads.joints} joints (${r.loads.unchanged} unchanged)` : '';
        add(`✔ added ${r.added}, updated ${r.updated}, unchanged ${r.unchanged}, deleted ${r.deleted}, failed ${r.failed}` + (r.restrained !== undefined ? `, ${r.restrained} base joints ${p.supports}` : '') + ld, ...r.log);
    });
    const doVerify = () => run('Verifying…', async () => {
        const r = await bridge.verify(toPayload(useApp.getState().model, push));
        add((r.ok ? '✔ ' : '⚠ ') + r.log[0], ...r.log.slice(1, 40));
        if (r.unowned.length)
            add(`${r.unowned.length} object${r.unowned.length === 1 ? '' : 's'} in ETABS that no app element owns - listed below`);
        setUnowned(r.unowned);
        setPicked(new Set());
    });
    const doRemove = () => {
        const list = unowned.filter((u) => picked.has(unownedKey(u)));
        if (!list.length || !confirm(`Delete ${list.length} object${list.length === 1 ? '' : 's'} from ETABS? This can't be undone from the app.`))
            return;
        run('Deleting…', async () => {
            const p = toPayload(useApp.getState().model, push);
            const r = await bridge.remove({
                frames: list.filter((u) => u.obj === 'frame').map((u) => u.name),
                areas: list.filter((u) => u.obj === 'area').map((u) => u.name),
                keepGuids: [...p.frames.map((f) => f.guid), ...p.areas.map((a) => a.guid)],
            });
            add(`✔ Deleted ${r.deleted} object${r.deleted === 1 ? '' : 's'} from ETABS: ${list.map(describeUnowned).join('; ')}`, ...r.log);
            setUnowned((u) => u.filter((x) => !picked.has(unownedKey(x))));
            setPicked(new Set());
        });
    };
    const togglePick = (k) => setPicked((s) => {
        const n = new Set(s);
        n.has(k) ? n.delete(k) : n.add(k);
        return n;
    });
    const issues = modelIssues(model).filter((i) => i.kind !== 'section');
    const missingSec = [...new Set([...model.columns, ...model.beams].map((x) => x.section))].filter((n) => !model.frameSections.some((s) => s.name === n));
    return (_jsxs(Modal, { wide: true, title: "ETABS link", children: [_jsxs("div", { className: "row", children: [_jsx("span", { className: 'dot ' + (status?.attached ? 'ok' : ''), style: { width: 8 } }), _jsx("span", { style: { width: 'auto', flex: 1 }, children: status?.attached ? `Attached: ${status.model || 'unsaved model'}` : 'Not attached' }), _jsx("input", { type: "text", value: url, onChange: (e) => setUrl(e.target.value), style: { maxWidth: 220 } }), _jsx("button", { onClick: () => {
                            try {
                                localStorage.setItem('bridgeUrl', url || DEFAULT_BRIDGE);
                            }
                            catch { }
                            check();
                        }, children: "Connect" })] }), _jsxs("div", { className: "small muted", children: ["Run the bridge on this PC: ", _jsx("code", { children: "python bridge/bridge.py" }), ", with ETABS 22 open. Lengths are sent in mm; the bridge switches ETABS to kN-mm while it works and restores your units."] }), _jsxs("div", { className: "section", children: [_jsx("h4", { children: "Import from ETABS" }), _jsxs("div", { className: "chips", children: [['sections', 'assignments', 'stories', 'grids', 'refPlanes', 'patterns', 'loads', 'elements'].map((k) => (_jsxs("label", { className: "small", title: k === 'assignments' ? 'Columns, beams and slabs already in the app (matched by ETABS GUID) take the section ETABS assigns them.' : k === 'loads' ? 'Columns, beams and slabs already in the app (matched by ETABS GUID) take the frame and slab loads ETABS has on them. In the app’s patterns, ETABS’ loads replace the app’s, including loads not pushed yet. Joint loads are not read.' : k === 'elements' ? 'Columns, beams and slabs on the story levels, with their frame and slab loads in the app’s patterns. They are then managed by the app: pushes update them and deleting them here deletes them in ETABS.' : undefined, children: [_jsx("input", { type: "checkbox", checked: imp[k], onChange: () => setImp({ ...imp, [k]: !imp[k] }) }), ' ', k === 'sections' ? 'Materials + sections' : k === 'assignments' ? 'Section assignments' : k === 'refPlanes' ? 'Reference planes' : k === 'patterns' ? 'Load patterns' : k === 'loads' ? 'Load assignments' : k === 'elements' ? 'Columns, beams, slabs' : k[0].toUpperCase() + k.slice(1)] }, k))), _jsx("button", { onClick: doImport, disabled: !!busy, children: "Import" })] })] }), _jsxs("div", { className: "section", children: [_jsx("h4", { children: "Push to ETABS" }), _jsxs("div", { className: "small muted", style: { marginBottom: 6 }, children: [model.columns.length, " columns, ", model.beams.length, " beams, ", model.slabs.length, " slabs. Elements are matched by GUID: re-pushing updates them in place; deleting in the app deletes them in ETABS. Objects drawn in ETABS are not touched."] }), issues.length > 0 && (_jsxs("div", { className: "small", style: { color: 'var(--accent2)' }, children: ["\u26A0 Model check: ", issues.length, " warning", issues.length === 1 ? '' : 's', " (", [...new Set(issues.map((i) => i.kind))].join(', '), "). Duplicates and overlaps are pushed as they are; see Model check in the right panel."] })), missingSec.length > 0 && _jsxs("div", { className: "small", style: { color: 'var(--danger)' }, children: ["Undefined sections used: ", missingSec.join(', ')] }), _jsxs("div", { className: "chips", children: [_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: push.updateStories, onChange: () => setPush({ ...push, updateStories: !push.updateStories }) }), " Replace ETABS stories"] }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: push.pushGrids, onChange: () => setPush({ ...push, pushGrids: !push.pushGrids }) }), " Replace grids"] }), _jsxs("label", { className: "small", title: `Replace the reference planes of the grid system in ETABS with the app's ${model.refPlanes.length}`, children: [_jsx("input", { type: "checkbox", checked: push.pushRefPlanes, onChange: () => setPush({ ...push, pushRefPlanes: !push.pushRefPlanes }) }), " Replace reference planes"] }), _jsxs("label", { className: "small", title: "Write the frame, slab and joint loads (patterns must already exist in ETABS). In the app's patterns, the app's loads replace what ETABS has on the app's elements.", children: [_jsx("input", { type: "checkbox", checked: push.loads, onChange: () => setPush({ ...push, loads: !push.loads }) }), " Loads"] }), _jsxs("label", { className: "small", style: { marginLeft: 12 }, title: "Restraint assigned to the bottom joint of every column at the base elevation", children: ["Supports", _jsxs("select", { value: push.supports, onChange: (e) => setPush({ ...push, supports: e.target.value }), children: [_jsx("option", { value: "fixed", children: "Fixed" }), _jsx("option", { value: "pinned", children: "Pinned" }), _jsx("option", { value: "none", children: "None (leave as is)" })] })] }), _jsx("button", { className: "primary", onClick: doPush, disabled: !!busy || missingSec.length > 0, children: "Push" }), _jsx("button", { onClick: doVerify, disabled: !!busy, children: "Verify" })] })] }), unowned.length > 0 && (_jsxs("div", { className: "section", children: [_jsxs("h4", { children: ["In ETABS but not in the app (", unowned.length, ")"] }), _jsx("div", { className: "small muted", style: { marginBottom: 6 }, children: "Objects no app element owns: drawn in ETABS, or left behind by an undone push or an older project file. Tick the ones to delete." }), _jsxs("div", { className: "chips", children: [_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: picked.size === unowned.length, onChange: () => setPicked(picked.size === unowned.length ? new Set() : new Set(unowned.map(unownedKey))) }), ' ', "All"] }), _jsxs("button", { className: "danger", onClick: doRemove, disabled: !!busy || picked.size === 0, children: ["Delete ", picked.size || '', " from ETABS"] })] }), _jsx("div", { style: { maxHeight: 180, overflowY: 'auto' }, children: unowned.map((u) => (_jsxs("label", { className: "small", style: { display: 'block' }, children: [_jsx("input", { type: "checkbox", checked: picked.has(unownedKey(u)), onChange: () => togglePick(unownedKey(u)) }), " ", describeUnowned(u)] }, unownedKey(u)))) })] })), busy && _jsx("div", { className: "small", style: { color: 'var(--accent2)' }, children: busy }), _jsx("div", { className: "log", children: log.join('\n') || '—' })] }));
}
const unownedKey = (u) => `${u.obj}:${u.name}`;
function describeUnowned(u) {
    const xy = (p) => `(${fmt(p.x, 0)}, ${fmt(p.y, 0)})`;
    const where = u.obj === 'frame'
        ? u.kind === 'column'
            ? `at ${xy(u.pts[0])}`
            : `${xy(u.pts[0])} - ${xy(u.pts[1])}`
        : `${u.pts.length} corners around ${xy({ x: u.pts.reduce((s, p) => s + p.x, 0) / u.pts.length, y: u.pts.reduce((s, p) => s + p.y, 0) / u.pts.length })}`;
    return `${u.kind} ${u.name}, ${u.story || '?'} ${u.section} ${where}`;
}
