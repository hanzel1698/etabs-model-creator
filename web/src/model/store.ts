import { create } from 'zustand';
import { LEVEL_TOL, asStair, columnOn, emptyBeamDesign, emptyModel, placeAt, storyElevations, type FrameLoad, type BeamDesign, type Model, type Pt, type ShellLoad, type StairModel } from './types';
import { stairContext } from '../stair/context';
import { onLevel } from '../stair/stair';
import { rangeFor, rangeLevels, rangesOf } from '../stair/ranges';
import { applyStairLoads, defaultPattern, rangeSrc, stairLoadRows } from '../stair/push';
import { shortFrameLoad, frameLoadUnit } from './loads';
import { nameElements, type PanelSize } from './ops';
import { defaultLoadFilter, type LoadFilterState } from './loadFilter';
import { firstSection } from '../ui/sectionGroups';
import { upgradeZones } from '../bath/zones';

export type ToolName =
  | 'select'
  | 'grid'
  | 'column'
  | 'beam'
  | 'beamOffset'
  | 'slab'
  | 'slabDraw'
  | 'measure'
  | 'section'
  | 'angle'
  | 'area'
  | 'panel'
  | 'region'
  | 'calibrate'
  | 'origin'
  | 'stairBox'
  | 'flight'
  | 'landing'
  | 'span';

export interface ColAlign {
  mode: 'off' | 'x' | 'y'; // x: vertical line (column X fixed), y: horizontal line (column Y fixed)
  anchor: 'center' | 'min' | 'max'; // which part of the column sits on the line: centre, left/bottom face, right/top face
  ref: Pt | null;
  picking: boolean; // next click in the column tool sets `ref`
}

export interface ShowFlags {
  sectionLabels: boolean;
  /** which element kinds get section labels; only matter while `sectionLabels` is on */
  labelColumns: boolean;
  labelBeams: boolean;
  labelSlabs: boolean;
  grids: boolean;
  gridLabels: boolean;
  gridDims: boolean;
  ghostBelow: boolean;
  underlay: boolean;
  columns: boolean;
  beams: boolean;
  /** beams running mostly along X / mostly along Y; only matter while `beams` is on */
  beamsX: boolean;
  beamsY: boolean;
  slabs: boolean;
  nodes: boolean;
  /** load values of the active load pattern */
  loads: boolean;
  /** bathroom sink / duct tags on beams and slabs */
  sinks: boolean;
  /** sub toggles of `sinks`: tags on beams, tags on slabs (and DUCT) */
  sinkBeams: boolean;
  sinkSlabs: boolean;
  /** flags on beam ends and slab sides nothing catches (bathroom sink check) */
  catchFlags: boolean;
  /** callouts on beams and slabs in a wash / toilet zone sunk less than the zone needs */
  sinkAnomaly: boolean;
  /** element names (C1, B12, S3) on the plan */
  uniqueIds: boolean;
  /** bathroom section lines (the ticked ones in the right panel's list) */
  bathSections: boolean;
  /** bathroom / wash / toilet zone outlines */
  bathZones: boolean;
}

interface AppState {
  model: Model;
  past: Model[];
  future: Model[];
  dirty: number; // bumps on every commit (autosave trigger)
  /** Apply an edit. Inside a stair only stair data may change (the building is read-only there) unless `main` is set. */
  commit: (fn: (m: Model) => Model, opts?: { main?: boolean }) => void;
  setModel: (m: Model, resetHistory?: boolean) => void;
  undo: () => void;
  redo: () => void;

  activeStory: string;
  setActiveStory: (s: string) => void;
  /** reference plane (id) the plan shows, under activeStory; only while refPlanesInPlan */
  activePlane: string | null;
  setActivePlane: (id: string, story: string) => void;
  /** the story stepper also steps through reference planes */
  refPlanesInPlan: boolean;
  toggleRefPlanesInPlan: () => void;
  tool: ToolName;
  setTool: (t: ToolName) => void;
  active: { column: string; beam: string; slab: string };
  setActive: (k: 'column' | 'beam' | 'slab', name: string) => void;
  columnAngle: number;
  /** place columns on a vertical (same X) or horizontal (same Y) line through a picked point */
  colAlign: ColAlign;
  setColAlign: (p: Partial<ColAlign>) => void;
  setColumnAngle: (a: number) => void;
  /** load pattern the assign dialogs default to and the views show */
  loadPattern: string;
  setLoadPattern: (p: string) => void;
  /** which loads the 3D wireframe shows (view only) */
  loadFilter: LoadFilterState;
  setLoadFilter: (p: Partial<LoadFilterState>) => void;
  /** the 3D wireframe is showing loads, so the right panel offers their filter */
  loads3d: boolean;
  setLoads3d: (on: boolean) => void;
  ortho: boolean;
  toggleOrtho: () => void;
  /** grids can't be selected, drawn or reshaped */
  gridLock: boolean;
  toggleGridLock: () => void;
  /** beam tool: size new beams from their supports and span instead of using the active beam section as is */
  autoBeam: boolean;
  toggleAutoBeam: () => void;
  /** beam tools: divide slabs a new or moved beam runs across into the panels the beams make */
  autoSplitSlabs: boolean;
  toggleAutoSplitSlabs: () => void;
  show: ShowFlags;
  toggleShow: (k: keyof ShowFlags) => void;
  /** ids of columns, beams and slabs hidden from view (view only, not saved) */
  hidden: string[];
  hideIds: (ids: string[]) => void;
  /** hide every column, beam and slab not in `ids` */
  showOnlyIds: (ids: string[]) => void;
  unhideIds: (ids: string[]) => void;
  showAll: () => void;
  /** view switches, hidden elements, rotation, text and bubble size and View by back to their defaults */
  resetView: () => void;

