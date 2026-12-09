import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { useApp, COLOR_BY } from '../model/store';
import { setTool } from '../plan/tools';
import { zoneActions } from '../bath/zones';
import { fitAll } from '../plan/PlanView';
import { downloadProject, saveProjectAs, setWorkingFolder, workingFolderName } from '../model/persist';
import { deleteIds } from '../model/ops';
import { toggleLog, useLog } from '../log/sessionLog';
import { openDialog } from './dialogState';
import { activePattern, useLoadTargets } from './LoadDialogs';
import { designModel } from '../model/store';
import { autoSpans } from '../stair/stair';
import { commitStair } from '../stair/regions';
import { downloadCsv, reportRange } from './StairPanel';
import { exportView } from '../export/viewPng';
export const TOOLS = [
    { t: 'select', label: 'Select', key: 'V' },
    { t: 'grid', label: 'Grid', key: 'G' },
    { t: 'column', label: 'Column', key: 'C' },
    { t: 'beam', label: 'Beam', key: 'B' },
    { t: 'beamOffset', label: 'Offset beam', key: 'O' },
    { t: 'slab', label: 'Slab (bay)', key: 'S' },
    { t: 'slabDraw', label: 'Draw slab', key: 'P' },
];
/** Drawing tools while a stair is open (the building tools are read-only there). */
export const STAIR_TOOLS = [
    { t: 'select', label: 'Select', key: 'V' },
    { t: 'flight', label: 'Flight', key: 'W' },
    { t: 'landing', label: 'Landing', key: 'L' },
    { t: 'span', label: 'Span', key: 'N' },
];
export const MEASURE = [
    { t: 'measure', label: 'Distance', key: 'M' },
    { t: 'angle', label: 'Angle', key: 'A' },
    { t: 'area', label: 'Area', key: 'R' },
    { t: 'panel', label: 'Panel Size & Type', key: 'T' },
    { t: 'section', label: 'Cut section', key: 'X' },
];
const Check = () => (_jsx("svg", { viewBox: "0 0 12 12", width: "12", height: "12", "aria-hidden": true, children: _jsx("path", { d: "M2.5 6.2 5 8.6 9.6 3.6", fill: "none", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round", strokeLinejoin: "round" }) }));
const Chevron = () => (_jsx("svg", { viewBox: "0 0 12 12", width: "10", height: "10", "aria-hidden": true, children: _jsx("path", { d: "M4.5 2.5 8 6l-3.5 3.5", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round" }) }));
const live = (items) => items.map((x, i) => (x !== 'sep' && !x.disabled ? i : -1)).filter((i) => i >= 0);
const step = (items, from, d) => {
    const ok = live(items);
    if (!ok.length)
        return -1;
    const at = ok.indexOf(from);
    return at < 0 ? ok[d > 0 ? 0 : ok.length - 1] : ok[(at + d + ok.length) % ok.length];
};
/** Desktop-style menu bar: click to open, hover to switch, arrows/Enter/Esc while open. */
function MenuBar({ menus }) {
    const [open, setOpen] = useState(null);
    const [hi, setHi] = useState(-1);
    const [sub, setSub] = useState(null);
    const ref = useRef(null);
    const state = useRef({ open, hi, sub, menus });
    state.current = { open, hi, sub, menus };
    const close = () => (setOpen(null), setHi(-1), setSub(null));
    const show = (i, h = -1) => (setOpen(i), setHi(h), setSub(null));
    const run = (e) => {
        if (e.disabled || !e.run)
            return;
        close();
        e.run();
    };
    useEffect(() => {
        if (open === null)
            return;
        const down = (e) => !ref.current?.contains(e.target) && close();
        // capture phase on window runs before the app's global shortcuts, so keys stay inside the open menu
        const key = (e) => {
            const { open, hi, sub, menus } = state.current;
            if (open === null)
                return;
            e.preventDefault();
            e.stopPropagation();
            const items = menus[open].items;
            const cur = items[hi];
            const subItems = sub && items[sub.at].sub;
            if (e.key === 'Escape')
                return sub ? setSub(null) : close();
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                const d = e.key === 'ArrowDown' ? 1 : -1;
                return sub ? setSub({ ...sub, hi: step(subItems, sub.hi, d) }) : setHi(step(items, hi, d));
            }
            if (e.key === 'ArrowRight') {
                if (!sub && cur && cur !== 'sep' && cur.sub && !cur.disabled)
                    return setSub({ at: hi, hi: step(cur.sub, -1, 1) });
                return show((open + 1) % menus.length, step(menus[(open + 1) % menus.length].items, -1, 1));
            }
            if (e.key === 'ArrowLeft') {
                if (sub)
                    return setSub(null);
                const j = (open - 1 + menus.length) % menus.length;
                return show(j, step(menus[j].items, -1, 1));
            }
            if (e.key === 'Enter' || e.key === ' ') {
                const target = sub ? subItems[sub.hi] : cur;
                if (!target || target === 'sep')
                    return;
                if (!sub && target.sub)
                    return setSub({ at: hi, hi: step(target.sub, -1, 1) });
                return run(target);
            }
        };
        window.addEventListener('mousedown', down);
        window.addEventListener('keydown', key, true);
        return () => (window.removeEventListener('mousedown', down), window.removeEventListener('keydown', key, true));
    }, [open === null]);
    const list = (items, h, onHover, nested) => (_jsx("div", { className: 'menu' + (nested ? ' nested' : ''), role: "menu", children: items.map((x, i) => x === 'sep' ? (_jsx("div", { className: "menu-sep", role: "separator" }, i)) : (_jsxs("div", { role: x.checked !== undefined ? 'menuitemradio' : 'menuitem', "aria-checked": x.checked, "aria-disabled": x.disabled || undefined, "aria-haspopup": x.sub ? 'menu' : undefined, className: 'menu-item' + (i === h ? ' hi' : '') + (x.disabled ? ' off' : ''), title: x.title, onMouseEnter: () => onHover(i), onClick: (e) => (e.stopPropagation(), x.sub ? !x.disabled && setSub({ at: i, hi: -1 }) : run(x)), children: [_jsx("span", { className: "menu-check", children: x.checked && _jsx(Check, {}) }), _jsx("span", { children: x.label }), _jsx("span", { className: "menu-kbd", children: x.sub ? _jsx(Chevron, {}) : x.kbd }), !nested && x.sub && sub?.at === i && list(x.sub, sub.hi, (j) => setSub({ at: i, hi: j }), true)] }, i))) }));
    return (_jsxs("div", { className: "menubar", ref: ref, role: "menubar", children: [_jsx("span", { className: "brand", children: "ETABS Model Creator" }), menus.map((m, i) => (_jsxs("div", { className: "menu-root", children: [_jsx("button", { className: 'menu-top' + (open === i ? ' open' : ''), "aria-haspopup": "menu", "aria-expanded": open === i, onMouseDown: (e) => (e.preventDefault(), open === i ? close() : show(i)), onMouseEnter: () => open !== null && open !== i && show(i), children: m.label }), open === i &&
                        list(m.items, hi, (j) => {
                            setHi(j);
                            const x = m.items[j];
                            setSub(x !== 'sep' && x.sub && !x.disabled ? { at: j, hi: -1 } : null);
                        }, false)] }, m.label)))] }));
}
/** The app's main menu. File actions that need the hidden file inputs come in from App. */
export function MainMenu({ onNew, onOpen, onUnderlay, onLinkedUnderlay }) {
    const tool = useApp((s) => s.tool);
    const panel = useApp((s) => s.panel);
    const ortho = useApp((s) => s.ortho);
    const gridLock = useApp((s) => s.gridLock);
    const checking = useApp((s) => s.checking);
    const sinkAnomaly = useApp((s) => s.show.sinkAnomaly);
    const sel = useApp((s) => s.selection);
    const prevSel = useApp((s) => s.prevSelection.length);
    const hidden = useApp((s) => s.hidden.length);
    const stories = useApp((s) => s.model.stories);
    const active = useApp((s) => s.activeStory);
    const patterns = useApp((s) => s.model.loadPatterns);
    const pat = useApp((s) => activePattern(s));
    const logOpen = useLog((s) => s.open);
    const colorBy = useApp((s) => s.colorBy);
    const inStair = useApp((s) => !!s.activeStair);
    const beamDesign = useApp((s) => s.beamDesignOpen);
    const { frames, slabs, joints } = useLoadTargets();
    const st = useApp.getState;
    const none = !sel.length;
    // assign / merge bath zones of the slab panels selected on the story in view
    const zoneItems = zoneActions(useApp((s) => s.model), active, sel).map((a) => ({ label: a.label, run: () => st().commit(a.run) }));
    const si = stories.findIndex((s) => s.name === active);
    const up = stories[si + 1]?.name, down = si > 0 ? stories[si - 1].name : undefined;
    const toolItem = (x) => ({ label: x.label, kbd: x.key, checked: tool === x.t, run: () => setTool(x.t) });
    const tools = Object.fromEntries(TOOLS.map((x) => [x.t, toolItem(x)]));
    const view = (p, label) => ({ label, checked: panel === p, run: () => st().setPanel(p) });
    const menus = [
        {
            label: 'File',
            items: [
                { label: 'New', run: onNew },
                { label: 'Open…', run: onOpen },
                { label: 'Save', kbd: 'Ctrl+S', run: downloadProject },
                { label: 'Save as…', kbd: 'Ctrl+Shift+S', run: saveProjectAs, title: 'Save under a new name or location; later Saves go to that file' },
                { label: 'Set working folder…', run: setWorkingFolder, title: `Folder Save as opens in (now: ${workingFolderName() ?? 'not set'}). Remembered in this browser.` },
                'sep',
                { label: 'Load underlay…', run: onUnderlay, title: 'Load a DXF (all stories in model space) or a PDF (one page per story)' },
                { label: 'Load linked DWG/DXF…', run: onLinkedUnderlay, title: 'Pick the drawing through the bridge; its path is saved in the project and the drawing is re-read (DWG converted) whenever the project is opened' },
                { label: 'Underlay setup…', run: () => openDialog({ kind: 'underlay' }) },
                'sep',
                ...['pdf', 'png'].map((f) => ({ label: `Export current view (${f.toUpperCase()})`, title: 'What the view area shows now, on white paper' + (f === 'pdf' ? ' (A3 page)' : ''), run: () => exportView(panel === 'plan' || panel === 'section' ? `${panel} ${active}` : panel, f).catch((e) => st().setToast(e.message)) })),
                { label: 'Export plan sheets (PDF)…', title: 'Framing, column layout, line-load and shell-load plans of every story region on A2 sheets', run: () => openDialog({ kind: 'planSheets' }) },
                { label: 'Export Bathroom Sections…', title: 'Tick the bathroom section cuts to export; all go on one A4, else A3 sheets', run: () => openDialog({ kind: 'bathSectionsPdf' }) },
            ],
        },
        {
            label: 'Edit',
            items: [
                { label: 'Undo', kbd: 'Ctrl+Z', run: () => st().undo() },
                { label: 'Redo', kbd: 'Ctrl+Y', run: () => st().redo() },
                'sep',
                { label: 'Select by…', run: () => openDialog({ kind: 'selectBy' }) },
                { label: 'Get previous selection', kbd: 'Ctrl+P', disabled: !prevSel, title: 'Bring back the selection before the last click or change replaced it', run: () => st().restoreSelection() },
                { label: 'Replicate…', kbd: 'E', disabled: none, run: () => openDialog({ kind: 'replicate' }) },
                { label: 'Move…', disabled: none, run: () => openDialog({ kind: 'move' }) },
                { label: 'Delete', kbd: 'Del', disabled: none, run: () => (st().commit((m) => deleteIds(m, sel)), st().setSelection([])) },
                'sep',
                { label: 'Hide selected', kbd: 'H', disabled: none, run: () => st().hideIds(sel) },
                { label: 'Show only selected', kbd: 'I', disabled: none, run: () => st().showOnlyIds(sel) },
                { label: 'Show all', kbd: 'U', disabled: !hidden, run: () => st().showAll() },
            ],
        },
        {
            label: 'Draw',
            items: [
                tools.select,
                'sep',
                tools.grid,
                { label: 'Generate grids…', disabled: gridLock, run: () => openDialog({ kind: 'grids' }) },
                { label: 'Lock grids', checked: gridLock, title: 'Grids can no longer be selected, drawn or reshaped', run: () => st().toggleGridLock() },
                'sep',
                tools.column,
                tools.beam,
                tools.beamOffset,
                'sep',
                tools.slab,
                tools.slabDraw,
                'sep',
                {
                    label: 'Bathroom zone',
                    title: 'Select slab panels (Ctrl+click) and assign them a bathroom, or WC (min sink 300) / wash-urinal (min sink 150) areas, one per panel; merge areas to make them one. View by Sink level flags what is sunk less',
                    sub: zoneItems.length ? zoneItems : [{ label: 'Select slab panels first', disabled: true }],
                },
                'sep',
                { label: 'Stories…', run: () => openDialog({ kind: 'stories' }) },
                { label: 'Reference planes…', title: 'Horizontal planes at any elevation, pushed to ETABS as reference planes', run: () => openDialog({ kind: 'refPlanes' }) },
                { label: 'Sections…', run: () => openDialog({ kind: 'sections' }) },
            ],
        },
        { label: 'Measure', items: MEASURE.map(toolItem) },
        {
            label: 'View',
            items: [
                view('plan', 'Plan'),
                view('split', 'Split (plan + 3D)'),
                view('3d', '3D'),
                view('elev', 'Elevation'),
                'sep',
                { label: 'View by', title: 'Colour columns, beams and slabs in the plan and elevation by…', sub: COLOR_BY.map(([k, l]) => ({ label: l, checked: colorBy === k, run: () => st().setColorBy(k) })) },
                'sep',
                { label: 'Sink Anomaly', checked: sinkAnomaly, title: 'Mark beams and slabs in a wash / toilet zone sunk less than the zone needs, in any View by', run: () => st().toggleShow('sinkAnomaly') },
                { label: 'Checking mode', kbd: 'K', checked: checking, disabled: inStair || beamDesign, title: 'Click columns, beams and slabs to tick them off while you check the drawings', run: () => st().toggleChecking() },
                'sep',
                { label: 'Fit all', kbd: 'F', run: () => fitAll() },
                { label: 'Reset views', title: 'Show switches, hidden elements, rotation, text and bubble size and View by back to their defaults, then fit all', run: () => (st().resetView(), fitAll()) },
                { label: up ? `Story up (${up})` : 'Story up', disabled: !up, run: () => up && st().setActiveStory(up) },
                { label: down ? `Story down (${down})` : 'Story down', disabled: !down, run: () => down && st().setActiveStory(down) },
                'sep',
                { label: 'Ortho', kbd: 'F8', checked: ortho, run: () => st().toggleOrtho() },
                { label: 'Session log', kbd: '`', checked: logOpen, run: toggleLog },
            ],
        },
        {
            label: 'Loads',
            items: [
                { label: 'Load patterns…', run: () => openDialog({ kind: 'loadPatterns' }) },
                { label: 'IS 875 live loads…', title: 'Read-only table of IS 875 (Part 2) imposed floor loads by occupancy', run: () => openDialog({ kind: 'is875' }) },
                { label: 'Active pattern', sub: patterns.map((p) => ({ label: p.name, checked: p.name === pat, run: () => st().setLoadPattern(p.name) })) },
                'sep',
                { label: 'Frame load…', disabled: !frames, title: 'Assign a distributed or point load to the selected beams and columns', run: () => openDialog({ kind: 'frameLoad' }) },
                { label: 'Shell load…', disabled: !slabs, title: 'Assign a uniform load to the selected slabs', run: () => openDialog({ kind: 'shellLoad' }) },
                { label: 'Joint load…', disabled: !joints, title: 'Assign a force or moment to the selected nodes (Alt+drag selects nodes)', run: () => openDialog({ kind: 'jointLoad' }) },
            ],
        },
        {
            label: 'ETABS',
            items: [
                { label: 'ETABS link…', title: 'Connect to ETABS, push the model or import from it', run: () => openDialog({ kind: 'etabs' }) },
            ],
        },
        {
            label: 'Beam Design',
            items: [
                { label: 'Beam design', checked: beamDesign, disabled: inStair, title: 'Design beam rebar from the ETABS concrete design (Framing Plan Generator rules); the building is read-only meanwhile', run: () => (beamDesign ? st().exitBeamDesign() : st().enterBeamDesign()) },
                'sep',
                { label: 'Custom beams…', disabled: inStair, title: 'Name beam designs yourself; assign them to beams in Beam design', run: () => openDialog({ kind: 'customBeams' }) },
                { label: 'Generate Framing Plan & Beam Schedule…', disabled: inStair, title: 'Beam schedule of the stories you pick; framing plan PDF and schedule Excel', run: () => openDialog({ kind: 'framingPlan' }) },
            ],
        },
    ];
    if (inStair)
        menus.push({
            label: 'Stair',
            items: [
                { label: 'Auto spans', title: 'One design span per flight, through the landings it runs into, ending on the beams at matching levels (manual spans are kept)', run: () => commitStair(autoSpans) },
                'sep',
                { label: 'Design parameters…', run: () => openDialog({ kind: 'stairParams' }) },
                { label: 'Results (IS 456)…', run: () => openDialog({ kind: 'stairResults' }) },
                { label: 'Beam loads CSV', run: () => downloadCsv(designModel(st()), reportRange(st())) },
                'sep',
                { label: 'Set stair loads…', disabled: !sel.length, title: 'Type the stair dead/live load on the selected beams (plan or 3D wireframe); it replaces the calculated value on the stretches the stair bears on', run: () => openDialog({ kind: 'stairSetLoads' }) },
                { label: 'Apply loads to app beams…', title: "Put this stair's dead and live beam loads on the app's beams, under patterns you pick. Send them to ETABS with ETABS… → Push.", run: () => openDialog({ kind: 'stairPush' }) },
            ],
        });
    return _jsx(MenuBar, { menus: menus });
}
