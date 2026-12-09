/**
 * Column joints and the per-beam-line rule re-check: a port of Framing Plan
 * Generator's `framing/checking.py` (check_beam_line without the
 * custom-notation section). Warning texts are byte-identical to FPG's.
 *
 * FPG's sets here (column joints, standalone names, exclusions, the per-beam
 * diameter/leg sets) are only counted or tested for membership; the one set it
 * prints goes through sorted() first (pyIntList), so order cannot leak.
 */
import type { Frame } from './chains';
import { isExcluded, pyFmt0, roundedJoint, type Results } from './detailing';
import {
  RebarCombo,
  beamOrientation,
  getAllowedMiddleOptions,
  getAllowedMiddleOptionsBilateral,
  getBaseDia,
  getColumnDimParallelToBeam,
  getLayerDias,
  getMaxBarDiaInComb,
  getProvAst,
  getStirrupDia,
  getStirrupLegs,
  getStirrupSpacing,
  meetsRule8,
} from './rebar';

export type CheckState = { chains: Record<string, Frame[]>; results: Results; frames: Frame[]; excluded: Set<string> };

export const floorColumnFrames = (frames: Frame[] | null | undefined): Frame[] => (frames ?? []).filter((f) => f.Type === 'Column');

/** The snapped joints carrying a column (by the column's i end, as FPG). */
export const columnJointSet = (cols: Frame[]): Set<string> => new Set(cols.map((c) => roundedJoint(c.Xi, c.Yi)));

/** The column at a snapped joint; where two stand there, the lower one governs. */
export function findColumnAtJoint(joint: string, cols: Frame[]): Frame | null {
  const matches = cols.filter((c) => roundedJoint(c.Xi, c.Yi) === joint);
  if (!matches.length) return null;
  if (matches.length > 1) matches.sort((a, b) => (a.Zi + a.Zj) / 2.0 - (b.Zi + b.Zj) / 2.0);
  return matches[0];
}

/** A beam line in drawing order with the column at each joint spliced in. */
export function beamLineElements(chain: Frame[], floorColumns: Frame[]): Frame[] {
  const elements: Frame[] = [];
  if (chain.length) {
    const start = findColumnAtJoint(roundedJoint(chain[0].Xi, chain[0].Yi), floorColumns);
    if (start) elements.push(start);
  }
  for (const beam of chain) {
    elements.push(beam);
    const end = findColumnAtJoint(roundedJoint(beam.Xj, beam.Yj), floorColumns);
    if (end) elements.push(end);
  }
  return elements;
}

/** Python `str(sorted(list(s)))` for a set of ints: "[16, 20]". */
const pyIntList = (s: Set<number>) => `[${[...s].sort((a, b) => a - b).join(', ')}]`;
const isSubset = (a: Set<number>, b: Set<number>) => [...a].every((x) => b.has(x));
const noSpace = (s: string) => s.replaceAll(' ', '');

/**
 * Re-check one beam line against the detailing rules after manual edits.
 * Returns [label, warnings] for each failing beam, in line order.
 */
export const checkBeamLine = (state: CheckState, lineName: string): [string, string[]][] =>
  checkBeamLineByName(state, lineName).map(([label, w]) => [label, w]);