  selection: string[];
  /** in Checking mode this ticks columns/beams/slabs off in `model.checked` instead of selecting them */
  setSelection: (ids: string[]) => void;
  /** Checking mode: clicks mark elements checked instead of selecting them (view only, not saved) */
  checking: boolean;
  toggleChecking: () => void;
  /** set by Select-by: the selection survives story/plane/view switches until Esc or another selection */
  keepSel: boolean;
  prevKeep: boolean;
  /** the selection before the last change that replaced or cleared it (view only, not saved) */
  prevSelection: string[];
  /** bring back the previous selection; doing it again swaps back */
  restoreSelection: () => void;

  viewRotation: number; // degrees, view only
  setViewRotation: (r: number) => void;
  panel: 'plan' | '3d' | 'split' | 'elev' | 'section';
  setPanel: (p: 'plan' | '3d' | 'split' | 'elev' | 'section') => void;
  /** id of the grid the elevation view looks at */
  elevGrid: string;
  setElevGrid: (id: string) => void;
  /** how far off the grid line (mm) the elevation still shows elements */
  elevTol: number;
  setElevTol: (v: number) => void;

  /** extra stories that drawing also applies to (besides the active one) */
  alsoStories: string[];
  setAlsoStories: (s: string[]) => void;
  textScale: number;
  /** grid bubble diameter in mm (model units, so it zooms with the plan) */
  gridBubble: number;
  setGridBubble: (v: number) => void;
  setTextScale: (v: number) => void;
  /** what elements are coloured by in the plan and elevation */
  colorBy: ColorBy;
  setColorBy: (c: ColorBy) => void;
  /** patterns View by load values shows; empty = the active pattern */
  viewPatterns: string[];
  setViewPatterns: (p: string[]) => void;
  invertPdf: boolean;
  /** the plan's underlay comes from the story below the active one (for drawing between levels); always so inside a stair */
  underlayBelow: boolean;
  toggleUnderlayBelow: () => void;
  toggleInvertPdf: () => void;

  toast: string;
  setToast: (t: string) => void;

  /** id of the stair region being designed (stair mode), or null for the building model */
  activeStair: string | null;
  enterStair: (id: string) => void;
  exitStair: () => void;
  /** typical range of the open stair being designed (see stair/ranges.ts); null = its first */
  activeRange: string | null;
  setActiveRange: (id: string) => void;

  /** beam design mode: the building is read-only, only model.beamDesign may change */
  beamDesignOpen: boolean;
  enterBeamDesign: () => void;
  exitBeamDesign: () => void;
  setBeamDesign: (fn: (b: BeamDesign) => BeamDesign) => void;
}

const HISTORY = 200;

/** in beam design only `beamDesign` may change (edits, undo and redo alike); toasts and returns true when `next` would touch the building */
function beamDesignBlocks(open: boolean, prev: Model, next: Model) {
  if (!open || !(Object.keys(next) as (keyof Model)[]).some((k) => k !== 'beamDesign' && next[k] !== prev[k])) return false;
  toast('The building model is read-only in beam design. Use “Back to model” to edit it.');
  return true;
}

/** a checked column/beam/slab that was edited (anything but its loads) or deleted is no longer checked */
export function dropEditedChecks(prev: Model, next: Model): Model {
  if (!next.checked?.length || (next.columns === prev.columns && next.beams === prev.beams && next.slabs === prev.slabs)) return next;
  const els = (m: Model) => new Map<string, object>([...m.columns, ...m.beams, ...m.slabs].map((e) => [e.id, e]));
  const [a, b] = [els(prev), els(next)];
  const drawn = (e: object) => JSON.stringify({ ...e, loads: undefined });
  const keep = next.checked.filter((id) => {
    const x = a.get(id), y = b.get(id);
    return !!y && (x === y || !x || drawn(x) === drawn(y));
  });
  return keep.length === next.checked.length ? next : { ...next, checked: keep };
}

