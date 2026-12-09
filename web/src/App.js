import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { lazy, memo, Suspense, useEffect, useMemo, useRef } from 'react';
import { useApp, usePreview, planeLevel, stairLevelSteps, visibleModel, viewModel } from './model/store';
import { PlanView, fitAll } from './plan/PlanView';
import { setTool, onCancel, onInput, finishPolygon, isPolyTool, resetTool } from './plan/tools';
import { LeftPanel } from './ui/LeftPanel';
import { RightPanel } from './ui/RightPanel';
import { Dialogs } from './ui/Dialogs';
import { openDialog } from './ui/dialogState';
import { deleteIds } from './model/ops';
import { deleteStairIds } from './stair/regions';
import { restoreModel, startAutosave, downloadProject, saveProjectAs, forgetSaveTarget, openProject, reopenSaved } from './model/persist';
import { loadDxfFile, loadDxfPath, loadPdfFile, restoreUnderlay } from './underlay/store';
import { bridge } from './etabs/bridgeClient';
import { columnOn, emptyModel } from './model/types';
import { fmt } from './model/geom';
import { startSessionLog, log, toggleLog, useLog } from './log/sessionLog';
import { LogPanel } from './ui/LogPanel';
import { BeamDesignPanel } from './ui/BeamDesignPanel';
import { IssueBadge, watchIssues } from './ui/Checks';
import { ElevView } from './elev/ElevView';
import { SectionPane } from './bath/SectionPane';
import { PatternPicker } from './ui/LoadDialogs';
import { MainMenu, TOOLS, MEASURE, STAIR_TOOLS } from './ui/MenuBar';
const View3D = lazy(() => import('./view3d/View3D'));
const VIEWS = [
    { p: 'plan', label: 'Plan' },
    { p: 'split', label: 'Split' },
    { p: '3d', label: '3D' },
    { p: 'elev', label: 'Elev', title: 'Elevation along a grid line' },
    { p: 'section', label: 'Section', title: 'Bathroom section: sink catch check' },
];
export function App() {
    const tool = useApp((s) => s.tool);
    const panel = useApp((s) => s.panel);
    const toast = useApp((s) => s.toast);
    const checking = useApp((s) => s.checking);
    const beamDesign = useApp((s) => s.beamDesignOpen);
    const ortho = useApp((s) => s.ortho);
    const stairName = useApp((s) => s.model.stairs.find((r) => r.id === s.activeStair)?.name);
    // entering or leaving a stair frames its box (or the building) in the plan
    useEffect(() => void requestAnimationFrame(() => fitAll()), [!!stairName]);
    const fileRef = useRef(null);
    const ulRef = useRef(null);
    useEffect(() => {
        startSessionLog();
        const unwatch = watchIssues();
        (async () => {
            await restoreModel();
            await restoreUnderlay();
            startAutosave();
            requestAnimationFrame(() => fitAll());
            reopenSaved().then(() => requestAnimationFrame(() => fitAll()));
        })();
        return unwatch;
    }, []);
    useEffect(() => {
        const kd = (e) => {
            const inInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
            const st = useApp.getState();
            if (e.ctrlKey && e.key.toLowerCase() === 'z' && !inInput)
                return e.preventDefault(), st.undo();
            if (e.ctrlKey && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) && !inInput)
                return e.preventDefault(), st.redo();
            if (e.ctrlKey && e.key.toLowerCase() === 's')
                return e.preventDefault(), e.shiftKey ? saveProjectAs() : downloadProject();
            if (e.ctrlKey && e.key.toLowerCase() === 'p' && !inInput)
                return e.preventDefault(), st.restoreSelection();
            if (e.key === 'F8')
                return e.preventDefault(), st.toggleOrtho();
            if (e.key === '`' && !inInput)
                return e.preventDefault(), toggleLog();
            if (e.key === 'Escape') {
                document.activeElement?.blur?.();
                usePreview.getState().set({ input: '' });
                return onCancel();
            }
            if (inInput)
                return;
            if (e.key === 'Delete' && st.selection.length) {
                if (st.activeStair)
                    deleteStairIds(st.selection);
                else
                    st.commit((m) => deleteIds(m, st.selection));
                st.setSelection([]);
                return;
            }
            if (e.key === 'Enter') {
                if (isPolyTool(st.tool))
                    finishPolygon();
                return;
            }
            if (e.ctrlKey || e.altKey || e.metaKey)
                return;
            // typing a number/@ starts the command line
            if (/^[\d@.\-]$/.test(e.key) && st.tool !== 'select') {
                e.preventDefault();
                usePreview.getState().set({ input: e.key });
                (document.getElementById('offset-cmd') ?? document.getElementById('cmd'))?.focus();
                return;
            }
            const k = e.key.toUpperCase();
            const hit = [...(st.activeStair ? STAIR_TOOLS : TOOLS), ...MEASURE].find((x) => x.key === k);
            if (hit)
                return setTool(hit.t);
            if (k === 'F')
                return fitAll();
            if (k === 'E' && st.selection.length)
                return openDialog({ kind: 'replicate' });
            if (k === 'H' && st.selection.length)
                return st.hideIds(st.selection);
            if (k === 'I' && st.selection.length)
                return st.showOnlyIds(st.selection);
            if (k === 'U')
                return st.showAll();
            if (k === 'K' && !st.activeStair && !st.beamDesignOpen)
                return st.toggleChecking();
        };
        window.addEventListener('keydown', kd);
        return () => window.removeEventListener('keydown', kd);
    }, []);
    // no file: pick a DWG/DXF through the bridge and link its path in the project
    const loadUnderlay = async (f) => {
        if (f)
            log('file', `Underlay ${f.name}`);
        try {
            if (!f) {
                useApp.getState().setToast('Pick the drawing in the file dialog the bridge opens…');
                const path = await loadDxfPath();
                if (!path)
                    return useApp.getState().setToast('Linked underlay cancelled.');
                log('file', `Linked underlay ${path}`);
            }
            else if (/\.dwg$/i.test(f.name)) {
                useApp.getState().setToast(`Converting ${f.name} to DXF…`);
                await loadDxfFile(new File([(await bridge.dwg2dxf(f)).dxf], f.name));
            }
            else if (/\.dxf$/i.test(f.name))
                await loadDxfFile(f);
            else if (/\.pdf$/i.test(f.name))
                await loadPdfFile(f, useApp.getState().model.stories.map((s) => s.name));
            else
                throw new Error('Choose a .dwg, .dxf or .pdf file');
            useApp.getState().setToast(!f || /\.d(xf|wg)$/i.test(f.name) ? 'Drawing loaded. Use “Define story region” to box each story plan.' : 'PDF loaded. Assign pages to stories, then calibrate each page.');
            openDialog({ kind: 'underlay' });
            requestAnimationFrame(() => fitAll());
        }
        catch (e) {
            useApp.getState().setToast('Underlay error: ' + e.message);
        }
    };
    return (_jsxs("div", { className: "app", children: [_jsxs("div", { className: "topbar", children: [_jsx(MainMenu, { onNew: () => confirm('Start a new model? Unsaved work is lost.') && (log('file', 'New model'), useApp.getState().setModel(emptyModel()), useApp.getState().setTextScale(1), forgetSaveTarget(), resetTool()), onOpen: () => fileRef.current?.click(), onUnderlay: () => ulRef.current?.click(), onLinkedUnderlay: () => loadUnderlay() }), _jsxs("div", { className: "toolbar", children: [(stairName ? STAIR_TOOLS : TOOLS).map((x) => (_jsxs("button", { className: 'tool ' + (tool === x.t ? 'on' : ''), onClick: () => setTool(x.t), title: `${x.label} (${x.key})`, children: [x.label, " ", _jsx("kbd", { children: x.key })] }, x.t))), _jsx("span", { className: "sep" }), MEASURE.map((x) => (_jsx("button", { className: 'tool ' + (tool === x.t ? 'on' : ''), onClick: () => setTool(x.t), title: `${x.label} (${x.key})`, children: x.label }, x.t))), _jsx("span", { className: "sep hist" }), _jsx("button", { className: "hist", onClick: () => useApp.getState().undo(), title: "Undo (Ctrl+Z)", children: "Undo" }), _jsx("button", { className: "hist", onClick: () => useApp.getState().redo(), title: "Redo (Ctrl+Y)", children: "Redo" }), _jsx("span", { className: "spacer" }), _jsx(StoryStepper, {}), _jsx("span", { className: "seg", role: "group", "aria-label": "View", children: VIEWS.map((v) => (_jsx("button", { className: panel === v.p ? 'on' : '', onClick: () => useApp.getState().setPanel(v.p), title: 'title' in v ? v.title : undefined, children: v.label }, v.p))) }), _jsx(PatternPicker, {}), _jsx("button", { className: "primary", onClick: () => openDialog({ kind: 'etabs' }), children: "ETABS\u2026" })] }), _jsx("input", { ref: fileRef, type: "file", accept: ".json", hidden: true, onChange: (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f)
                                log('file', `Open ${f.name}`), openProject(f).then(() => fitAll()).catch((er) => useApp.getState().setToast(er.message));
                        } }), _jsx("input", { ref: ulRef, type: "file", accept: ".dwg,.dxf,.pdf", hidden: true, onChange: (e) => (e.target.files?.[0] && loadUnderlay(e.target.files[0]), (e.target.value = '')) })] }), _jsx(LeftPanel, {}), _jsxs("div", { className: "main", children: [(panel === 'plan' || panel === 'split') && _jsx(PlanView, {}), panel === 'elev' && _jsx(ElevView, {}), panel === 'section' && _jsx(SectionPane, {}), (panel === '3d' || panel === 'split') && (_jsx(Suspense, { fallback: _jsx("div", { className: "view3d muted", style: { padding: 20 }, children: "Loading 3D\u2026" }), children: _jsx(View3D, {}) })), stairName && (_jsxs("div", { className: "stair-bar", children: ["Stair design: ", _jsx("b", { children: stairName }), " ", _jsx("span", { className: "muted", children: "\u00B7 building read-only" }), _jsx("button", { onClick: () => useApp.getState().exitStair(), children: "Back to model" })] })), beamDesign && (_jsxs("div", { className: "stair-bar", children: ["Beam design ", _jsx("span", { className: "muted", children: "\u00B7 building read-only \u00B7 select beams to see their rebar" }), _jsx("button", { onClick: () => useApp.getState().exitBeamDesign(), children: "Back to model" })] })), checking && (_jsxs("div", { className: "stair-bar", children: ["Checking mode: ", _jsx("span", { className: "muted", children: "click or box columns, beams and slabs to tick them off (again to untick)" }), _jsx("button", { onClick: () => useApp.getState().toggleChecking(), children: "Done" })] })), toast && _jsx("div", { className: "toast", children: toast }), _jsx(MeasureBox, {}), _jsx(BeamDesignPanel, {}), _jsx(LogPanel, {})] }), _jsx(RightPanel, {}), _jsx(StatusBar, { ortho: ortho }), _jsx(Dialogs, {})] }));
}
/** Step the active story up or down (stories are stored bottom to top); with "Ref planes" ticked, reference planes are steps too. */
function StoryStepper() {
    const model = useApp(visibleModel); // inside a stair: only the stories its box reaches
    const active = useApp((s) => s.activeStory);
    const plane = useApp((s) => planeLevel(s) && s.activePlane);
    const withPlanes = useApp((s) => s.refPlanesInPlan);
    const below = useApp((s) => s.underlayBelow);
    const inStair = useApp((s) => !!s.activeStair);
    const stair = useApp((s) => s.activeStair), range = useApp((s) => s.activeRange), full = useApp((s) => s.model);
    // inside a stair: only the open range's designed storey, as in the side list
    const levels = useMemo(() => stairLevelSteps({ model: full, activeStair: stair, activeRange: range }, model, withPlanes), [full, stair, range, model, withPlanes]);
    const i = levels.findIndex((l) => (plane ? l.plane === plane : !l.plane && l.story === active));
    const up = levels[i + 1], down = i > 0 ? levels[i - 1] : undefined;
    const go = (l) => (l.plane ? useApp.getState().setActivePlane(l.plane, l.story) : useApp.getState().setActiveStory(l.story));
    const name = levels[i]?.name ?? active;
    return (_jsxs(_Fragment, { children: [_jsxs("label", { className: "small", style: { marginRight: 8 }, title: "Step through reference planes too; on one, the plan shows and draws only its elements", children: [_jsx("input", { type: "checkbox", checked: withPlanes, onChange: () => useApp.getState().toggleRefPlanesInPlan() }), " Ref planes"] }), !inStair && ( // inside a stair the underlay is always the range's From level
            _jsxs("label", { className: "small", style: { marginRight: 8 }, title: "Show the underlay of the story below the active one, e.g. the ground floor drawing while drawing beams or slabs up to the first floor", children: [_jsx("input", { type: "checkbox", checked: below, onChange: () => useApp.getState().toggleUnderlayBelow() }), " Underlay below"] })), _jsx("button", { disabled: !up, onClick: () => up && go(up), title: up ? `Up: ${up.name}` : 'Top level', children: "\u25B2" }), _jsx("button", { disabled: !down, onClick: () => down && go(down), title: down ? `Down: ${down.name}` : 'Bottom level', children: "\u25BC" }), _jsx("span", { className: "story-step", title: plane ? `Reference plane ${name} (in ${active})` : active, children: plane ? `⊟ ${name}` : name })] }));
}
function MeasureBox() {
    const m = usePreview((s) => s.measure);
    if (!m?.text)
        return null;
    return _jsx("div", { className: "measure-box", children: m.text });
}
/** Element counts on the active story, with model totals. Kept apart from the status bar so it only re-renders on model changes. */
const Counts = memo(function Counts({ story }) {
    const m = useApp(viewModel); // inside a stair: what its box shows
    const n = (arr) => [arr.filter((x) => x.story === story).length, arr.length];
    const [c, ct] = [m.columns.filter((x) => columnOn(m, x, story)).length, m.columns.length], [b, bt] = n(m.beams), [s, st] = n(m.slabs);
    return (_jsxs("span", { className: "counts", title: `Totals in the model: ${ct} columns, ${bt} beams, ${st} slabs`, children: [_jsx("b", { children: story }), _jsxs("span", { children: ["Columns ", c] }), _jsxs("span", { children: ["Beams ", b] }), _jsxs("span", { children: ["Slabs ", s] }), _jsxs("span", { className: "muted", children: ["\u00B7 all stories ", ct, " / ", bt, " / ", st] })] }));
});
function LogButton() {
    const open = useLog((s) => s.open);
    const n = useLog((s) => s.entries.length);
    return (_jsxs("button", { className: open ? 'on' : '', onClick: toggleLog, title: "Session log of everything done since the app was opened (`)", children: ["Log ", _jsx("span", { className: "muted", children: n })] }));
}
function StatusBar({ ortho }) {
    const hint = usePreview((s) => s.hint);
    const input = usePreview((s) => s.input);
    const cursor = usePreview((s) => s.snap?.p ?? s.cursor);
    const story = useApp((s) => s.activeStory);
    return (_jsxs("div", { className: "status", children: [_jsxs("div", { className: "cmd", children: [_jsx("span", { className: "muted", children: "Input" }), _jsx("input", { id: "cmd", type: "text", value: input, placeholder: "dx,dy  @d<a  length", onChange: (e) => usePreview.getState().set({ input: e.target.value }), onKeyDown: (e) => {
                            if (e.key === 'Enter') {
                                if (input.trim())
                                    log('input', input.trim());
                                onInput(input);
                                e.target.blur();
                            }
                        } })] }), _jsx("span", { className: "hint", children: hint }), _jsx("button", { className: ortho ? 'on' : '', onClick: () => useApp.getState().toggleOrtho(), title: "F8", children: "Ortho" }), _jsx(IssueBadge, {}), _jsx(Counts, { story: story }), _jsx(LogButton, {}), _jsx("span", { className: "coords", children: cursor ? `X ${fmt(cursor.x)}  Y ${fmt(cursor.y)} mm` : '' })] }));
}