/** As checkBeamLine, with the frame Name as a third element (labels can repeat; names cannot). */
export function checkBeamLineByName(state: CheckState, lineName: string): [string, string[], string][] {
  const chain = state.chains[lineName];
  const results = state.results;
  const floorColumns = floorColumnFrames(state.frames);
  const columnJoints = columnJointSet(floorColumns);
  const elements = beamLineElements(chain, floorColumns);

  const standalone = new Set<string>();
  for (const [chainName, c] of Object.entries(state.chains))
    if (chainName.startsWith('Standalone Beam')) for (const b of c) standalone.add(b.Name);
  for (const b of state.frames) if (b.Type === 'Beam' && Math.abs((b.Zi ?? 0.0) - (b.Zj ?? 0.0)) > 0.3) standalone.add(b.Name);
  const linked = (a: Frame, b: Frame) =>
    isExcluded(a.Name, state.excluded) === isExcluded(b.Name, state.excluded) && !standalone.has(a.Name) && !standalone.has(b.Name);

  const allErrors: [string, string[], string][] = [];
  elements.forEach((f, idx) => {
    if (f.Type !== 'Beam') return;
    const r = results[f.Name] ?? {};
    const warnings: string[] = (r.DataWarnings ?? []).map((m: string) => `• [Data] ${m}`);

    // --- Top rebar ---
    const tI: string = r.TopRebar_i ?? '3#12';
    const tM: string = r.TopRebar_mid ?? '3#12';
    const tJ: string = r.TopRebar_j ?? '3#12';
    const [diaI, diaM, diaJ] = [getBaseDia(tI), getBaseDia(tM), getBaseDia(tJ)];
    if (new Set([diaI, diaM, diaJ]).size > 1)
      warnings.push(`• [Rule 1] Top rebar diameters are not from the same family (Left: ${diaI}mm, Middle: ${diaM}mm, Right: ${diaJ}mm).`);

    const allowedLeft = getAllowedMiddleOptions(tI);
    const tMClean = noSpace(tM.replaceAll(' (Insufficient!)', ''));
    if (!allowedLeft.map(noSpace).includes(tMClean))
      warnings.push(`• [Rule 9] Top Middle rebar '${tM}' is not a valid subset of Left support '${tI}' (allowed: ${allowedLeft.join(', ')}).`);
    const allowedBilateral = getAllowedMiddleOptionsBilateral(tI, tJ);
    if (!allowedBilateral.map(noSpace).includes(tMClean))
      warnings.push(`• [Rule 14] Top Middle rebar '${tM}' is not compatible with both supports (Left: '${tI}', Right: '${tJ}'). Allowed: ${allowedBilateral.join(', ')}.`);

    // --- Bottom rebar ---
    const botI: string = r.BotRebar_i ?? '3#12';
    const botM: string = r.BotRebar_mid ?? '3#12';
    const botJ: string = r.BotRebar_j ?? '3#12';
    if (botI !== botM || botM !== botJ)
      warnings.push(`• [Rule 2] Bottom rebars must be identical across Left, Middle, and Right (Left: '${botI}', Middle: '${botM}', Right: '${botJ}').`);

    // getProvAst reads only comb -> ast, which no exclusion setting changes, so the default catalogue serves
    const maxTopArea = Math.max(getProvAst(tI), getProvAst(tJ));
    const botIArea = getProvAst(botI);
    if (botIArea < 0.5 * maxTopArea)
      warnings.push(`• [Rule 5] Bottom reinforcement area (${pyFmt0(botIArea)} mm²) is less than 50% of maximum Top support reinforcement area (${pyFmt0(0.5 * maxTopArea)} mm²).`);
    const topMArea = getProvAst(tM);
    if (topMArea < 0.25 * maxTopArea)
      warnings.push(`• [Rule 15] Top Middle reinforcement area (${pyFmt0(topMArea)} mm²) is less than 25% of maximum Top support reinforcement area (${pyFmt0(0.25 * maxTopArea)} mm²).`);

    // --- Stirrups ---
    const sI: string = r.Stirrup_i ?? '#8@150 2L';
    const sM: string = r.Stirrup_mid ?? '#8@150 2L';
    const sJ: string = r.Stirrup_j ?? '#8@150 2L';
    if ([sI, sM, sJ].some((x) => x && x.includes('3L')) && !meetsRule8(tM))
      warnings.push(`• [Rule 8] Since a 3-leg (3L) stirrup is used, the Top Middle span must have exactly 3 bars in its outer layer (T1) (currently: '${tM}').`);
    const [sdI, sdM, sdJ] = [sI, sM, sJ].map(getStirrupDia);
    if (new Set([sdI, sdM, sdJ]).size > 1)
      warnings.push(`• [Rule 10] Stirrup diameters are not identical across Left, Middle, and Right (Left: #${sdI}, Middle: #${sdM}, Right: #${sdJ}).`);
    const [slI, slM, slJ] = [sI, sM, sJ].map(getStirrupLegs);
    if (new Set([slI, slM, slJ]).size > 1)
      warnings.push(`• [Rule 11] Stirrup leg counts (2L/3L) are not identical across Left, Middle, and Right (Left: ${slI}, Middle: ${slM}, Right: ${slJ}). You cannot mix 2L and 3L within the same beam.`);

    const has12 = ['TopRebar_i', 'TopRebar_mid', 'TopRebar_j', 'BotRebar_i', 'BotRebar_mid', 'BotRebar_j'].some((k) => {
      const comb = r[k] ?? '';
      return comb && comb !== 'None' && RebarCombo.parse(comb).dias.has(12);
    });

    // Rule 4: 80-100 mm c/c next to a column (80-90 with 12 dia bars)
    const spacingRule = (s: string, side: string) => {
      if (!s) return;
      const sp = getStirrupSpacing(s);
      if (has12) {
        if (!(sp >= 80 && sp <= 90))
          warnings.push(`• [Rule 4 Override] Stirrup spacing at the ${side} support (adjacent to Column) must be between 80 and 90 mm c/c due to 12 dia longitudinal rebar (currently: '${s}').`);
      } else if (!(sp >= 80 && sp <= 100))
        warnings.push(`• [Rule 4] Stirrup spacing at the ${side} support (adjacent to Column) must be between 80 and 100 mm c/c (currently: '${s}').`);
    };
    if (columnJoints.has(roundedJoint(f.Xi ?? 0.0, f.Yi ?? 0.0))) spacingRule(sI, 'Left');
    if (columnJoints.has(roundedJoint(f.Xj ?? 0.0, f.Yj ?? 0.0))) spacingRule(sJ, 'Right');

    // --- Rule 3: joint cohesion, skipped across stepped/standalone or excluded breaks ---
    if (idx > 0) {
      const prev = elements[idx - 1];
      const viaCol = prev.Type === 'Column' && idx > 1 ? prev : null;
      const prevBeam = prev.Type === 'Beam' ? prev : viaCol ? elements[idx - 2] : null;
      if (prevBeam && prevBeam.Type === 'Beam' && linked(prevBeam, f)) {
        const prevRight: string = (results[prevBeam.Name] ?? {}).TopRebar_j ?? '3#12';
        const currLeft: string = r.TopRebar_i ?? '3#12';
        const where = viaCol ? `above Column ${viaCol.Label}` : '(Secondary Beam Joint)';
        if (noSpace(prevRight) !== noSpace(currLeft))
          warnings.push(`• [Rule 3] Joint Cohesion Violation ${where}: Left beam ${prevBeam.Label}'s Top Right rebar ('${prevRight}') must be identical to current beam ${f.Label}'s Top Left rebar ('${currLeft}').`);
        const prevL1 = getLayerDias(prevRight)[0];
        const currL1 = getLayerDias(currLeft)[0];
        if (!isSubset(currL1, prevL1))
          warnings.push(`• [Rule 3] Joint Compatibility Violation${viaCol ? '' : ' (Secondary Beam Joint)'}: Current beam ${f.Label}'s Top Left rebar '${currLeft}' requires diameter(s) ${pyIntList(currL1)} in Layer 1, but preceding beam ${prevBeam.Label}'s Top Right rebar '${prevRight}' only has diameter(s) ${pyIntList(prevL1)} in Layer 1.`);
      }
    }
    if (idx < elements.length - 1) {
      const next = elements[idx + 1];
      const viaCol = next.Type === 'Column' && idx < elements.length - 2 ? next : null;
      const nextBeam = next.Type === 'Beam' ? next : viaCol ? elements[idx + 2] : null;
      if (nextBeam && nextBeam.Type === 'Beam' && linked(f, nextBeam)) {
        const nextLeft: string = (results[nextBeam.Name] ?? {}).TopRebar_i ?? '3#12';
        const currRight: string = r.TopRebar_j ?? '3#12';
        const where = viaCol ? `above Column ${viaCol.Label}` : '(Secondary Beam Joint)';
        if (noSpace(currRight) !== noSpace(nextLeft))
          warnings.push(`• [Rule 3] Joint Cohesion Violation ${where}: Current beam ${f.Label}'s Top Right rebar ('${currRight}') must be identical to right beam ${nextBeam.Label}'s Top Left rebar ('${nextLeft}').`);
        const currL1 = getLayerDias(currRight)[0];
        const nextL1 = getLayerDias(nextLeft)[0];
        if (!isSubset(nextL1, currL1))
          warnings.push(`• [Rule 3] Joint Compatibility Violation${viaCol ? '' : ' (Secondary Beam Joint)'}: Succeeding beam ${nextBeam.Label}'s Top Left rebar '${nextLeft}' requires diameter(s) ${pyIntList(nextL1)} in Layer 1, but current beam ${f.Label}'s Top Right rebar ('${currRight}') only has diameter(s) ${pyIntList(currL1)} in Layer 1.`);
      }
    }

    // --- IS 13920 20d rule at each supporting column ---
    const orient = beamOrientation((f.Xj ?? 0.0) - (f.Xi ?? 0.0), (f.Yj ?? 0.0) - (f.Yi ?? 0.0));
    const columnRule = (keys: string[], x: number, y: number, side: string) => {
      let maxDia = 0;
      for (const k of keys) {
        const comb = r[k] ?? '';
        if (comb && comb !== 'None') maxDia = Math.max(maxDia, getMaxBarDiaInComb(comb));
      }
      if (maxDia <= 0) return;
      const col = findColumnAtJoint(roundedJoint(x, y), floorColumns);
      if (!col) return;
      const colRes = results[col.Name];
      if (!colRes || !Object.keys(colRes).length) return;
      for (const m of colRes.DataWarnings ?? []) warnings.push(`• [Data] Column '${col.Label}': ${m}`);
      const dim = getColumnDimParallelToBeam(colRes, orient);
      if (dim && dim < 20 * maxDia)
        warnings.push(`• [IS 13920 20d Rule] ${side} Column '${col.Label}' dimension (${pyFmt0(dim)} mm) is less than 20 * largest ${side.toLowerCase()} bar dia (${20 * maxDia} mm for #${maxDia}).`);
    };
    columnRule(['TopRebar_i', 'BotRebar_i'], f.Xi ?? 0.0, f.Yi ?? 0.0, 'Left');
    columnRule(['TopRebar_j', 'BotRebar_j'], f.Xj ?? 0.0, f.Yj ?? 0.0, 'Right');

    if (warnings.length) allErrors.push([f.Label as string, warnings, f.Name]);
  });
  return allErrors;
}
