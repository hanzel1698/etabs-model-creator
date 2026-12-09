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
] as const;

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
  const fileRef = useRef<HTMLInputElement>(null);
  const ulRef = useRef<HTMLInputElement>(null);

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
    const kd = (e: KeyboardEvent) => {
      const inInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      const st = useApp.getState();
      if (e.ctrlKey && e.key.toLowerCase() === 'z' && !inInput) return e.preventDefault(), st.undo();
      if (e.ctrlKey && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) && !inInput) return e.preventDefault(), st.redo();
      if (e.ctrlKey && e.key.toLowerCase() === 's') return e.preventDefault(), e.shiftKey ? saveProjectAs() : downloadProject();
      if (e.ctrlKey && e.key.toLowerCase() === 'p' && !inInput) return e.preventDefault(), st.restoreSelection();
      if (e.key === 'F8') return e.preventDefault(), st.toggleOrtho();
      if (e.key === '`' && !inInput) return e.preventDefault(), toggleLog();
      if (e.key === 'Escape') {
        (document.activeElement as HTMLElement)?.blur?.();
        usePreview.getState().set({ input: '' });
        return onCancel();
      }
      if (inInput) return;
      if (e.key === 'Delete' && st.selection.length) {
        if (st.activeStair) deleteStairIds(st.selection);
        else st.commit((m) => deleteIds(m, st.selection));
        st.setSelection([]);
        return;
      }
      if (e.key === 'Enter') {
        if (isPolyTool(st.tool)) finishPolygon();
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      // typing a number/@ starts the command line
      if (/^[\d@.\-]$/.test(e.key) && st.tool !== 'select') {
        e.preventDefault();
        usePreview.getState().set({ input: e.key });
        (document.getElementById('offset-cmd') ?? document.getElementById('cmd'))?.focus();
        return;
      }
      const k = e.key.toUpperCase();
      const hit = [...(st.activeStair ? STAIR_TOOLS : TOOLS), ...MEASURE].find((x) => x.key === k);
      if (hit) return setTool(hit.t);
      if (k === 'F') return fitAll();
      if (k === 'E' && st.selection.length) return openDialog({ kind: 'replicate' });
      if (k === 'H' && st.selection.length) return st.hideIds(st.selection);
      if (k === 'I' && st.selection.length) return st.showOnlyIds(st.selection);
      if (k === 'U') return st.showAll();
      if (k === 'K' && !st.activeStair && !st.beamDesignOpen) return st.toggleChecking();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, []);

  // no file: pick a DWG/DXF through the bridge and link its path in the project
  const loadUnderlay = async (f?: File) => {
    if (f) log('file', `Underlay ${f.name}`);
    try {
      if (!f) {
        useApp.getState().setToast('Pick the drawing in the file dialog the bridge opens…');
        const path = await loadDxfPath();
        if (!path) return useApp.getState().setToast('Linked underlay cancelled.');
        log('file', `Linked underlay ${path}`);
      } else if (/\.dwg$/i.test(f.name)) {
        useApp.getState().setToast(`Converting ${f.name} to DXF…`);
        await loadDxfFile(new File([(await bridge.dwg2dxf(f)).dxf], f.name));
      } else if (/\.dxf$/i.test(f.name)) await loadDxfFile(f);
      else if (/\.pdf$/i.test(f.name)) await loadPdfFile(f, useApp.getState().model.stories.map((s) => s.name));
      else throw new Error('Choose a .dwg, .dxf or .pdf file');
      useApp.getState().setToast(!f || /\.d(xf|wg)$/i.test(f.name) ? 'Drawing loaded. Use “Define story region” to box each story plan.' : 'PDF loaded. Assign pages to stories, then calibrate each page.');
      openDialog({ kind: 'underlay' });
      requestAnimationFrame(() => fitAll());
    } catch (e: any) {
      useApp.getState().setToast('Underlay error: ' + e.message);
    }
  };

  return (
    <div className="app">
      <div className="topbar">
        <MainMenu
          onNew={() => confirm('Start a new model? Unsaved work is lost.') && (log('file', 'New model'), useApp.getState().setModel(emptyModel()), useApp.getState().setTextScale(1), forgetSaveTarget(), resetTool())}
          onOpen={() => fileRef.current?.click()}
          onUnderlay={() => ulRef.current?.click()}
          onLinkedUnderlay={() => loadUnderlay()}
        />
        <div className="toolbar">
          {(stairName ? STAIR_TOOLS : TOOLS).map((x) => (
            <button key={x.t} className={'tool ' + (tool === x.t ? 'on' : '')} onClick={() => setTool(x.t)} title={`${x.label} (${x.key})`}>
              {x.label} <kbd>{x.key}</kbd>
            </button>
          ))}
          <span className="sep" />
          {MEASURE.map((x) => (
            <button key={x.t} className={'tool ' + (tool === x.t ? 'on' : '')} onClick={() => setTool(x.t)} title={`${x.label} (${x.key})`}>
              {x.label}
            </button>
          ))}
          <span className="sep hist" />
          <button className="hist" onClick={() => useApp.getState().undo()} title="Undo (Ctrl+Z)">Undo</button>
          <button className="hist" onClick={() => useApp.getState().redo()} title="Redo (Ctrl+Y)">Redo</button>
          <span className="spacer" />
          <StoryStepper />
          <span className="seg" role="group" aria-label="View">
            {VIEWS.map((v) => (
              <button key={v.p} className={panel === v.p ? 'on' : ''} onClick={() => useApp.getState().setPanel(v.p)} title={'title' in v ? v.title : undefined}>
                {v.label}
              </button>
            ))}
          </span>
          <PatternPicker />
          <button className="primary" onClick={() => openDialog({ kind: 'etabs' })}>ETABS…</button>
        </div>
        <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) log('file', `Open ${f.name}`), openProject(f).then(() => fitAll()).catch((er) => useApp.getState().setToast(er.message));
          }} />
        <input ref={ulRef} type="file" accept=".dwg,.dxf,.pdf" hidden onChange={(e) => (e.target.files?.[0] && loadUnderlay(e.target.files[0]), (e.target.value = ''))} />
      </div>

      <LeftPanel />
      <div className="main">
        {(panel === 'plan' || panel === 'split') && <PlanView />}
        {panel === 'elev' && <ElevView />}
        {panel === 'section' && <SectionPane />}
        {(panel === '3d' || panel === 'split') && (
          <Suspense fallback={<div className="view3d muted" style={{ padding: 20 }}>Loading 3D…</div>}>
            <View3D />
          </Suspense>
        )}
        {stairName && (
          <div className="stair-bar">
            Stair design: <b>{stairName}</b> <span className="muted">· building read-only</span>
            <button onClick={() => useApp.getState().exitStair()}>Back to model</button>
          </div>
        )}
        {beamDesign && (
          <div className="stair-bar">
            Beam design <span className="muted">· building read-only · select beams to see their rebar</span>
            <button onClick={() => useApp.getState().exitBeamDesign()}>Back to model</button>
          </div>
        )}
        {checking && (
          <div className="stair-bar">
            Checking mode: <span className="muted">click or box columns, beams and slabs to tick them off (again to untick)</span>
            <button onClick={() => useApp.getState().toggleChecking()}>Done</button>
          </div>
        )}
        {toast && <div className="toast">{toast}</div>}
        <MeasureBox />
        <BeamDesignPanel />
        <LogPanel />
      </div>
      <RightPanel />
      <StatusBar ortho={ortho} />
      <Dialogs />
    </div>
  );
}