/** [ticked, total] columns, beams and slabs, on `story` (columns: those standing on it) or the whole model; deleted ids don't count */
export function checkProgress(m: Model, story?: string) {
  const done = new Set(m.checked);
  const count = (xs: { id: string }[]) => [xs.filter((x) => done.has(x.id)).length, xs.length] as const;
  const on = (x: { story: string }) => !story || x.story === story;
  return {
    columns: count(m.columns.filter((c) => !story || columnOn(m, c, story))),
    beams: count(m.beams.filter(on)),
    slabs: count(m.slabs.filter(on)),
  };
}

/** all of `ids` already checked → uncheck them; otherwise check them all (a click toggles one, a box marks a group) */
export function toggleChecked(checked: string[], ids: string[]): string[] {
  const had = new Set(checked);
  if (ids.every((id) => had.has(id))) return checked.filter((id) => !ids.includes(id));
  return [...checked, ...ids.filter((id) => !had.has(id))];
}

type Active = AppState['active'];

/**
 * Active sections that exist in `m`: any that no longer do fall back to the first item of its dropdown,
 * so what the panel shows is what gets drawn. Returns `a` itself when nothing changed.
 */
export function validActive(a: Active, m: Model): Active {
  const fs = new Set(m.frameSections.map((s) => s.name));
  const column = fs.has(a.column) ? a.column : firstSection(m.frameSections, 'Columns') || a.column;
  const beam = fs.has(a.beam) ? a.beam : firstSection(m.frameSections, 'Beams') || a.beam;
  const thinnest = [...m.slabSections].sort((x, y) => x.thickness - y.thickness)[0]?.name;
  const slab = m.slabSections.some((s) => s.name === a.slab) ? a.slab : thinnest ?? a.slab;
  return column === a.column && beam === a.beam && slab === a.slab ? a : { column, beam, slab };
}

function readNum(key: string, fallback: number) {
  try {
    const v = parseFloat(localStorage.getItem(key) ?? '');
    return isFinite(v) && v > 0 ? v : fallback;
  } catch {
    return fallback;
  }
}

const VIEW_DEFAULTS = {
  show: { sectionLabels: true, labelColumns: true, labelBeams: true, labelSlabs: true, grids: true, gridLabels: true, gridDims: true, ghostBelow: false, underlay: true, columns: true, beams: true, beamsX: true, beamsY: true, slabs: true, nodes: false, loads: false, sinks: true, sinkBeams: true, sinkSlabs: true, catchFlags: true, sinkAnomaly: true, uniqueIds: false, bathSections: true, bathZones: false } as ShowFlags,
  hidden: [] as string[],
  viewRotation: 0,
  textScale: 1,
  colorBy: 'none' as ColorBy,
  viewPatterns: [] as string[],
};

