// Framing plan sheets, as FPG's generate_framing_plan_pdf: per story a main plan and, when some beams sit
// more than 300 mm below the main level, a second "stepped down" plan. Drawn by the plan-sheet engine.
import { columnOn, type Beam, type Model } from '../model/types';
import { beamLine, beamText, boxOf, colPoly, gridPrims, type Drawing, type LegendGroup, type Prim } from '../export/sheets';
import { designStory } from './design';
import type { NamingOptions } from './engine/notations';

const BEAM = '#334155',
  COL = '#0F172A',
  RED = '#DC2626',
  NO = '#64748B';
const STEP = 300; // mm below the main level (FPG: 0.3 m)

/** Beams of a story split as FPG does: the main level is the commonest beam level; a sunk (cast lower) beam stays on the main plan. */
export function splitStepped(beams: Beam[]): { main: Beam[]; stepped: Beam[] } {
  const n = new Map<number, number>();
  const lv = (b: Beam) => Math.round((b.dz ?? 0) / 10) * 10; // FPG rounds levels to 0.01 m
  for (const b of beams) n.set(lv(b), (n.get(lv(b)) ?? 0) + 1);
  const main = [...n].reduce((a, c) => (c[1] > a[1] ? c : a), [0, -1])[0]; // ties: first seen, as Counter.most_common
  const low = (b: Beam) => !((b.sink ?? 0) > 0) && (b.dz ?? 0) < main - STEP;
  return { main: beams.filter((b) => !low(b)), stepped: beams.filter(low) };
}

/** Framing plan drawings of `stories` (model order): main, then stepped if any. `info` lines go in the legend (model, date). */
export function framingDrawings(m: Model, stories: string[], naming: NamingOptions, info: string[]): Drawing[] {
  const grids = gridPrims(m);
  const out: Drawing[] = [];
  for (const s of m.stories.filter((x) => stories.includes(x.name))) {
    const beams = m.beams.filter((b) => b.story === s.name);
    if (!beams.length) continue;
    const { results, naming: names } = designStory(m, s.name, naming);
    const cols = m.columns.filter((c) => columnOn(m, c, s.name));
    const colPrims = cols.map((c) => colPoly(m, c, COL));
    const flagged = (b: Beam) => !!results[b.id]?.AnchorageReviewFlag;
    const { main, stepped } = splitStepped(beams);
    const sheet = (title: string, bs: Beam[]): Drawing => {
      const prims: Prim[] = [
        ...grids,
        ...bs.map((b) => beamLine(b, BEAM, 0.6)),
        ...colPrims,
        // FPG: "*" and red where a bar is over the IS 13920 20d anchorage limit; the beam number in grey
        ...bs.map((b) => {
          const name = names?.beamNames.get(b.id) ?? b.name ?? '';
          return beamText(b, flagged(b) ? `${name} *` : name, flagged(b) ? RED : COL);
        }),
        ...bs.filter((b) => b.name).map((b): Prim => ({ ...(beamText(b, b.name!, NO) as Extract<Prim, { t: 'text' }>), size: 2 })),
      ];
      const legend: LegendGroup[] = [
        { title: 'BEAMS', rows: [{ kind: 'line', color: BEAM, label: ['Notation (bold)', 'Beam no. (grey)'], sub: `${bs.length} nos` }] },
        ...(bs.some(flagged) ? [{ title: 'REVIEW', rows: [{ kind: 'line' as const, color: RED, label: ['* Bar over IS 13920 20d', 'column anchorage limit:', 'verify joint anchorage'] }] }] : []),
        ...(cols.length ? [{ title: 'COLUMNS', rows: [{ kind: 'rect' as const, color: COL, label: ['Column'], sub: `${cols.length} nos` }] }] : []),
        { title: 'DRAWING', rows: [{ kind: 'line', color: '#ffffff', label: info }] },
      ];
      return { title, region: s.name, stories: [s.name], underlay: [], prims, box: boxOf([...grids, ...beams.map((b) => beamLine(b, BEAM, 0)), ...colPrims]), legend };
    };
    out.push(sheet('FRAMING PLAN', main));
    // shortcut: FPG always prints page 2 ("no stepped down beams"); here it is left out when empty
    if (stepped.length) out.push(sheet('FRAMING PLAN - STEPPED DOWN BEAMS', stepped));
  }
  return out;
}