/** Step the active story up or down (stories are stored bottom to top); with "Ref planes" ticked, reference planes are steps too. */
function StoryStepper() {
  const model = useApp(visibleModel); // inside a stair: only the stories its box reaches
  const active = useApp((s) => s.activeStory);
  const plane = useApp((s) => planeLevel(s) && s.activePlane);
  const withPlanes = useApp((s) => s.refPlanesInPlan);
  const below = useApp((s) => s.underlayBelow);
  const inStair = useApp((s) => !!s.activeStair);
  const stair = useApp((s) => s.activeStair),
    range = useApp((s) => s.activeRange),
    full = useApp((s) => s.model);
  // inside a stair: only the open range's designed storey, as in the side list
  const levels = useMemo(() => stairLevelSteps({ model: full, activeStair: stair, activeRange: range }, model, withPlanes), [full, stair, range, model, withPlanes]);
  const i = levels.findIndex((l) => (plane ? l.plane === plane : !l.plane && l.story === active));
  const up = levels[i + 1],
    down = i > 0 ? levels[i - 1] : undefined;
  const go = (l: (typeof levels)[number]) => (l.plane ? useApp.getState().setActivePlane(l.plane, l.story) : useApp.getState().setActiveStory(l.story));
  const name = levels[i]?.name ?? active;
  return (
    <>
      <label className="small" style={{ marginRight: 8 }} title="Step through reference planes too; on one, the plan shows and draws only its elements">
        <input type="checkbox" checked={withPlanes} onChange={() => useApp.getState().toggleRefPlanesInPlan()} /> Ref planes
      </label>
      {!inStair && ( // inside a stair the underlay is always the range's From level
        <label className="small" style={{ marginRight: 8 }} title="Show the underlay of the story below the active one, e.g. the ground floor drawing while drawing beams or slabs up to the first floor">
          <input type="checkbox" checked={below} onChange={() => useApp.getState().toggleUnderlayBelow()} /> Underlay below
        </label>
      )}
      <button disabled={!up} onClick={() => up && go(up)} title={up ? `Up: ${up.name}` : 'Top level'}>▲</button>
      <button disabled={!down} onClick={() => down && go(down)} title={down ? `Down: ${down.name}` : 'Bottom level'}>▼</button>
      <span className="story-step" title={plane ? `Reference plane ${name} (in ${active})` : active}>{plane ? `⊟ ${name}` : name}</span>
    </>
  );
}