export const useApp = create<AppState>((set, get) => ({
  model: emptyModel(),
  past: [],
  future: [],
  dirty: 0,
  commit: (fn, opts) => {
    const prev = get().model;
    const next = nameElements(dropEditedChecks(prev, fn(prev)));
    if (next === prev) return;
    if (get().activeStair && !opts?.main && (Object.keys(next) as (keyof Model)[]).some((k) => k !== 'stairs' && next[k] !== prev[k]))
      return toast('The building model is read-only inside a stair. Use “Back to model” to edit it.');
    if (!opts?.main && beamDesignBlocks(get().beamDesignOpen, prev, next)) return;
    set((s) => ({ model: next, past: [...s.past.slice(-HISTORY + 1), prev], future: [], dirty: s.dirty + 1, active: validActive(s.active, next) }));
  },
  setModel: (m, resetHistory = true) =>
    set((s) => ({
      activeStair: m.stairs.some((r) => r.id === s.activeStair) ? s.activeStair : null,
      model: nameElements(upgradeZones(m)),
      active: validActive(s.active, m),
      past: resetHistory ? [] : [...s.past, s.model],
      future: [],
      dirty: s.dirty + 1,
      activeStory: m.stories.some((st) => st.name === s.activeStory) ? s.activeStory : m.stories[0]?.name ?? '',
      selection: [],
      hidden: resetHistory ? [] : s.hidden,
    })),
  undo: () => {
    const { past, model, future } = get();
    if (!past.length) return;
    // what is in ETABS doesn't change by undoing, so keep the record of it
    const m = { ...past[past.length - 1], pushedIds: model.pushedIds, pushedJointKeys: model.pushedJointKeys };
    if (beamDesignBlocks(get().beamDesignOpen, model, m)) return;
    set({ model: m, past: past.slice(0, -1), future: [model, ...future], selection: [], dirty: get().dirty + 1, active: validActive(get().active, m) });
  },
  redo: () => {
    const { past, model, future } = get();
    if (!future.length) return;
    const m = { ...future[0], pushedIds: model.pushedIds, pushedJointKeys: model.pushedJointKeys };
    if (beamDesignBlocks(get().beamDesignOpen, model, m)) return;
    set({ model: m, past: [...past, model], future: future.slice(1), selection: [], dirty: get().dirty + 1, active: validActive(get().active, m) });
  },

  activeStory: 'Story1',
  setActiveStory: (name) => set((s) => ({ activeStory: name, activePlane: null, ...(s.keepSel ? {} : { selection: [] }) })),
  activePlane: null,
  setActivePlane: (id, story) => set((s) => ({ activeStory: story, activePlane: id, ...(s.keepSel ? {} : { selection: [] }) })),
  refPlanesInPlan: false,
  toggleRefPlanesInPlan: () => set((s) => ({ refPlanesInPlan: !s.refPlanesInPlan, activePlane: null, ...(s.keepSel ? {} : { selection: [] }) })),
  tool: 'select',
  // picking a drawing tool leaves Checking mode, so clicks draw again
  setTool: (t) => set(t === 'select' ? { tool: t } : { tool: t, checking: false }),
  active: { column: 'C400x400', beam: 'B300x500', slab: 'S150' },
  setActive: (k, name) => set((s) => ({ active: { ...s.active, [k]: name } })),
  columnAngle: 0,
  loadPattern: 'Dead',
  setLoadPattern: (p) => set({ loadPattern: p }),
  loadFilter: defaultLoadFilter(),
  setLoadFilter: (p) => set((s) => ({ loadFilter: { ...s.loadFilter, ...p } })),
  loads3d: false,
  setLoads3d: (on) => set({ loads3d: on }),
  colAlign: { mode: 'off', anchor: 'center', ref: null, picking: false },
  setColAlign: (p) => set((s) => ({ colAlign: { ...s.colAlign, ...p } })),
  setColumnAngle: (a) => set({ columnAngle: a }),
  ortho: true,
  toggleOrtho: () => set((s) => ({ ortho: !s.ortho })),
  gridLock: false,
  toggleGridLock: () => set((s) => ({ gridLock: !s.gridLock, selection: noGrids({ ...s, gridLock: true }, s.selection), tool: s.tool === 'grid' && !s.gridLock ? 'select' : s.tool })),
  autoBeam: true,
  toggleAutoBeam: () => set((s) => ({ autoBeam: !s.autoBeam })),
  autoSplitSlabs: false,
  toggleAutoSplitSlabs: () => set((s) => ({ autoSplitSlabs: !s.autoSplitSlabs })),
  show: VIEW_DEFAULTS.show,
  toggleShow: (k) =>
    set((s) => {
      const show = { ...s.show, [k]: !s.show[k] };
      // switching a type off also drops it from the selection, so Delete can't reach what isn't shown
      const off = switchedOff(s.model, show);
      if (!off.length) return { show };
      const gone = new Set(off);
      return { show, selection: s.selection.filter((id) => !gone.has(id)) };
    }),
  hidden: [],
  hideIds: (ids) =>
    set((s) => {
      const el = new Set(elementIds(s.model));
      const add = ids.filter((id) => el.has(id));
      return add.length ? { hidden: [...new Set([...s.hidden, ...add])], selection: s.selection.filter((id) => !add.includes(id)) } : {};
    }),
  showOnlyIds: (ids) =>
    set((s) => {
      const keep = new Set(ids);
      return { hidden: elementIds(s.model).filter((id) => !keep.has(id)) };
    }),
  unhideIds: (ids) =>
    set((s) => {
      const back = new Set(ids);
      return { hidden: s.hidden.filter((id) => !back.has(id)) };
    }),
  showAll: () => set({ hidden: [] }),
  resetView: () => {
    get().setGridBubble(600);
    get().setTextScale(1);
    set({ ...VIEW_DEFAULTS, loadFilter: defaultLoadFilter() });
  },

  selection: [],
  setSelection: (ids) => {
    const s = get();
    if (!s.checking) return set({ selection: noGrids(s, ids), keepSel: false });
    const m = s.model;
    const els = new Set([...m.columns, ...m.beams, ...m.slabs].map((e) => e.id));
    const pick = ids.filter((id) => els.has(id));
    if (!pick.length) return;
    s.commit((m) => ({ ...m, checked: toggleChecked(m.checked ?? [], pick) }));
  },
  checking: false,
  toggleChecking: () => set((s) => s.beamDesignOpen ? s : ({ checking: !s.checking, selection: [], keepSel: false, tool: 'select' })),
  keepSel: false,
  prevKeep: false,
  prevSelection: [],
  restoreSelection: () =>
    set((s) => {
      if (s.checking) return {};
      // leave out what has been hidden since, like toggleShow/hideIds do
      const off = new Set([...s.hidden, ...switchedOff(s.model, s.show)]);
      const ids = noGrids(s, s.prevSelection.filter((id) => !off.has(id)));
      return ids.length ? { selection: ids, keepSel: s.prevKeep } : {};
    }),

  viewRotation: 0,
  setViewRotation: (r) => set({ viewRotation: ((r % 360) + 360) % 360 }),
  panel: 'plan',
  setPanel: (p) => set({ panel: p }),
  elevGrid: '',
  setElevGrid: (id) => set({ elevGrid: id }),
  elevTol: 300,
  setElevTol: (v) => set({ elevTol: v }),

  alsoStories: [],
  setAlsoStories: (s) => set({ alsoStories: s }),
  textScale: readNum('textScale', 1),
  gridBubble: readNum('gridBubble', 600),
  setGridBubble: (v) => {
    const d = Math.min(5000, Math.max(50, v || 600));
    try {
      localStorage.setItem('gridBubble', String(d));
    } catch {}
    set({ gridBubble: d });
  },
  setTextScale: (v) => {
    const t = Math.min(3, Math.max(0.4, v || 1));
    try {
      localStorage.setItem('textScale', String(t));
    } catch {}
    set({ textScale: t });
  },
  colorBy: 'none',
  setColorBy: (colorBy) => set({ colorBy }),
  viewPatterns: [],
  setViewPatterns: (viewPatterns) => set({ viewPatterns }),
  invertPdf: true,
  underlayBelow: false,
  toggleUnderlayBelow: () => set((s) => ({ underlayBelow: !s.underlayBelow })),
  toggleInvertPdf: () => set((s) => ({ invertPdf: !s.invertPdf })),

  toast: '',
  setToast: (t) => set({ toast: t }),

  activeStair: null,
  enterStair: (id) => {
    const s = get();
    const r = s.model.stairs.find((x) => x.id === id);
    if (!r) return;
    const rg = rangesOf(s.model, r)[0];
    const lv = rg && rangeLevels(s.model, rg);
    const names = stairContext(s.model, r).stories.map((x) => x.name);
    const story = lv ? lv.story : names.includes(s.activeStory) ? s.activeStory : names[names.length - 1] ?? s.activeStory;
    set({ activeStair: id, activeRange: rg?.id ?? null, selection: [], hidden: [], activePlane: null, tool: 'select', checking: false, activeStory: story, beamDesignOpen: false });
  },
  exitStair: () => set({ activeStair: null, activeRange: null, selection: [], tool: 'select' }),
  beamDesignOpen: false,
  enterBeamDesign: () => set({ beamDesignOpen: true, activeStair: null, activeRange: null, checking: false, selection: [], tool: 'select' }),
  exitBeamDesign: () => set({ beamDesignOpen: false, selection: [], tool: 'select' }),
  setBeamDesign: (fn) => get().commit((m) => ({ ...m, beamDesign: fn(m.beamDesign ?? emptyBeamDesign()) })),
  activeRange: null,
  setActiveRange: (id) => {
    const s = get();
    const r = s.model.stairs.find((x) => x.id === s.activeStair);
    const rg = r && rangesOf(s.model, r).find((x) => x.id === id);
    const lv = rg && rangeLevels(s.model, rg);
    set({ activeRange: id, activePlane: null, selection: [], ...(lv ? { activeStory: lv.story } : {}) });
  },
}));

