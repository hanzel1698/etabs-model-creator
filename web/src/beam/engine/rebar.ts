/**
 * The rebar and stirrup catalogue, RebarCombo, and the bar/stirrup selectors.
 *
 * A 1:1 port of Framing Plan Generator's `framing/rebar.py` (lines 221-1125),
 * function by function in the same order. Python semantics are mirrored where
 * they can change an answer: banker's `round()` (pyRound), stable sorts on tuple
 * keys, `max`/`min` keeping the first of equals, in-place `list.sort`, regex
 * behaviour of `_BAR_GROUP`/`_LAYER_MARK`, and float formatting.
 *
 * FPG reads a module-global `REBAR_OPTIONS`; here every function that reads it
 * takes the catalogue as its last parameter, defaulting to DEFAULT_REBAR_OPTIONS.
 * Skipped as UI-only: exclusions persistence, settings import, the custom
 * layer form, column_sketch and the regen_* helpers.
 */

export type RebarOption = {
  comb: string;
  ast: number;
  type: 'mid' | 'both' | 'top' | 'bot' | string;
  excluded?: boolean;
  excluded_top?: boolean;
  excluded_bottom?: boolean;
};

export type StirrupOption = { spacing: string; legs: string; area: number };

/** A column design result as FPG's beam pass reads it. */
export type ColumnResult = { Width?: number; Depth?: number; Shape?: string; Angle?: number | null };

// ─── Python helpers ───────────────────────────────────────────────────────

/** Python's `round(x, n)` on a float: correctly rounded, exact ties to even. */
export function pyRound(x: number, n = 0): number {
  if (!Number.isFinite(x) || Math.abs(x) >= 1e21) return x;
  const abs = Math.abs(x);
  const exact = abs.toFixed(100); // exact for |x| ≥ 2^-48; ties need |x| ≥ 5e-(n+1)
  const dot = exact.indexOf('.');
  const kept = exact.slice(0, dot + 1 + n);
  const rest = exact.slice(dot + 1 + n);
  const lastDigit = Number(kept.replace('.', '').slice(-1));
  // toFixed rounds exact ties away from zero; Python takes the even neighbour.
  const r = /^50*$/.test(rest) && lastDigit % 2 === 0 ? Number(kept.replace(/\.$/, '')) : Number(abs.toFixed(n));
  return x < 0 || Object.is(x, -0) ? -r : r;
}

