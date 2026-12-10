// Model → engine input, per story, the way FPG's load_floor_plan_data builds a floor:
// frames whose ETABS story is `story` (beams on it, columns whose top is at it), sizes from
// the section tables, demand from the fetched ETABS design. Units: m, mm, mm².
import type { Beam, Column, Demand, Model, RebarField } from '../model/types';
import { emptyBeamDesign, storyElevations } from '../model/types';
import { groupCollinearBeams, type Frame } from './engine/chains';
import { columnJointSet, floorColumnFrames } from './engine/checking';
import { applyRebarMapping, roundedJoint, type Results } from './engine/detailing';
import { autoMergePass, customOverrides, resyncNotations, type Naming, type NamingOptions } from './engine/notations';
import { DEFAULT_REBAR_OPTIONS, getProvAst, getStirrupArea, pyRound, type RebarOption } from './engine/rebar';

export type StoryDesign = {
  results: Results;
  frames: Frame[];
  chains: Record<string, Frame[]>;
  /** beam id → chain name */
  chainOf: Record<string, string>;
  /** beams with no fetched demand (designed for zero) */
  noData: Set<string>;
  excluded: Set<string>;
  /** beam notations, when asked for (FPG naming: after mapping, before the overrides, then resync) */
  naming?: Naming;
};

const ZERO: Demand = {
  TopArea_i: 0, TopArea_mid: 0, TopArea_j: 0, BotArea_i: 0, BotArea_mid: 0, BotArea_j: 0,
  ShearArea_i: 0, ShearArea_mid: 0, ShearArea_j: 0,
};
const NO_RESULTS = 'ETABS returned no design results for this beam; it was detailed for zero demand.';

/** mm → m, as the decimal a Python float literal would give (ETABS reports 3.2, not 3.2000000000000006). */
const m = (mm: number) => Math.round(mm * 1e3) / 1e6;

/** the catalogue with the model's exclusions; DEFAULT_REBAR_OPTIONS is frozen, so copy */
export function catalogue(b = emptyBeamDesign()): RebarOption[] {
  return DEFAULT_REBAR_OPTIONS.map((o) => {
    const x = b.settings.excludedCombs[o.comb];
    const excluded_top = x?.top ?? o.excluded_top ?? false;
    const excluded_bottom = x?.bottom ?? o.excluded_bottom ?? false;
    return { ...o, excluded_top, excluded_bottom, excluded: excluded_top && excluded_bottom };
  });
}

export function sizeOf(model: Model, section: string, isColumn: boolean) {
  const s = model.frameSections.find((f) => f.name === section);
  if (s?.shape === 'Circle') return { Width: s.t3, Depth: s.t3, Shape: 'Circular' };
  if (s) return { Width: s.t2, Depth: s.t3, Shape: 'Rectangular' };
  const [w, d] = isColumn ? [400, 400] : [300, 450]; // FPG's fallbacks
  return {
    Width: w, Depth: d, Shape: 'Rectangular',
    DataWarnings: [`Section size unknown ('${section || 'no section'}'); a default ${w}x${d} mm was assumed.`],
  };
}

export function storyInput(model: Model, story: string): { frames: Frame[]; results: Results } {
  const el = storyElevations(model);
  const top = el[story]?.top ?? 0;
  const demand = (model.beamDesign ?? emptyBeamDesign()).demand;
  const beams = model.beams.filter((b) => b.story === story);
  const cols = model.columns.filter((c) => c.story === story);
  const frames: Frame[] = [];
  const results: Results = {};
  const add = (f: Frame, extra: Record<string, any>) => {
    // JS orders integer-like keys numerically; FPG walks results in insertion order
    if (/^\d+$/.test(f.Name)) throw new Error(`Element id '${f.Name}' is integer-like; beam design needs non-numeric ids`);
    frames.push(f);
    results[f.Name] = { ...f, ...extra };
  };
  for (const b of beams) {
    const z = m(top + (b.dz ?? 0));
    const f: Frame = {
      Name: b.id, Label: b.name ?? b.id, Type: 'Beam',
      Xi: m(b.x1), Yi: m(b.y1), Zi: z, Xj: m(b.x2), Yj: m(b.y2), Zj: z,
      Story_i: pyRound(z, 2), Story_j: pyRound(z, 2), Angle: 0.0,
    };
    const d = demand[b.id];
    const size = sizeOf(model, b.section, false);
    const warnings = [...(size.DataWarnings ?? []), ...(d ? d.DataWarnings ?? [] : [NO_RESULTS])];
    add(f, { ...size, ...ZERO, ...d, ...(warnings.length ? { DataWarnings: warnings } : {}) });
  }
  for (const c of cols) {
    const zi = m((el[c.base ?? c.story]?.bottom ?? 0) + (c.baseDz ?? 0));
    const zj = m(top + (c.dz ?? 0));
    const f: Frame = {
      Name: c.id, Label: c.name ?? c.id, Type: 'Column',
      Xi: m(c.x), Yi: m(c.y), Zi: zi, Xj: m(c.x), Yj: m(c.y), Zj: zj,
      Story_i: pyRound(zi, 2), Story_j: pyRound(zj, 2), Angle: c.angle,
    };
    add(f, sizeOf(model, c.section, true));
  }
  return { frames, results };
}