// remember the last non-empty selection whenever something replaces it, so an accidental click can be undone
useApp.subscribe((s, p) => {
  if (s.selection === p.selection || !p.selection.length) return;
  const now = new Set(s.selection);
  if (p.selection.length === now.size && p.selection.every((id) => now.has(id))) return;
  useApp.setState({ prevSelection: p.selection, prevKeep: p.keepSel });
});

/** drop grid ids while grids are locked */
function noGrids(s: { gridLock: boolean; model: Model }, ids: string[]) {
  if (!s.gridLock || !s.model.grids.length) return ids;
  const g = new Set(s.model.grids.map((x) => x.id));
  return ids.filter((id) => !g.has(id));
}
const elementIds = (m: Model) => [...m.columns, ...m.beams, ...m.slabs].map((x) => x.id);

/** Whether the View switches show beam `b`: beams on, and its direction (X when it runs mostly along X) on. */
const beamOn = (b: Model['beams'][number], show: ShowFlags) => show.beams && (Math.abs(b.x2 - b.x1) >= Math.abs(b.y2 - b.y1) ? show.beamsX : show.beamsY);

/** Ids of the columns, beams and slabs the View switches leave out. */
const switchedOff = (m: Model, show: ShowFlags) => [
  ...(['columns', 'slabs'] as const).filter((t) => !show[t]).flatMap((t) => m[t].map((x) => x.id)),
  ...m.beams.filter((b) => !beamOn(b, show)).map((b) => b.id),
];