function MeasureBox() {
  const m = usePreview((s) => s.measure);
  if (!m?.text) return null;
  return <div className="measure-box">{m.text}</div>;
}

/** Element counts on the active story, with model totals. Kept apart from the status bar so it only re-renders on model changes. */
const Counts = memo(function Counts({ story }: { story: string }) {
  const m = useApp(viewModel); // inside a stair: what its box shows
  const n = (arr: { story: string }[]) => [arr.filter((x) => x.story === story).length, arr.length];
  const [c, ct] = [m.columns.filter((x) => columnOn(m, x, story)).length, m.columns.length],
    [b, bt] = n(m.beams),
    [s, st] = n(m.slabs);
  return (
    <span className="counts" title={`Totals in the model: ${ct} columns, ${bt} beams, ${st} slabs`}>
      <b>{story}</b>
      <span>Columns {c}</span>
      <span>Beams {b}</span>
      <span>Slabs {s}</span>
      <span className="muted">· all stories {ct} / {bt} / {st}</span>
    </span>
  );
});

function LogButton() {
  const open = useLog((s) => s.open);
  const n = useLog((s) => s.entries.length);
  return (
    <button className={open ? 'on' : ''} onClick={toggleLog} title="Session log of everything done since the app was opened (`)">
      Log <span className="muted">{n}</span>
    </button>
  );
}

function StatusBar({ ortho }: { ortho: boolean }) {
  const hint = usePreview((s) => s.hint);
  const input = usePreview((s) => s.input);
  const cursor = usePreview((s) => s.snap?.p ?? s.cursor);
  const story = useApp((s) => s.activeStory);
  return (
    <div className="status">
      <div className="cmd">
        <span className="muted">Input</span>
        <input
          id="cmd"
          type="text"
          value={input}
          placeholder="dx,dy  @d<a  length"
          onChange={(e) => usePreview.getState().set({ input: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (input.trim()) log('input', input.trim());
              onInput(input);
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
      </div>
      <span className="hint">{hint}</span>
      <button className={ortho ? 'on' : ''} onClick={() => useApp.getState().toggleOrtho()} title="F8">Ortho</button>
      <IssueBadge />
      <Counts story={story} />
      <LogButton />
      <span className="coords">{cursor ? `X ${fmt(cursor.x)}  Y ${fmt(cursor.y)} mm` : ''}</span>
    </div>
  );
}