const AREA: Record<string, string> = { TopRebar: 'TopRebarArea', BotRebar: 'BotRebarArea' };

/** Designed rebar for one story, then the user's overrides with their provided areas.
 *  With `naming`, beams are also named; the merge then changes some beams' bars. */
export function designStory(model: Model, story: string, naming?: NamingOptions): StoryDesign {
  const b = model.beamDesign ?? emptyBeamDesign();
  const { frames, results } = storyInput(model, story);
  const chains = groupCollinearBeams(frames.map((f) => ({ ...f })));
  // a sunk beam is cast lower (FPG excluded_lower_depth_beams)
  const excluded = new Set(model.beams.filter((x) => x.story === story && (x.sink ?? 0) > 0).map((x) => x.id));
  const cat = catalogue(b);
  applyRebarMapping(results, {
    excluded, chains, cat,
    minDiffLongitudinal: b.settings.minDiffLongitudinal,
    minDiffStirrups: b.settings.minDiffStirrups,
    enforce20d: b.settings.enforce20d,
  });
  // custom notations (FPG custom_beam_notations): an assigned beam always carries its definition's bars
  const custom = { customAssign: b.customAssign ?? {}, customOverride: customOverrides(b.customDefs ?? {}, b.customAssign ?? {}, cat) };
  const names = naming && autoMergePass(results, chains, excluded, { minDiffLongitudinal: b.settings.minDiffLongitudinal, cat, ...naming, ...custom });
  for (const [id, fields] of Object.entries(b.overrides)) {
    const r = results[id];
    if (!r) continue;
    for (const [field, value] of Object.entries(fields) as [RebarField, string][]) {
      r[field] = value;
      const [kind, pos] = field.split('_');
      if (kind === 'Stirrup') r[`ShearArea_${pos}_prov`] = getStirrupArea(value);
      else r[`${AREA[kind]}_${pos}`] = getProvAst(value, cat);
    }
  }
  if (names) resyncNotations(names, results, chains, { ...naming, ...custom });
  else custom.customOverride({ beamNames: new Map(), uniqueDesigns: new Map() }, results);
  const chainOf: Record<string, string> = {};
  for (const [name, chain] of Object.entries(chains)) for (const f of chain) chainOf[f.Name] = name;
  const noData = new Set(frames.filter((f) => f.Type === 'Beam' && !b.demand[f.Name]).map((f) => f.Name));
  return { results, frames, chains, chainOf, noData, excluded, ...(names ? { naming: names } : {}) };
}

/** One design per story that holds any of `ids`; ids that are not beams are ignored. */
export function designFor(model: Model, ids: string[]): Map<string, StoryDesign> {
  const want = new Set(ids);
  const out = new Map<string, StoryDesign>();
  for (const b of model.beams) if (want.has(b.id) && !out.has(b.story)) out.set(b.story, designStory(model, b.story));
  return out;
}

/** Changes when anything the design depends on geometrically changes. */
export function geomHash(model: Model): string {
  const beams = model.beams.map((b: Beam) => [b.id, b.story, b.dz ?? 0, b.x1, b.y1, b.x2, b.y2, b.section]);
  const cols = model.columns.map((c: Column) => [c.id, c.story, c.base ?? '', c.dz ?? 0, c.baseDz ?? 0, c.x, c.y, c.section, c.angle]);
  const secs = model.frameSections.map((s) => [s.name, s.shape, s.t2, s.t3]);
  const stories = model.stories.map((s) => [s.name, s.height]);
  const s = JSON.stringify([model.baseElevation, stories, beams, cols, secs]);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${s.length}`;
}

/** Fetched demand no longer matches the model's geometry (fetch again). */
export const isBeamDesignStale = (model: Model): boolean =>
  !!model.beamDesign?.geomHash && model.beamDesign.geomHash !== geomHash(model);

/** Selected beams grouped by collinear chain, each group in chain order (left→right along X,
 *  bottom→top along Y); `col[k]` says a column stands at the joint between beam k and k+1. */
export function beamRows(ids: string[], storyOf: (id: string) => string, designs: Map<string, StoryDesign>) {
  const rows = new Map<string, { ids: string[]; col: boolean[] }>();
  for (const id of ids) {
    const key = `${storyOf(id)}|${designs.get(storyOf(id))?.chainOf[id] ?? id}`;
    if (!rows.has(key)) rows.set(key, { ids: [], col: [] });
    rows.get(key)!.ids.push(id);
  }
  for (const [key, row] of rows) {
    const d = designs.get(key.slice(0, key.indexOf('|')));
    const chain = d?.chains[d.chainOf[row.ids[0]]];
    if (!d || !chain) continue;
    const order = chain.map((f) => f.Name);
    row.ids.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const cols = columnJointSet(floorColumnFrames(d.frames));
    const ends = (id: string) => {
      const f = chain.find((x) => x.Name === id)!;
      return [roundedJoint(f.Xi, f.Yi), roundedJoint(f.Xj, f.Yj)];
    };
    row.col = row.ids.slice(1).map((b, k) => {
      const a = ends(row.ids[k]);
      return ends(b).some((j) => a.includes(j) && cols.has(j));
    });
  }
  return [...rows.values()];
}