let stairCache: { m: Model; id: string; rg?: string; v: Model } | null = null;
type StairSel = Pick<AppState, 'model' | 'activeStair' | 'activeRange'>;
/** The model the views work on: the building, or inside a stair the building cut to that stair's box (beams clipped for display). */
export function viewModel(s: StairSel): Model {
  const r = s.activeStair ? s.model.stairs.find((x) => x.id === s.activeStair) : undefined;
  if (!r) return s.model;
  const rg = rangeFor(s.model, r, s.activeRange);
  if (stairCache && stairCache.m === s.model && stairCache.id === r.id && stairCache.rg === rg?.id) return stairCache.v;
  // the stair's beam loads as a push would put them (replacing what it pushed before), so plan and 3D show them
  const rows = stairLoadRows(designModel(s)!, r.overrides);
  const withLoads = applyStairLoads(s.model, rg ? rangeSrc(r.id, rg.id) : r.id, rows, defaultPattern(s.model.loadPatterns, 'dl', r.dlPattern), defaultPattern(s.model.loadPatterns, 'll', r.llPattern));
  stairCache = { m: s.model, id: r.id, rg: rg?.id, v: stairContext(withLoads, r, true, rg) };
  return stairCache.v;
}

let designCache: { m: Model; id: string; rg?: string; v: StairModel } | null = null;
/** The open stair for design: like viewModel but with beams whole, so beam load positions are along the real beams. Null outside a stair. */
export function designModel(s: StairSel): StairModel | null {
  const r = s.activeStair ? s.model.stairs.find((x) => x.id === s.activeStair) : undefined;
  if (!r) return null;
  const rg = rangeFor(s.model, r, s.activeRange);
  if (designCache && designCache.m === s.model && designCache.id === r.id && designCache.rg === rg?.id) return designCache.v;
  designCache = { m: s.model, id: r.id, rg: rg?.id, v: stairContext(s.model, r, false, rg) };
  return designCache.v;
}

let visCache: { m: Model; show: ShowFlags; hidden: string[]; v: Model } | null = null;
/**
 * The model as shown: columns, beams and slabs that are switched off or hidden are left out.
 * For drawing, picking and snapping only; edits always go to `model`. Same object while nothing changes.
 */
export function visibleModel(s: Pick<AppState, 'model' | 'show' | 'hidden' | 'activeStair' | 'activeRange'>): Model {
  const c = visCache;
  const m = viewModel(s);
  if (c && c.m === m && c.hidden === s.hidden && c.show.columns === s.show.columns && c.show.beams === s.show.beams && c.show.beamsX === s.show.beamsX && c.show.beamsY === s.show.beamsY && c.show.slabs === s.show.slabs) return c.v;
  const h = new Set(s.hidden);
  const v =
    !h.size && s.show.columns && s.show.beams && s.show.beamsX && s.show.beamsY && s.show.slabs
      ? m
      : {
          ...m,
          columns: s.show.columns ? m.columns.filter((x) => !h.has(x.id)) : [],
          beams: m.beams.filter((x) => beamOn(x, s.show) && !h.has(x.id)),
          slabs: s.show.slabs ? m.slabs.filter((x) => !h.has(x.id)) : [],
        };
  visCache = { m, show: s.show, hidden: s.hidden, v };
  return v;
}

/** The reference plane shown in plan as { story, dz } off that story's level, or null on a story level. */
export function planeLevel(s: Pick<AppState, 'model' | 'activeStory' | 'activePlane' | 'refPlanesInPlan'>): { story: string; dz: number } | null {
  const rp = s.refPlanesInPlan && s.activePlane ? s.model.refPlanes.find((r) => r.id === s.activePlane) : undefined;
  const p = rp && placeAt(s.model, rp.z);
  return p && p.story === s.activeStory ? p : null;
}

let planCache: { v: Model; story: string; dz: number; out: Model } | null = null;
/** visibleModel, cut down to the shown level's beams and slabs (and all its story's columns, which pass through it) while Ref planes is on. For the plan only. */
export function planModel(s: AppState): Model {
  const v = visibleModel(s);
  // story step while Ref planes is on: the story level only, offset beams/slabs live on their plane's step
  const l = planeLevel(s) ?? (s.refPlanesInPlan ? { story: s.activeStory, dz: 0 } : null);
  if (!l) return v;
  if (planCache && planCache.v === v && planCache.story === l.story && planCache.dz === l.dz) return planCache.out;
  const on = (x: { story: string; dz?: number }) => x.story === l.story && Math.abs((x.dz ?? 0) - l.dz) < 1;
  const out = { ...v, columns: v.columns.filter((c) => columnOn(v, c, l.story)), beams: v.beams.filter(on), slabs: v.slabs.filter(on) };
  planCache = { v, story: l.story, dz: l.dz, out };
  return out;
}