/** Python's `repr()` of a float: "1.0", "-0.0", "0.33", "1e+16", "1.5e-05". */
export function pyFloatRepr(x: number): string {
  if (Object.is(x, -0)) return '-0.0';
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
  const abs = Math.abs(x);
  if (abs !== 0 && (abs >= 1e16 || abs < 1e-4)) {
    const [mant, exp] = x.toExponential().split('e');
    const e = Number(exp);
    return `${mant}e${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
  }
  return Number.isInteger(x) ? `${x}.0` : String(x);
}

/** Python `str.split()` with no separator. */
const pySplit = (s: string): string[] => s.split(/\s+/).filter((p) => p !== '');

/** Python `float(s)`, or null where Python raises ValueError. */
function pyFloat(s: string): number | null {
  const t = s.trim();
  if (/^[+-]?(inf(inity)?|nan)$/i.test(t)) return Number(t.replace(/inf(inity)?/i, 'Infinity').replace(/nan/i, 'NaN'));
  const num = /^[+-]?(\d(_?\d)*(\.(\d(_?\d)*)?)?|\.\d(_?\d)*)([eE][+-]?\d(_?\d)*)?$/;
  return num.test(t) ? Number(t.replace(/_/g, '')) : null;
}

/** Python `int(s)`, or null where Python raises ValueError. */
export function pyInt(s: string): number | null {
  const t = s.trim();
  return /^[+-]?\d(_?\d)*$/.test(t) ? Number(t.replace(/_/g, '')) : null;
}

/** Python tuple comparison over numbers. */
export function cmpTuple(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return a.length - b.length;
}

/** Python `list.sort(key=...)`: in place and stable (Array.prototype.sort is stable). */
export function sortByKey<T>(xs: T[], key: (x: T) => number | readonly number[]): T[] {
  const k = (x: T) => {
    const v = key(x);
    return typeof v === 'number' ? [v] : v;
  };
  return xs.sort((a, b) => cmpTuple(k(a), k(b)));
}

const stripInsufficient = (s: string) => s.replaceAll(' (Insufficient!)', '');

// ─── Catalogue (load_rebar_options with no user exclusions file) ─────────

const FALLBACK: RebarOption[] = [
  { comb: '2#12', ast: 226.0, type: 'mid' },
  { comb: '3#12', ast: 339.0, type: 'both' },
  { comb: '2#16', ast: 402.0, type: 'mid' },
  { comb: '2#16+1#12', ast: 515.0, type: 'both' },
  { comb: '3#16', ast: 603.0, type: 'both' },
  { comb: '2#20', ast: 628.0, type: 'mid' },
  { comb: '2#20+1#16', ast: 829.0, type: 'both' },
  { comb: '3#16(B1)+2#12(B2)', ast: 829.0, type: 'bot' },
  { comb: '3#16(T1)+2#12(T2)', ast: 829.0, type: 'top' },
  { comb: '3#20', ast: 942.0, type: 'both' },
  { comb: '3#16(T1)+3#12(T2)', ast: 942.0, type: 'top' },
  { comb: '2#25', ast: 981.0, type: 'mid' },
  { comb: '3#16(B1)+2#16(B2)', ast: 1005.0, type: 'bot' },
  { comb: '3#16(T1)+2#16(T2)', ast: 1005.0, type: 'top' },
  { comb: '3#20(T1)+2#12(T2)', ast: 1168.0, type: 'top' },
  { comb: '3#20(B1)+2#12(B2)', ast: 1168.0, type: 'bot' },
  { comb: '2#25+1#16', ast: 1182.0, type: 'both' },
  { comb: '3#16(B1)+3#16(B2)', ast: 1206.0, type: 'bot' },
  { comb: '3#16(T1)+3#16(T2)', ast: 1206.0, type: 'top' },
  { comb: '3#16(T1)+2#20(T2)', ast: 1231.0, type: 'top' },
  { comb: '2#20 + 1#16 (T1)+2#16 (T2)', ast: 1231.0, type: 'top' },
  { comb: '4#20', ast: 1256.0, type: 'both' },
  { comb: '3#20(B1)+2#16(B2)', ast: 1344.0, type: 'bot' },
  { comb: '3#20(T1)+2#16(T2)', ast: 1344.0, type: 'top' },
  { comb: '2#25+2#16', ast: 1383.0, type: 'both' },
  { comb: '3#25', ast: 1472.0, type: 'both' },
  { comb: '3#20(B1)+3#16(B2)', ast: 1545.0, type: 'bot' },
  { comb: '3#20(T1)+3#16(T2)', ast: 1545.0, type: 'top' },
  { comb: '3#20(B1)+2#20(B2)', ast: 1570.0, type: 'bot' },
  { comb: '3#20(T1)+2#20(T2)', ast: 1570.0, type: 'top' },
  { comb: '3#25(B1)+2#16(B2)', ast: 1874.0, type: 'bot' },
  { comb: '3#25(T1)+2#16(T2)', ast: 1874.0, type: 'top' },
  { comb: '3#20(B1)+3#20(B2)', ast: 1884.0, type: 'bot' },
  { comb: '3#20(T1)+3#20(T2)', ast: 1884.0, type: 'top' },
  { comb: '4#25', ast: 1963.0, type: 'both' },
  { comb: '3#25(B1)+2#20(B2)', ast: 2100.0, type: 'bot' },
  { comb: '3#25(T1)+2#20(T2)', ast: 2100.0, type: 'top' },
  { comb: '3#25(B1)+3#20(B2)', ast: 2414.0, type: 'bot' },
  { comb: '3#25(T1)+3#20(T2)', ast: 2414.0, type: 'top' },
  { comb: '3#25(B1)+2#25(B2)', ast: 2453.0, type: 'bot' },
  { comb: '3#25(T1)+2#25(T2)', ast: 2453.0, type: 'top' },
  { comb: '4#25(B1)+2#20(B2)', ast: 2591.0, type: 'bot' },
  { comb: '3#25(T1)+3#25(T2)', ast: 2944.0, type: 'top' },
  { comb: '4#25(T1)+2#25(T2)', ast: 2944.0, type: 'top' },
  { comb: '4#25(T1)+4#20(T2)', ast: 3219.0, type: 'top' },
  { comb: '4#25(T1)+2#25+2#20(T2)', ast: 3572.0, type: 'top' },
  { comb: '4#25(B1)+4#25(B2)+2#25(B3)', ast: 4906.0, type: 'bot' },
  { comb: '4#25(T1)+4#25(T2)+2#25(T3)', ast: 4906.0, type: 'top' },
];

// FPG's out-of-the-box exclusions (from an ETABS rebar settings export): kept
// out of automatic suggestions, still offered in manual override dropdowns.
const DEFAULT_EXCLUDED_TOP = new Set([
  '2#16+1#12', '3#16(T1)+2#12(T2)', '3#16(T1)+3#12(T2)', '3#20(T1)+2#12(T2)', '2#25+1#16',
  '3#16(T1)+2#20(T2)', '2#20 + 1#16 (T1)+2#16 (T2)', '4#20', '2#25+2#16', '4#25',
  '4#25(T1)+2#25(T2)', '4#25(T1)+4#20(T2)', '4#25(T1)+2#25+2#20(T2)', '4#25(T1)+4#25(T2)+2#25(T3)',
]);
const DEFAULT_EXCLUDED_BOTTOM = new Set([
  '2#12', '2#16', '2#16+1#12', '2#20', '3#16(B1)+2#12(B2)', '2#25', '3#20(B1)+2#12(B2)',
  '2#25+1#16', '4#20', '2#25+2#16', '4#25', '4#25(B1)+2#20(B2)', '4#25(B1)+4#25(B2)+2#25(B3)',
]);

// Frozen: callers share it, and choosePreferredMiddleOption sorts its argument in place.
export const DEFAULT_REBAR_OPTIONS: readonly Readonly<RebarOption>[] = Object.freeze(
  FALLBACK.map((o) => {
    const excluded_top = DEFAULT_EXCLUDED_TOP.has(o.comb);
    const excluded_bottom = DEFAULT_EXCLUDED_BOTTOM.has(o.comb);
    return Object.freeze({ ...o, excluded_top, excluded_bottom, excluded: excluded_top && excluded_bottom });
  }),
);

// ─── RebarCombo ───────────────────────────────────────────────────────────

const BAR_GROUP = /(\d+)#(\d+)/;
const LAYER_MARK = /\([TB](\d)\)/;

/** [count, dia, layer] */
export type BarGroup = readonly [number, number, number];

/**
 * A longitudinal rebar string such as "3#16(T1)+2#12(T2)", parsed once.
 *
 * `groups` is in written order. A layer marker covers every unmarked group
 * before it, so "3#16+2#12(T1)+2#20(T2)" puts 3#16 and 2#12 both in layer 1.
 * With no markers at all, everything is layer 1.
 */
export class RebarCombo {
  constructor(readonly groups: readonly BarGroup[] = []) {}

  static parse(text: string | null | undefined): RebarCombo {
    const clean = stripInsufficient(String(text || '')).replaceAll(' ', '');
    if (clean === '' || clean === 'None') return new RebarCombo();
    const groups: BarGroup[] = [];
    let pending: [number, number][] = [];
    let layer = 1;
    for (const part of clean.split('+')) {
      const m = BAR_GROUP.exec(part);
      if (!m) continue;
      pending.push([Number(m[1]), Number(m[2])]);
      const mark = LAYER_MARK.exec(part);
      if (mark) {
        layer = Number(mark[1]);
        for (const [c, d] of pending) groups.push([c, d, layer]);
        pending = [];
      }
    }
    // unmarked groups after the last marker stay in that marker's layer
    for (const [c, d] of pending) groups.push([c, d, layer]);
    return new RebarCombo(groups);
  }

  get totalBars(): number {
    return this.groups.reduce((s, [c]) => s + c, 0);
  }
  get baseDia(): number {
    return this.groups.length ? this.groups[0][1] : 0;
  }
  get maxDia(): number {
    return this.groups.reduce((m, [, d]) => (d > m ? d : m), this.groups.length ? this.groups[0][1] : 0);
  }
  get dias(): Set<number> {
    return new Set(this.groups.map(([, d]) => d));
  }
  get area(): number {
    return this.groups.reduce((s, [c, d]) => s + (c * Math.PI * d * d) / 4.0, 0);
  }
  layerDias(layer: number): Set<number> {
    return new Set(this.groups.filter(([, , l]) => l === layer).map(([, d]) => d));
  }
  /** {dia: bars} within one layer, in first-seen order. */
  layerBarCounts(layer: number): Map<number, number> {
    const counts = new Map<number, number>();
    for (const [c, d, l] of this.groups) if (l === layer) counts.set(d, (counts.get(d) ?? 0) + c);
    return counts;
  }
}

// ─── Provided areas ───────────────────────────────────────────────────────

/**
 * The steel area a rebar combination provides, in mm2: the table first, then
 * the arithmetic. A string naming no bars scores zero, never a plausible area.
 */
export function getProvAst(comb: string | null | undefined, cat: readonly RebarOption[] = DEFAULT_REBAR_OPTIONS): number {
  if (!comb || comb === 'None') return 0.0;
  const clean = stripInsufficient(String(comb)).trim();
  for (const opt of cat) if (opt.comb === clean) return Number(opt.ast);
  return RebarCombo.parse(clean).area;
}

/** Provided shear area (mm2/m) of a stirrup such as "#8@150 2L"; no legs reads as 2L. */
export function getStirrupArea(comb: string | null | undefined): number {
  if (!comb || comb === 'None') return 0.0;
  const parts = pySplit(stripInsufficient(String(comb)).trim());
  if (!parts.length) return 0.0;
  const spacing = parts[0];
  const legs = parts.length >= 2 ? parts[1] : '2L';
  for (const opt of STIRRUP_OPTIONS) if (opt.spacing === spacing && opt.legs === legs) return Number(opt.area);
  // Not in the table (e.g. 4L, or another spacing): compute it. Matching the
  // spacing alone would hand a 4L stirrup the 2L area.
  const match = /#(\d+)@(\d+)/.exec(spacing);
  if (!match) return 0.0;
  let numLegs = 2.0;
  if (legs.endsWith('L')) numLegs = pyFloat(legs.slice(0, -1)) ?? numLegs;
  const dia = Number(match[1]);
  const sp = Number(match[2]);
  return (numLegs * ((Math.PI * dia * dia) / 4.0) * 1000.0) / sp;
}

export const STIRRUP_OPTIONS: StirrupOption[] = [
  { spacing: '#8@75', legs: '2L', area: 1340 },
  { spacing: '#8@80', legs: '2L', area: 1256 },
  { spacing: '#8@90', legs: '2L', area: 1116 },
  { spacing: '#8@100', legs: '2L', area: 1005 },
  { spacing: '#8@110', legs: '2L', area: 913 },
  { spacing: '#8@120', legs: '2L', area: 837 },
  { spacing: '#8@130', legs: '2L', area: 773 },
  { spacing: '#8@140', legs: '2L', area: 718 },
  { spacing: '#8@150', legs: '2L', area: 670 },
  { spacing: '#8@75', legs: '3L', area: 2010 },
  { spacing: '#8@80', legs: '3L', area: 1884 },
  { spacing: '#8@90', legs: '3L', area: 1675 },
  { spacing: '#8@100', legs: '3L', area: 1507 },
  { spacing: '#8@110', legs: '3L', area: 1370 },
  { spacing: '#8@120', legs: '3L', area: 1256 },
  { spacing: '#8@130', legs: '3L', area: 1159 },
  { spacing: '#8@140', legs: '3L', area: 1077 },
  { spacing: '#8@150', legs: '3L', area: 1005 },
  { spacing: '#10@75', legs: '2L', area: 2093 },
  { spacing: '#10@80', legs: '2L', area: 1963 },
  { spacing: '#10@90', legs: '2L', area: 1744 },
  { spacing: '#10@100', legs: '2L', area: 1570 },
  { spacing: '#10@110', legs: '2L', area: 1427 },
  { spacing: '#10@120', legs: '2L', area: 1308 },
  { spacing: '#10@130', legs: '2L', area: 1208 },
  { spacing: '#10@140', legs: '2L', area: 1121 },
  { spacing: '#10@150', legs: '2L', area: 1047 },
  { spacing: '#10@75', legs: '3L', area: 3140 },
  { spacing: '#10@80', legs: '3L', area: 2944 },
  { spacing: '#10@90', legs: '3L', area: 2617 },
  { spacing: '#10@100', legs: '3L', area: 2355 },
  { spacing: '#10@110', legs: '3L', area: 2141 },
  { spacing: '#10@120', legs: '3L', area: 1963 },
  { spacing: '#10@130', legs: '3L', area: 1812 },
  { spacing: '#10@140', legs: '3L', area: 1682 },
  { spacing: '#10@150', legs: '3L', area: 1570 },
];

/** '2#16+1#12' -> 16; '3#20(T1)+2#12(T2)' -> 20; 'None' -> 0. */
export const getBaseDia = (comb: string | null | undefined): number => RebarCombo.parse(comb).baseDia;

/** '3#12' -> 3; '2#16+1#12' -> 3; '3#16(T1)+3#12(T2)' -> 6. */
export const countTotalBars = (comb: string | null | undefined): number => RebarCombo.parse(comb).totalBars;

/**
 * Area ascending; at equal area prefer single layer, then uniform diameter,
 * then fewer bars. (ast, has_l2, has_mixed, num_bars)
 */
export function rebarSortKey(x: RebarOption): [number, number, number, number] {
  const comb = x.comb;
  const hasL2 = comb.includes('T2') || comb.includes('B2') ? 1 : 0;
  const hasMixed = comb.includes('+') ? 1 : 0;
  return [Number(x.ast), hasL2, hasMixed, countTotalBars(comb)];
}

// ─── Beam card dropdowns ──────────────────────────────────────────────────

export type RebarChoices = { topSupport: string[]; topMid: string[]; bottom: string[]; stirrups: string[] };

/**
 * What each station of a beam card may be set to by hand: anything the
 * generator itself could have picked there, lightest first, minus exclusions.
 * Type "mid" (2#12..2#25) is offered at the top middle only; layer markers
 * keep (T..)/(B..) layouts to their own face even when typed "both".
 */
export function beamCardRebarChoices(
  rebarOptions: readonly RebarOption[] = DEFAULT_REBAR_OPTIONS,
  stirrupOptions: StirrupOption[] = STIRRUP_OPTIONS,
): RebarChoices {
  const byArea = sortByKey([...rebarOptions], (o) => o.ast);
  const usable = (o: RebarOption, face: 'top' | 'bottom') => {
    if (o.excluded ?? false) return false;
    if (face === 'bottom') return !(o.excluded_bottom ?? false) && !o.comb.includes('(T');
    return !(o.excluded_top ?? false) && !o.comb.includes('(B');
  };
  const type = (o: RebarOption) => o.type ?? 'both';
  return {
    topSupport: byArea.filter((o) => usable(o, 'top') && ['both', 'top'].includes(type(o))).map((o) => o.comb),
    topMid: byArea.filter((o) => usable(o, 'top') && ['both', 'top', 'mid'].includes(type(o))).map((o) => o.comb),
    bottom: byArea.filter((o) => usable(o, 'bottom') && ['both', 'bot'].includes(type(o))).map((o) => o.comb),
    stirrups: stirrupOptions.map((o) => `${o.spacing} ${o.legs}`),
  };
}

/** The list a given results rebar field (TopRebar_i, BotRebar_mid, Stirrup_j...) may be set to. */
export function choicesForField(choices: RebarChoices, field: string): string[] {
  if (field.startsWith('Stirrup')) return choices.stirrups;
  if (field.startsWith('Bot')) return choices.bottom;
  return field.endsWith('_mid') ? choices.topMid : choices.topSupport;
}

/** beam_card_rebar_choices + choices_for_field in one call. */
export const cellChoices = (field: string, cat: readonly RebarOption[] = DEFAULT_REBAR_OPTIONS): string[] =>
  choicesForField(beamCardRebarChoices(cat), field);

// ─── Layer queries ────────────────────────────────────────────────────────

/** Bar diameters in layer 1 and layer 2; unmarked bars are layer 1. */
export function getLayerDias(comb: string | null | undefined): [Set<number>, Set<number>] {
  const c = RebarCombo.parse(comb);
  return [c.layerDias(1), c.layerDias(2)];
}

/** Bars in layer 1 (T1/B1); unmarked bars are layer 1. */
export function getLayer1BarCount(comb: string | null | undefined): number {
  let n = 0;
  for (const c of RebarCombo.parse(comb).layerBarCounts(1).values()) n += c;
  return n;
}

/**
 * Rule 8: with 3-leg stirrups the top middle needs exactly 3 bars in its outer
 * layer (T1). A second layer below does not get in the way.
 */
export const meetsRule8 = (comb: string | null | undefined): boolean => getLayer1BarCount(comb) === 3;

/** True when layer 1 holds more than one bar diameter. */
export function isT1MixedDia(comb: string | null | undefined): boolean {
  if (!comb || comb === 'None') return false;
  return getLayerDias(comb)[0].size > 1;
}

/** 4+ bars in layer 1: kept out of automatic suggestions, still offered by hand. */
export const isFourBarOption = (comb: string | null | undefined): boolean => getLayer1BarCount(comb) >= 4;

export const getMaxBarDiaInComb = (comb: string | null | undefined): number => RebarCombo.parse(comb).maxDia;

/** "H", "V", or "I_<slope>" for an inclined beam; plan offsets in metres. */
export function beamOrientation(dx: number, dy: number, tol = 0.15): string {
  if (Math.abs(dy) <= tol) return 'H';
  if (Math.abs(dx) <= tol) return 'V';
  return `I_${pyFloatRepr(pyRound(dx !== 0 ? dy / dx : 999999.0, 2))}`;
}

const DEG_TO_RAD = Math.PI / 180.0; // CPython's math.radians multiplies by this

export function getColumnDimParallelToBeam(col: ColumnResult | null | undefined, orient: string): number | null {
  if (!col || Object.keys(col).length === 0) return null;
  const w = col.Width ?? 400.0;
  const d = col.Depth ?? 400.0;
  // Circular columns have the same dimension in every direction (diameter)
  if (col.Shape === 'Circular') return w;
  const rad = (col.Angle || 0.0) * DEG_TO_RAD;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  if (orient === 'H') return d * cos + w * sin;
  if (orient === 'V') return w * cos + d * sin;
  return Math.min(w, d);
}

// ─── Longitudinal selection ───────────────────────────────────────────────

export const pyMax = (a: number, b: number) => (b > a ? b : a);
/** `(x or 0.0)` for a number-or-None; NaN stays NaN as in Python. */
export const orZero = (x: number | null | undefined) => (x == null || x === 0 ? 0.0 : x);

function fitsFace(o: RebarOption, isTop: boolean): boolean {
  return o.type === 'both' || (isTop && o.type === 'top') || (!isTop && o.type === 'bot');
}

function notExcluded(o: RebarOption, isTop: boolean): boolean {
  return !(o.excluded ?? false) && !(isTop && (o.excluded_top ?? false)) && !(!isTop && (o.excluded_bottom ?? false));
}

/**
 * The lightest catalogue option covering `req` (min 3#12 = 339 mm2), 12-20 dia
 * before 25+ (Rule 7). Bars wider than `maxAllowedDia` (the 20d column rule)
 * are refused unless nothing compliant can carry the demand, in which case the
 * cap is relaxed to the next standard size that can. Returns [comb, ast];
 * "(Insufficient!)" is appended when even the heaviest option falls short.
 */
export function selectLongitudinalRebar(
  req: number | null | undefined,
  isTop = true,
  minDiff = 0.0,
  maxAllowedDia = 999.0,
  cat: readonly RebarOption[] = DEFAULT_REBAR_OPTIONS,
): [string, number] {
  const val = pyMax(orZero(req) + minDiff, 339.0);
  const compliantUnder = (dia: number) =>
    cat.filter(
      (o) => notExcluded(o, isTop) && !isFourBarOption(o.comb) && getMaxBarDiaInComb(o.comb) <= dia && fitsFace(o, isTop),
    );
  const maxAst = (opts: readonly RebarOption[]) =>
    opts.length ? opts.map((o) => Number(o.ast)).reduce((m, a) => pyMax(m, a)) : 0.0;

  // Dynamic 20d relaxation rule
  const maxCompliantAst = maxAst(compliantUnder(maxAllowedDia));
  let activeMaxAllowedDia = maxAllowedDia;
  if (val > maxCompliantAst && maxAllowedDia < 999.0) {
    for (const standardDia of [12, 16, 20, 25, 32]) {
      if (standardDia > maxAllowedDia) {
        if (maxAst(compliantUnder(standardDia)) >= val || standardDia === 32) {
          activeMaxAllowedDia = standardDia;
          break;
        }
      }
    }
  }

  const applicable = cat.filter(
    (o) =>
      notExcluded(o, isTop) &&
      !isFourBarOption(o.comb) &&
      // Filter options that violate the 20d column dimension constraint
      !(getMaxBarDiaInComb(o.comb) > activeMaxAllowedDia) &&
      fitsFace(o, isTop),
  );

  // Try non-25 dia options first (12, 16, 20 dia groups) as per workflow Rule 7
  const candidatesNon25 = applicable.filter((o) => getMaxBarDiaInComb(o.comb) < 25 && o.ast >= val);
  if (candidatesNon25.length) {
    const best = sortByKey(candidatesNon25, rebarSortKey)[0];
    return [best.comb, Number(best.ast)];
  }
  // If 12, 16, 20 dia options do not satisfy the demand, use larger groups (25, 32 dia)
  const candidates = applicable.filter((o) => o.ast >= val);
  if (candidates.length) {
    const best = sortByKey(candidates, rebarSortKey)[0];
    return [best.comb, Number(best.ast)];
  }
  if (applicable.length) {
    const sorted = sortByKey([...applicable], rebarSortKey);
    const best = sorted[sorted.length - 1];
    return [`${best.comb} (Insufficient!)`, Number(best.ast)];
  }
  // Absolute fallback if everything is filtered out
  return ['3#12 (Insufficient!)', 339.0];
}

/**
 * The lightest option whose base bar is `targetDia`; falls back to the
 * unconstrained selector when that diameter cannot carry the demand.
 */
export function selectLongitudinalRebarConstrained(
  req: number | null | undefined,
  isTop: boolean,
  targetDia: number,
  minDiff = 0.0,
  maxAllowedDia = 999.0,
  cat: readonly RebarOption[] = DEFAULT_REBAR_OPTIONS,
): [string, number] {
  // If the target diameter itself violates the column constraint, cap it
  if (targetDia > maxAllowedDia) {
    targetDia = Math.trunc(maxAllowedDia);
    if (targetDia < 12) targetDia = 12;
  }
  const val = pyMax(orZero(req) + minDiff, 339.0);
  const candidates = cat.filter(
    (o) =>
      notExcluded(o, isTop) &&
      getBaseDia(o.comb) === targetDia &&
      !isFourBarOption(o.comb) &&
      !(getMaxBarDiaInComb(o.comb) > maxAllowedDia) &&
      fitsFace(o, isTop) &&
      o.ast >= val,
  );
  if (candidates.length) {
    const best = sortByKey(candidates, rebarSortKey)[0];
    return [best.comb, Number(best.ast)];
  }
  return selectLongitudinalRebar(req, isTop, minDiff, maxAllowedDia, cat);
}

// ─── Stirrup selection ────────────────────────────────────────────────────

/** 1: #8 2L, 2: #10 2L, 3: #8 3L, 4: #10 3L (anything else non-2L counts as 3L). */
function stirrupTier(o: StirrupOption): number {
  const dia = o.spacing.includes('#10') ? 10 : 8;
  if (o.legs === '2L' && dia === 8) return 1;
  if (o.legs === '2L' && dia === 10) return 2;
  if (o.legs === '3L' && dia === 8) return 3;
  return 4;
}

const stirrupPool = (allow75: boolean) =>
  allow75 ? STIRRUP_OPTIONS : STIRRUP_OPTIONS.filter((o) => !o.spacing.endsWith('@75'));

/** Minimum is #8@150 2L (670 mm2/m); cheapest tier first, then least area. Returns [stirrup, area]. */
export function selectStirrup(req: number | null | undefined, minDiff = 0.0, allow75 = true): [string, number] {
  const val = pyMax(orZero(req) + minDiff, 670.0);
  const pool = stirrupPool(allow75);
  const candidates = pool.filter((o) => o.area >= val);
  if (candidates.length) {
    const best = sortByKey(candidates, (x) => [stirrupTier(x), Number(x.area)])[0];
    return [`${best.spacing} ${best.legs}`, Number(best.area)];
  }
  const sorted = sortByKey([...pool], (x) => x.area);
  const best = sorted[sorted.length - 1];
  return [`${best.spacing} ${best.legs} (Insufficient!)`, Number(best.area)];
}

/** '#8@150 2L' -> 8; '#10@120 3L' -> 10. */
export function getStirrupDia(s: string | null | undefined): number {
  if (!s || s === 'None') return 8;
  return s.includes('#10') ? 10 : 8;
}

/** '2L' or '3L'. */
export function getStirrupLegs(s: string | null | undefined): string {
  if (!s || s === 'None') return '2L';
  return s.includes('3L') ? '3L' : '2L';
}

/** '#8@150 2L' -> 150; '#10@80 3L' -> 80; unreadable -> 150. */
export function getStirrupSpacing(s: string | null | undefined): number {
  if (!s || s === 'None') return 150;
  const clean = stripInsufficient(s).trim();
  if (clean.includes('@')) {
    const parts = pySplit(clean.split('@')[1]);
    if (parts.length) {
      const n = pyInt(parts[0]);
      if (n !== null) return n;
    }
  }
  return 150;
}

/** As selectStirrup, restricted to one bar diameter (8 or 10). */
export function selectStirrupConstrained(
  req: number | null | undefined,
  targetDia: number,
  minDiff = 0.0,
  allow75 = true,
): [string, number] {
  const val = pyMax(orZero(req) + minDiff, 670.0);
  const prefix = `#${targetDia}@`;
  const pool = stirrupPool(allow75);
  const candidates = pool.filter((o) => o.spacing.startsWith(prefix) && o.area >= val);
  if (candidates.length) {
    const best = sortByKey(candidates, (x) => [stirrupTier(x), Number(x.area)])[0];
    return [`${best.spacing} ${best.legs}`, Number(best.area)];
  }
  // Fallback to the largest capacity for the target diameter
  const sameDia = pool.filter((o) => o.spacing.startsWith(prefix));
  if (sameDia.length) {
    const sorted = sortByKey(sameDia, (x) => x.area);
    const best = sorted[sorted.length - 1];
    return [`${best.spacing} ${best.legs} (Insufficient!)`, Number(best.area)];
  }
  return selectStirrup(req, minDiff, allow75);
}

/** As selectStirrup, restricted to one bar diameter AND one leg count. */
export function selectStirrupConstrainedV2(
  req: number | null | undefined,
  targetDia: number,
  targetLegs: string,
  minDiff = 0.0,
  allow75 = true,
): [string, number] {
  const val = pyMax(orZero(req) + minDiff, 670.0);
  const prefix = `#${targetDia}@`;
  const pool = stirrupPool(allow75);
  const sameDiaLegs = () => pool.filter((o) => o.spacing.startsWith(prefix) && o.legs === targetLegs);
  const candidates = sameDiaLegs().filter((o) => o.area >= val);
  if (candidates.length) {
    const best = sortByKey(candidates, (x) => x.area)[0];
    return [`${best.spacing} ${best.legs}`, Number(best.area)];
  }
  const fallback = sameDiaLegs();
  if (fallback.length) {
    const sorted = sortByKey(fallback, (x) => x.area);
    const best = sorted[sorted.length - 1];
    return [`${best.spacing} ${best.legs} (Insufficient!)`, Number(best.area)];
  }
  return selectStirrupConstrained(req, targetDia, minDiff, allow75);
}

// ─── Top middle (Rules 9 and 14) ──────────────────────────────────────────

/**
 * Rule 9: the top middle may be K#dia for 2 <= K <= the support's layer-1 bar
 * count (when layer 1 is a single group), or the support combination itself.
 * `_cat` is accepted for a uniform signature; FPG's version reads no catalogue.
 */
export function getAllowedMiddleOptions(supportComb: string | null | undefined, _cat?: readonly RebarOption[]): string[] {
  if (!supportComb) return ['3#12'];
  const clean = stripInsufficient(supportComb).replaceAll(' ', '');
  const firstPart = clean.split('+')[0].replaceAll('(T1)', '');
  const match = /^(\d+)#(\d+)\n?$/.exec(firstPart); // Python's `$` also matches before a final \n
  const allowed: string[] = [];
  if (match) {
    const numBars = Number(match[1]);
    const dia = Number(match[2]);
    for (let k = 2; k <= numBars; k++) allowed.push(`${k}#${dia}`);
  }
  if (!allowed.includes(clean)) allowed.push(clean);
  return allowed;
}

/**
 * Rule 14: the options both supports allow (left's order first). Falls back to
 * the left-only Rule 9 list when the two share nothing.
 */
export function getAllowedMiddleOptionsBilateral(leftComb: string, rightComb: string, _cat?: readonly RebarOption[]): string[] {
  const allowedLeft = getAllowedMiddleOptions(leftComb);
  const allowedRight = getAllowedMiddleOptions(rightComb);
  const ns = (x: string) => x.replaceAll(' ', '');
  const leftSet = new Set(allowedLeft.map(ns));
  const rightSet = new Set(allowedRight.map(ns));
  const intersection = new Set([...leftSet].filter((x) => rightSet.has(x)));
  if (!intersection.size) return allowedLeft;

  const result = allowedLeft.filter((x) => intersection.has(ns(x)));
  for (const x of allowedRight) if (intersection.has(ns(x)) && !result.includes(x)) result.push(x);
  // Same base diameter: also allow the exact support combination when it is a valid continuous option.
  if (getBaseDia(leftComb) === getBaseDia(rightComb)) {
    const leftClean = ns(leftComb);
    if (!result.map(ns).includes(leftClean) && leftSet.has(leftClean)) result.push(leftComb);
    const rightClean = ns(rightComb);
    if (!result.map(ns).includes(rightClean) && rightSet.has(rightClean)) result.push(rightComb);
  }
  return result;
}

/**
 * Prefer running the left support straight through only when the rule demand
 * justifies it; otherwise the lightest candidate. Sorts `candidates` in place,
 * as FPG does.
 */
export function choosePreferredMiddleOption(
  leftComb: string,
  rightComb: string,
  candidates: RebarOption[],
  needs3Bars = false,
  midArea = 0.0,
  cat: readonly RebarOption[] = DEFAULT_REBAR_OPTIONS,
): RebarOption | null {
  if (!candidates.length) return null;
  const leftClean = leftComb.replaceAll(' ', '');
  if (getBaseDia(leftComb) === getBaseDia(rightComb)) {
    const leftCandidate = candidates.find((o) => o.comb.replaceAll(' ', '') === leftClean);
    if (leftCandidate) {
      // Only a single-layer 3-bar support runs straight through; a two-layer one
      // also meets Rule 8, but carrying all its bars through would be waste.
      if (needs3Bars && countTotalBars(leftComb) === 3) {
        const leftMixed = isT1MixedDia(leftComb);
        const rightMixed = isT1MixedDia(rightComb);
        if (leftMixed && !rightMixed) return leftCandidate;
        if (leftMixed === rightMixed) return leftCandidate;
      }
      const pure = new RegExp(`^\\d+#${getBaseDia(leftComb)}$`);
      const sameDiaPure = cat.filter((o) => pure.test(o.comb.replaceAll(' ', '')));
      if (sameDiaPure.length) {
        const smallestPureAst = sameDiaPure.map((o) => o.ast).reduce((m, a) => (a < m ? a : m));
        if (midArea > smallestPureAst) return leftCandidate;
      }
    }
  }
  return sortByKey(candidates, rebarSortKey)[0];
}