/** Plan levels to step through, bottom → top: each story level, and with `planes` each reference plane off a story level. */
/** levelSteps of the open stair: only its range's designed storey, From level up to its top with the planes between. */
export function stairLevelSteps(s: StairSel, m: Model, planes: boolean) {
  const r = s.activeStair ? s.model.stairs.find((x) => x.id === s.activeStair) : undefined,
    rg = r && rangeFor(s.model, r, s.activeRange),
    lv = rg && rangeLevels(s.model, rg),
    all = levelSteps(m, planes);
  return lv ? all.filter((l) => l.z >= lv.z0 - LEVEL_TOL && l.z <= lv.z1 + LEVEL_TOL) : all;
}

export function levelSteps(m: Model, planes: boolean) {
  const el = storyElevations(m);
  const out: { name: string; z: number; story: string; plane?: string }[] = m.stories.map((s) => ({ name: s.name, z: el[s.name].top, story: s.name }));
  if (planes)
    for (const r of m.refPlanes) {
      const p = placeAt(m, r.z);
      if (p?.dz) out.push({ name: r.name, z: r.z, story: p.story, plane: r.id }); // a plane on a story level is that story
    }
  return out.sort((a, b) => a.z - b.z);
}

/** Plan levels (ascending) of the model in view: story levels, and reference planes while Ref planes is on. */
export function planLevels(s: Pick<AppState, 'refPlanesInPlan'>, m: Model): number[] {
  const el = storyElevations(m);
  return [...new Set([...m.stories.map((x) => el[x.name].top), ...(s.refPlanesInPlan ? m.refPlanes.map((r) => r.z) : [])])].sort((a, b) => a - b);
}

/** Elevation of the plan in view: the shown reference plane's, else the active story's level. */
export function planZ(s: AppState): number {
  const rp = planeLevel(s) && s.model.refPlanes.find((r) => r.id === s.activePlane);
  return rp ? rp.z : (storyElevations(viewModel(s))[s.activeStory]?.top ?? 0);
}

let stairPlanCache: { v: Model; z: number; planes: boolean; out: StairModel } | null = null;
/** planModel, and inside a stair only the flights, landings and spans drawn on the plan in view (see onLevel). */
export function stairPlanModel(s: AppState): StairModel {
  const v = planModel(s),
    z = s.activeStair ? planZ(s) : NaN;
  // the same object back while nothing changes (a selector); Object.is so the stair-less NaN matches itself
  if (stairPlanCache && stairPlanCache.v === v && Object.is(stairPlanCache.z, z) &&stairPlanCache.planes === s.refPlanesInPlan) return stairPlanCache.out;
  const out = s.activeStair ? onLevel(asStair(v), planLevels(s, v), z) : asStair(v);
  stairPlanCache = { v, z, planes: s.refPlanesInPlan, out };
  return out;
}

/** Story the open stair's range designs (spans are filed on it), else the active story. */
export function designStory(s: AppState): string {
  const r = s.model.stairs.find((x) => x.id === s.activeStair);
  const rg = r && rangeFor(s.model, r, s.activeRange);
  return (rg && rangeLevels(s.model, rg)?.story) ?? s.activeStory;
}

/** Level offset new elements are drawn at: the shown reference plane's, else 0. */
export const drawDz = () => planeLevel(useApp.getState())?.dz ?? 0;

/** Stories that new elements are drawn on (only the plane's story while a reference plane is shown). */
export const drawStories = () => {
  const s = useApp.getState();
  if (planeLevel(s)) return [s.activeStory];
  return [s.activeStory, ...s.alsoStories.filter((x) => x !== s.activeStory && s.model.stories.some((st) => st.name === x))];
};

export type ColorBy = 'none' | 'section' | 'pattern' | 'value' | 'sink' | 'zone';
export const COLOR_BY: [ColorBy, string][] = [
  ['none', 'None'],
  ['section', 'Section'],
  ['pattern', 'Assigned load patterns'],
  ['value', 'Load values'],
  ['sink', 'Sink level (bathroom)'],
  ['zone', 'Bath zones'],
];

// sink-level colour keys: beams and slabs only (a column has no sink)
const FLUSH = 'Flush (0)',
  DUCT = 'Duct (opening)';
function sinkKey(x: { sink?: number; duct?: true; pts?: unknown; x1?: number }): string | null {
  if (!('pts' in x) && !('x1' in x)) return null;
  if (x.duct) return DUCT;
  const v = x.sink ?? 0;
  return v > 0 ? `↓${v}` : v < 0 ? `↑${-v}` : FLUSH;
}
/** Level (mm, down-positive) a sink key stands for; NaN for a key that is not one. */
function sinkLevel(k: string): number {
  if (k === FLUSH) return 0;
  if (k === DUCT) return -Infinity;
  return k[0] === '↓' ? +k.slice(1) : k[0] === '↑' ? -k.slice(1) : NaN;
}
/** Legend order for sink keys: duct, raised, flush, then deeper and deeper sinks. */
export const bySinkLevel = (a: string, b: string) => sinkLevel(a) - sinkLevel(b);
/** Sink keys on a ramp (grey flush, blues getting deeper with the sink, oranges for raised); anything else hashes. */
function levelColor(k: string): string | null {
  const v = sinkLevel(k);
  if (Number.isNaN(v)) return null;
  if (v === -Infinity) return 'hsl(300, 30%, 55%)';
  if (v === 0) return 'hsl(215, 12%, 62%)';
  const t = Math.min(Math.abs(v), 600) / 600;
  return v > 0 ? `hsl(${205 + t * 20}, 85%, ${72 - t * 30}%)` : `hsl(${35 - t * 15}, 90%, ${68 - t * 20}%)`;
}

const r3 = (v: number) => String(Math.round(v * 1000) / 1000);
/** What an element is coloured by under `mode` (its section, its patterns, or its loads in `patterns`), or null for the plain colour. */
export function colorKey(x: { section: string; loads?: (FrameLoad | ShellLoad)[]; sink?: number; duct?: true }, mode: ColorBy, patterns: string[]): string | null {
  if (mode === 'section') return x.section;
  if (mode === 'sink') return sinkKey(x);
  const ls = x.loads ?? [];
  if (mode === 'pattern') return ls.length ? [...new Set(ls.map((l) => l.pattern))].sort().join(' + ') : null;
  if (mode !== 'value') return null;
  const mine = ls.filter((l) => patterns.includes(l.pattern));
  // with several patterns each value is named by its pattern
  const tag = (p: string) => (patterns.length > 1 ? `${p} ` : '');
  return mine.length ? mine.map((l) => tag(l.pattern) + ('kind' in l ? `${shortFrameLoad(l)} ${frameLoadUnit(l)}` : `${r3(l.value)} kN/m²`)).join(', ') : null;
}

/** Columns, beams and slabs grouped by their colour key (all stories), keys sorted, the uncoloured group (null) last. */
export function colorGroups(m: Model, mode: ColorBy, patterns: string[]): { key: string | null; ids: string[] }[] {
  const g = new Map<string | null, string[]>();
  for (const x of [...m.columns, ...m.beams, ...m.slabs]) {
    const k = colorKey(x, mode, patterns);
    g.set(k, [...(g.get(k) ?? []), x.id]);
  }
  return [...g].map(([key, ids]) => ({ key, ids })).sort((a, b) => (a.key === null ? 1 : b.key === null ? -1 : a.key.localeCompare(b.key, undefined, { numeric: true })));
}

export function sectionColor(name: string) {
  const lv = levelColor(name);
  if (lv) return lv;
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360}, 70%, 62%)`;
}

/** Transient, high-frequency state for tool previews (kept apart so the element layers never re-render on mouse move). */
export interface Preview {
  cursor: Pt | null;
  snap: { p: Pt; kind: string; guides?: Pt[] } | null;
  track: Pt | null; // base point for typed relative input
  tracks: Pt[]; // recently hovered snap points the cursor can line up with (temporary alignment guides)
  rubber: Pt[]; // in-progress polyline (world)
  rubberClosed: boolean;
  box: { a: Pt; b: Pt } | null; // selection window (world)
  hint: string;
  input: string; // command line text
  measure: { pts: Pt[]; text: string } | null;
  offsetLine: [Pt, Pt] | null;
  guide: { p: Pt; d: Pt } | null; // offset beam: guide line (point + unit direction) the beam's ends lock to
  grip: Pt[] | null; // element being reshaped: fixed end then dragged end, or a slab's reshaped outline (world)
  panel: PanelSize | null; // Panel Size & Type result, drawn as dimensions inside the panel
  pick: { a: Pt; p: Pt; text: string } | null; // frame load distance pick: beam start, picked point (world)
  mid: { pts: Pt[]; guide: Pt | null; vertical?: boolean } | null; // "Mid between two points": picked points, then their midpoint whose vertical or horizontal line the next click locks to
}

export const usePreview = create<Preview & { set: (p: Partial<Preview>) => void }>((set) => ({
  cursor: null,
  snap: null,
  track: null,
  tracks: [],
  rubber: [],
  rubberClosed: false,
  box: null,
  hint: '',
  input: '',
  measure: null,
  offsetLine: null,
  guide: null,
  grip: null,
  panel: null,
  pick: null,
  mid: null,
  set: (p) => set(p),
}));

export const toast = (t: string) => {
  useApp.getState().setToast(t);
  window.clearTimeout((toast as any)._t);
  (toast as any)._t = window.setTimeout(() => useApp.getState().setToast(''), 3500);
};
