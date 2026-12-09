/**
 * Floor-wide beam naming: a port of Framing Plan Generator's `auto_merge_pass`
 * (framing/notations.py) and `resync_unique_designs_from_master_results` /
 * `renumber_notations_sequentially` (framing/viewmodel.py). Prints are dropped.
 *
 * Unlike FPG's pass this does not re-run the rebar mapping first: callers hand
 * it mapped results, so EMC's per-beam overrides are applied in between and
 * reach the schedule through `resyncNotations`, FPG's edit path.
 *
 * Python semantics kept: `unique_designs` and `beam_names` are dicts (insertion
 * order, assigning an existing key keeps its slot) -> Maps; design keys compare
 * by value (JSON of the 12-tuple), first match wins in every "for ... break".
 */
import type { Frame } from './chains';
import { auditAnchorageCompliance, flagAnchorageReview, pyFmt0, isExcluded, roundedJoint, topMidDiaCap, type Results } from './detailing';
import {
  DEFAULT_REBAR_OPTIONS,
  RebarCombo,
  beamOrientation,
  choosePreferredMiddleOption,
  countTotalBars,
  getAllowedMiddleOptions,
  getAllowedMiddleOptionsBilateral,
  getBaseDia,
  getMaxBarDiaInComb,
  getProvAst,
  getStirrupArea,
  getStirrupDia,
  getStirrupSpacing,
  isFourBarOption,
  meetsRule8,
  pyMax,
  orZero,
  rebarSortKey,
  selectLongitudinalRebar,
  selectLongitudinalRebarConstrained,
  sortByKey,
  type RebarOption,
} from './rebar';

type Cat = readonly RebarOption[];
type R = Results[string];
type Cell = number | string | null;
/** (w, d, top l/m/r, bottom l/m/r, stirrup spacing l/m/r, legs) */
export type DesignKey = [number, number, Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell];
export type Design = { key: DesignKey; name: string; custom?: boolean };
/** FPG's unique_designs: map id -> design; the id is the key's JSON (custom keys get their own). */
export type UniqueDesigns = Map<string, Design>;
export type Naming = { beamNames: Map<string, string>; uniqueDesigns: UniqueDesigns };

export type NamingOptions = {
  minDiffLongitudinal?: number;
  mergeThrBot?: number;
  mergeThrStirrup?: number;
  prefix?: string;
  cat?: Cat;
  /** FPG custom_override_fn: re-applies custom notations, returns true if it changed anything */
  customOverride?: (n: Naming, results: Results) => boolean;
  /** FPG custom_beam_notations (beam -> name): kept out of the auto dedup */
  customAssign?: Record<string, string>;
};

export const keyId = (k: DesignKey): string => JSON.stringify(k);

/** `" ".join(str(s).split()).strip().upper()`, None -> "" */
const cleanStr = (s: Cell | undefined): string => (s == null ? '' : String(s).split(/\s+/).filter(Boolean).join(' ').toUpperCase());

export const normalizeKey = (k: DesignKey): string =>
  JSON.stringify([Number(k[0]), Number(k[1]), ...k.slice(2).map(cleanStr)]);

const splitWs = (s: string) => s.trim().split(/\s+/).filter(Boolean);

/** First design named `name`, as FPG's `for mk, dn in unique_designs.items(): if dn == d_name: break`. */
const designNamed = (u: UniqueDesigns, name: string) => [...u.values()].find((d) => d.name === name);

/** FPG's prefix rule: a trailing B (or B-) is kept, otherwise B is appended. */
function prefixPart(prefix: string): string {
  const p = prefix.trim();
  const up = p.toUpperCase();
  if (up.endsWith('B') || up.endsWith('B-')) return p;
  if (p.endsWith('-')) return up.replace(/-+$/, '').endsWith('B') ? p : `${p}B`;
  return `${p}B`;
}

/** Writes a design's bars onto a beam's results (Width/Depth too), as FPG's sync loops do. */
function stampDesign(r: R, k: DesignKey): void {
  r.Width = Number(k[0]);
  r.Depth = Number(k[1]);
  r.TopRebar_i = k[2];
  r.TopRebar_mid = k[3];
  r.TopRebar_j = k[4];
  r.BotRebar_i = k[5];
  r.BotRebar_mid = k[6];
  r.BotRebar_j = k[7];
  r.Stirrup_i = `${k[8]} ${k[11]}`;
  r.Stirrup_mid = `${k[9]} ${k[11]}`;
  r.Stirrup_j = `${k[10]} ${k[11]}`;
}

function stampAll(n: Naming, results: Results): void {
  for (const [b, name] of n.beamNames) {
    const d = designNamed(n.uniqueDesigns, name);
    if (d && results[b]) stampDesign(results[b], d.key); // FPG writes a missing beam into a throwaway dict
  }
}

/**
 * Names every beam in `chains` (FPG auto_merge_pass after its re-mapping).
 * Mutates `results`: merged groups share their representative's bars, joints and
 * top middles are re-coordinated, beams that drift split into new notations,
 * then everything is renumbered 1, 2, 3 ... in physical line order.
 */
export function autoMergePass(results: Results, chains: Record<string, Frame[]>, excluded: Set<string>, opts: NamingOptions = {}): Naming {
  const mdl = opts.minDiffLongitudinal ?? 0.0;
  const thrBot = opts.mergeThrBot ?? 200.0;
  const thrStir = opts.mergeThrStirrup ?? 10.0;
  const cat = opts.cat ?? DEFAULT_REBAR_OPTIONS;
  const prov = (c: Cell | undefined) => getProvAst(c as string, cat);
  const prefix = ((opts.prefix ?? 'B').trim() || 'B').replaceAll(',', '-');
  const custom = opts.customAssign ?? {};
  const sortedLines = Object.keys(chains); // groupCollinearBeams already returns FPG's sorted order

  // Step 1: each beam's raw design key
  const rawKey = new Map<string, DesignKey>();
  const rawKeys = new Map<string, DesignKey>(); // shortcut: FPG uses list(set(...)), whose order only shows on exact merge ties; first-seen order here
  for (const line of sortedLines)
    for (const b of chains[line]) {
      const r = results[b.Name] ?? {};
      const stir = (s: unknown): [string, string] => {
        const parts = splitWs(String(s));
        return [parts[0] ?? '#8@100', parts[1] ?? '2L'];
      };
      const [sl, ll] = stir(r.Stirrup_i ?? '#8@100 2L');
      const [sm, lm] = stir(r.Stirrup_mid ?? '#8@100 2L');
      const [sr, lr] = stir(r.Stirrup_j ?? '#8@100 2L');
      const k: DesignKey = [
        r.Width ?? 300.0, r.Depth ?? 450.0,
        r.TopRebar_i ?? '3#12', r.TopRebar_mid ?? '3#12', r.TopRebar_j ?? '3#12',
        r.BotRebar_i ?? '3#12', r.BotRebar_mid ?? '3#12', r.BotRebar_j ?? '3#12',
        sl, sm, sr, [ll, lm, lr].includes('3L') ? '3L' : '2L',
      ];
      rawKey.set(b.Name, k);
      if (!rawKeys.has(keyId(k))) rawKeys.set(keyId(k), k);
    }

  const sp = (s: Cell) => getStirrupSpacing(s as string);
  const tryMerge = (k1: DesignKey, k2: DesignKey): DesignKey | null => {
    if (k1[0] !== k2[0] || k1[1] !== k2[1]) return null;
    if (k1[2] !== k2[2] || k1[3] !== k2[3] || k1[4] !== k2[4]) return null;
    if (k1[11] !== k2[11]) return null;
    // Rule A: bottom bars within thrBot, everything else equal
    if (k1[8] === k2[8] && k1[9] === k2[9] && k1[10] === k2[10]) {
      const a1 = prov(k1[6]), a2 = prov(k2[6]);
      if (Math.abs(a1 - a2) < thrBot) return a1 >= a2 ? k1 : k2;
    }
    // Rule B: stirrup spacings within thrStir at every position, same diameters and bottom bars
    if (k1[5] === k2[5] && k1[6] === k2[6] && k1[7] === k2[7]) {
      const dia = (s: Cell) => getStirrupDia(s as string);
      if (dia(k1[8]) === dia(k2[8]) && dia(k1[9]) === dia(k2[9]) && dia(k1[10]) === dia(k2[10])) {
        if ([8, 9, 10].every((i) => Math.abs(sp(k1[i]) - sp(k2[i])) <= thrStir)) {
          const pick = (i: number) => (sp(k1[i]) <= sp(k2[i]) ? k1[i] : k2[i]);
          return [k1[0], k1[1], k1[2], k1[3], k1[4], k1[5], k1[6], k1[7], pick(8), pick(9), pick(10), k1[11]];
        }
      }
    }
    return null;
  };

  // Connected components of mergeable keys (BFS in node order)
  const nodes = [...rawKeys.values()];
  const adj = nodes.map(() => [] as number[]);
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++)
      if (tryMerge(nodes[i], nodes[j]) !== null) {
        adj[i].push(j);
        adj[j].push(i);
      }
  const mergeKeyData = (k1: DesignKey, k2: DesignKey): DesignKey => {
    const [bl, bm, br] = prov(k1[6]) >= prov(k2[6]) ? [k1[5], k1[6], k1[7]] : [k2[5], k2[6], k2[7]];
    const pick = (i: number) => (sp(k1[i]) <= sp(k2[i]) ? k1[i] : k2[i]);
    return [k1[0], k1[1], k1[2], k1[3], k1[4], bl, bm, br, pick(8), pick(9), pick(10), k1[11]];
  };
  const reprMap = new Map<string, DesignKey>();
  const seen = new Set<number>();
  for (let i = 0; i < nodes.length; i++) {
    if (seen.has(i)) continue;
    seen.add(i);
    const comp = [i];
    for (let q = 0; q < comp.length; q++)
      for (const nb of adj[comp[q]])
        if (!seen.has(nb)) {
          seen.add(nb);
          comp.push(nb);
        }
    let rep = nodes[comp[0]];
    for (const idx of comp.slice(1)) rep = mergeKeyData(rep, nodes[idx]);
    for (const idx of comp) reprMap.set(keyId(nodes[idx]), rep);
  }

  // A beam keeps its own layout when the merged bottom would break bottom-bar continuity with its neighbours
  const continuous = (c1: Cell, c2: Cell): boolean => {
    if (!c1 || c1 === 'None' || !c2 || c2 === 'None') return false;
    const n2 = RebarCombo.parse(String(c2)).layerBarCounts(1);
    for (const [dia, n1] of RebarCombo.parse(String(c1)).layerBarCounts(1)) if (n2.has(dia) && Math.min(n1, n2.get(dia)!) >= 2) return true;
    return false;
  };
  const neighbours = new Map<string, [string | null, string | null]>();
  for (const chain of Object.values(chains)) {
    const active = chain.map((b) => b.Name ?? '').filter((n) => !excluded.has(n) && results[n]?.Type === 'Beam');
    active.forEach((n, i) => neighbours.set(n, [active[i - 1] ?? null, active[i + 1] ?? null]));
  }
  const finalRepr = new Map<string, DesignKey>();
  for (const line of sortedLines)
    for (const b of chains[line]) {
      const raw = rawKey.get(b.Name)!;
      const merged = reprMap.get(keyId(raw))!;
      let exclude = false;
      if (countTotalBars(raw[6] as string) < countTotalBars(merged[6] as string)) {
        const [prev, next] = neighbours.get(b.Name) ?? [null, null];
        let localOk = true, mergedOk = true;
        if (prev) {
          const p = rawKey.get(prev)![6];
          if (!continuous(p, raw[6])) localOk = false;
          if (!continuous(p, merged[6])) mergedOk = false;
        }
        if (next) {
          const nx = rawKey.get(next)![6];
          if (!continuous(raw[6], nx)) localOk = false;
          if (!continuous(merged[6], nx)) mergedOk = false;
        }
        exclude = localOk && !mergedOk;
      }
      finalRepr.set(b.Name, exclude ? raw : merged);
    }

  // Name the designs in line order
  const part = prefixPart(prefix);
  const beamNames = new Map<string, string>();
  const unique: UniqueDesigns = new Map();
  const normToRep = new Map<string, DesignKey>();
  let idx = 1;
  for (const line of sortedLines)
    for (const b of chains[line]) {
      if (b.Name in custom) continue; // custom notations are re-applied by customOverride
      const merged = finalRepr.get(b.Name)!;
      const norm = normalizeKey(merged);
      if (!normToRep.has(norm)) {
        normToRep.set(norm, merged);
        unique.set(keyId(merged), { key: merged, name: `${part}${idx++}` });
      }
      beamNames.set(b.Name, unique.get(keyId(normToRep.get(norm)!))!.name);
    }
  const naming: Naming = { beamNames, uniqueDesigns: unique };
  stampAll(naming, results);

  // Rule 3 Part A again, post-merge (no Part B, to avoid needless upscaling)
  const standalone = new Set<string>();
  for (const [name, chain] of Object.entries(chains)) if (name.startsWith('Standalone Beam')) for (const b of chain) standalone.add(b.Name);
  for (const [name, r] of Object.entries(results)) if (r.Type === 'Beam' && Math.abs((r.Zi ?? 0.0) - (r.Zj ?? 0.0)) > 0.3) standalone.add(name);
  const jointEnds = new Map<string, [string, 'i' | 'j'][]>();
  const push = (k: string, e: [string, 'i' | 'j']) => (jointEnds.get(k) ?? jointEnds.set(k, []).get(k)!).push(e);
  for (const [name, r] of Object.entries(results)) {
    if (r.Type !== 'Beam' || isExcluded(name, excluded) || standalone.has(name)) continue;
    const xi = r.Xi ?? 0.0, yi = r.Yi ?? 0.0, xj = r.Xj ?? 0.0, yj = r.Yj ?? 0.0;
    const orient = beamOrientation(xj - xi, yj - yi);
    push(`${roundedJoint(xi, yi)}|${orient}`, [name, 'i']);
    push(`${roundedJoint(xj, yj)}|${orient}`, [name, 'j']);
  }
  for (let it = 0; it < 5; it++) {
    let changed = false;
    for (const ends of jointEnds.values()) {
      if (ends.length <= 1) continue;
      let maxArea = 0.0;
      let maxComb = 'None';
      for (const [n, e] of ends) {
        const comb = results[n][e === 'i' ? 'TopRebar_i' : 'TopRebar_j'] ?? 'None';
        const area = prov(comb);
        if (area > maxArea) [maxArea, maxComb] = [area, comb];
      }
      if (maxComb !== 'None') {
        let maxDia = 0;
        for (const [n] of ends) {
          const r = results[n];
          maxDia = Math.max(maxDia, getBaseDia(r.TopRebar_i ?? '3#12'), getBaseDia(r.TopRebar_mid ?? '3#12'), getBaseDia(r.TopRebar_j ?? '3#12'));
        }
        if (getBaseDia(maxComb) < maxDia) {
          const jointMax = Math.min(...ends.map(([n, e]) => results[n][e === 'i' ? 'MaxAllowedDia_i' : 'MaxAllowedDia_j'] ?? 999.0));
          [maxComb, maxArea] = selectLongitudinalRebarConstrained(maxArea, true, maxDia, 0.0, jointMax, cat);
        }
      }
      if (maxComb !== 'None')
        for (const [n, e] of ends) {
          const r = results[n];
          const k = e === 'i' ? 'TopRebar_i' : 'TopRebar_j';
          if (r[k] !== maxComb) {
            r[k] = maxComb;
            r[e === 'i' ? 'TopRebarArea_i' : 'TopRebarArea_j'] = maxArea;
            changed = true;
          }
        }
    }
    if (!changed) break;
  }

  // Rules 14 / 9 / 8: re-derive top middles the coordinated supports no longer allow; Rule 15 floor
  const noSpace = (s: string) => s.replaceAll(' ', '');
  const pool = (allowed: string[], needs3: boolean) =>
    cat.filter((o) => allowed.includes(noSpace(o.comb)) && (!needs3 || meetsRule8(o.comb)) && !(o.excluded_top ?? false));
  for (const [name, r] of Object.entries(results)) {
    if (r.Type !== 'Beam') continue;
    const tI: string = r.TopRebar_i ?? '3#12', tM: string = r.TopRebar_mid ?? '3#12', tJ: string = r.TopRebar_j ?? '3#12';
    const allowedClean = getAllowedMiddleOptionsBilateral(tI, tJ).map(noSpace);
    const needs3 = [r.Stirrup_i ?? '', r.Stirrup_mid ?? '', r.Stirrup_j ?? ''].some((x: string) => x && x.includes('3L'));
    const cap = topMidDiaCap(r);
    if (!allowedClean.includes(tM.replace(' (Insufficient!)', '').replaceAll(' ', '')) || (needs3 && !meetsRule8(tM))) {
      let allowed = pool(allowedClean, needs3);
      if (!allowed.length) allowed = pool(getAllowedMiddleOptions(tI).map(noSpace), needs3);
      const valMid = pyMax(orZero(r.TopArea_mid ?? 0.0) + mdl, 339.0);
      const candidates = allowed.filter((o) => o.ast >= valMid && !isFourBarOption(o.comb) && getMaxBarDiaInComb(o.comb) <= cap);
      let best: RebarOption | null = null;
      if (candidates.length) best = choosePreferredMiddleOption(tI, tJ, candidates, needs3, valMid, cat);
      else {
        const unconstrained = allowed.filter((o) => o.ast >= valMid && !isFourBarOption(o.comb));
        if (unconstrained.length) best = sortByKey(unconstrained, rebarSortKey)[0];
        else {
          const non4 = allowed.filter((o) => !isFourBarOption(o.comb) && getMaxBarDiaInComb(o.comb) <= cap);
          let fallback = non4.length ? non4 : allowed.filter((o) => getMaxBarDiaInComb(o.comb) <= cap);
          if (!fallback.length) fallback = allowed;
          if (fallback.length) best = sortByKey(fallback, rebarSortKey)[fallback.length - 1];
        }
      }
      if (best) {
        const ast = Number(best.ast);
        const newMid = ast >= valMid ? best.comb : `${best.comb} (Insufficient!)`;
        if (r.TopRebar_mid !== newMid || r.TopRebarArea_mid !== ast) {
          r.TopRebar_mid = newMid;
          r.TopRebarArea_mid = ast;
        }
        if (getMaxBarDiaInComb(best.comb) > cap)
          flagAnchorageReview(r, `Top-Middle (post-merge): required ${pyFmt0(valMid)} mm² not achievable within MaxAllowedDia=${pyFmt0(cap)}mm; widened to '${best.comb}' to meet demand — verify joint anchorage.`);
      } else {
        r.TopRebar_mid = '3#12 (Insufficient!)';
        r.TopRebarArea_mid = 339.0;
      }
    }
    const curM = r.TopRebarArea_mid ?? 0.0;
    const floor15 = 0.25 * Math.max(r.TopRebarArea_i ?? 0.0, r.TopRebarArea_j ?? 0.0);
    if (curM < floor15 && !String(r.TopRebar_mid ?? '').includes('(Insufficient!)')) {
      const p15 = pool(allowedClean, needs3).filter((o) => o.ast >= floor15 && !isFourBarOption(o.comb) && getMaxBarDiaInComb(o.comb) <= cap);
      if (p15.length) {
        const best15 = sortByKey(p15, rebarSortKey)[0];
        if (best15.ast > curM) {
          const req = pyMax(orZero(r.TopArea_mid ?? 0.0) + mdl, 339.0);
          const ast = Number(best15.ast);
          r.TopRebar_mid = ast >= req ? best15.comb : `${best15.comb} (Insufficient!)`;
          r.TopRebarArea_mid = ast;
        }
      }
    }
  }

  // Beams whose coordinated bars left their group's template split out (Rule 5 checked first)
  const notationToKey = new Map<string, DesignKey>();
  for (const d of unique.values()) notationToKey.set(d.name, d.key);
  let nextIdx = 1 + Math.max(0, ...[...unique.values()].map((d) => Number(d.name.match(/\d+/g)?.at(-1) ?? 0)));
  for (const [bname, dname] of [...beamNames]) {
    const r = results[bname];
    if (!r || r.Type !== 'Beam') continue;
    const stir = (s: string): [string, string] => {
      if (!s) return ['', ''];
      const parts = splitWs(s);
      return parts.length >= 2 ? [parts[0], parts[1]] : [s, '2L'];
    };
    const [si, siLegs] = stir(r.Stirrup_i ?? ''), [sm] = stir(r.Stirrup_mid ?? ''), [sj] = stir(r.Stirrup_j ?? '');
    const legs = siLegs || '2L';
    const keyOf = (): DesignKey => [Number(r.Width ?? 300.0), Number(r.Depth ?? 450.0), r.TopRebar_i, r.TopRebar_mid, r.TopRebar_j, r.BotRebar_i, r.BotRebar_mid, r.BotRebar_j, si, sm, sj, legs];
    const rep = notationToKey.get(dname);
    if (!rep || normalizeKey(keyOf()) === normalizeKey(rep)) continue;
    const maxTop = Math.max(prov(r.TopRebar_i ?? '3#12'), prov(r.TopRebar_j ?? '3#12'));
    if (prov(r.BotRebar_i ?? '3#12') < 0.5 * maxTop) {
      const [c, a] = selectLongitudinalRebar(0.5 * maxTop, false, mdl, r.MaxAllowedDia ?? 999.0, cat);
      r.BotRebar_i = r.BotRebar_mid = r.BotRebar_j = c;
      r.BotRebarArea_i = r.BotRebarArea_mid = r.BotRebarArea_j = a;
    }
    const norm = normalizeKey(keyOf());
    const existing = [...unique.values()].find((d) => normalizeKey(d.key) === norm);
    if (existing) beamNames.set(bname, existing.name);
    else {
      const nk = keyOf();
      const nn = `${part}${nextIdx++}`;
      unique.set(keyId(nk), { key: nk, name: nn });
      beamNames.set(bname, nn);
      notationToKey.set(nn, nk);
    }
  }

  // Physical sequential renumbering
  const order: string[] = [];
  const met = new Set<string>();
  const meet = (n: string | undefined) => n && !met.has(n) && (met.add(n), order.push(n));
  for (const line of sortedLines) for (const b of chains[line]) if (b.Type === 'Beam') meet(beamNames.get(b.Name));
  for (const n of beamNames.values()) meet(n);
  const rename = new Map(order.map((old, i) => [old, `${part}${i + 1}`]));
  if (rename.size) {
    for (const [b, old] of beamNames) if (rename.has(old)) beamNames.set(b, rename.get(old)!);
    for (const [id, d] of [...unique]) {
      if (rename.has(d.name)) d.name = rename.get(d.name)!;
      else unique.delete(id);
    }
  }
  stampAll(naming, results);

  opts.customOverride?.(naming, results);
  auditAnchorageCompliance(results);
  return naming;
}

/** FPG renumber_notations_sequentially: auto notations 1, 2, 3 ... in line order, custom names untouched. Returns old -> new for those that moved. */
export function renumberNotations(n: Naming, chains: Record<string, Frame[]>, customAssign: Record<string, string> = {}): Map<string, string> {
  if (!Object.keys(chains).length) return new Map();
  const customNames = new Set(Object.values(customAssign));
  let prefix = 'B';
  for (const d of n.uniqueDesigns.values()) {
    if (customNames.has(d.name)) continue;
    const m = /^(.*?)(\d+)$/.exec(d.name);
    if (m) {
      prefix = m[1];
      break;
    }
  }
  const order: string[] = [];
  const met = new Set<string>();
  const meet = (x: string | undefined) => x && !customNames.has(x) && !met.has(x) && (met.add(x), order.push(x));
  for (const line of Object.keys(chains)) for (const b of chains[line]) if (b.Type === 'Beam') meet(n.beamNames.get(b.Name));
  for (const x of n.beamNames.values()) meet(x);
  const rename = new Map(order.map((old, i) => [old, `${prefix}${i + 1}`]));
  if (!rename.size) return new Map();
  for (const [b, old] of n.beamNames) if (rename.has(old)) n.beamNames.set(b, rename.get(old)!);
  const used = new Set(n.beamNames.values());
  for (const [id, d] of [...n.uniqueDesigns]) {
    const nn = rename.get(d.name) ?? d.name;
    if (used.has(nn)) d.name = nn;
    else n.uniqueDesigns.delete(id);
  }
  return new Map([...rename].filter(([o, nw]) => o !== nw));
}

/**
 * FPG resync_unique_designs_from_master_results: regroups beams whose current
 * bars drifted from their notation (EMC: per-beam overrides). A notation whose
 * beams all still agree is updated in place; diverged beams split out. Then
 * custom notations are re-applied and auto names renumbered without gaps.
 */
export function resyncNotations(
  n: Naming,
  results: Results,
  chains: Record<string, Frame[]>,
  opts: Pick<NamingOptions, 'customAssign' | 'customOverride'> = {},
): void {
  const custom = opts.customAssign ?? {};
  const customNames = new Set(Object.values(custom));
  const u = n.uniqueDesigns;
  const stir = (s: string): [string, string] => {
    if (!s) return ['', '2L'];
    const parts = splitWs(String(s));
    return parts.length >= 2 ? [parts[0], parts[1]] : [s, '2L'];
  };
  const keyFrom = (r: R): DesignKey => {
    const [si, li] = stir(r.Stirrup_i ?? ''), [sm, lm] = stir(r.Stirrup_mid ?? ''), [sj, lj] = stir(r.Stirrup_j ?? '');
    return [Number(r.Width ?? 300.0), Number(r.Depth ?? 450.0), r.TopRebar_i ?? null, r.TopRebar_mid ?? null, r.TopRebar_j ?? null,
      r.BotRebar_i ?? null, r.BotRebar_mid ?? null, r.BotRebar_j ?? null, si, sm, sj, li || lm || lj || '2L'];
  };
  const notationToKey = new Map<string, DesignKey>();
  const normToNotation = new Map<string, string>();
  for (const d of u.values())
    if (!customNames.has(d.name)) {
      notationToKey.set(d.name, d.key);
      normToNotation.set(normalizeKey(d.key), d.name);
    }
  const byNotation = new Map<string, string[]>();
  for (const [b, d] of n.beamNames) if (!(b in custom)) (byNotation.get(d) ?? byNotation.set(d, []).get(d)!).push(b);

  let split = 0;
  for (const [dname, bnames] of byNotation) {
    const rep = notationToKey.get(dname);
    const normRep = rep ? normalizeKey(rep) : null;
    const current = new Map<string, DesignKey>();
    for (const b of bnames) if (results[b]?.Type === 'Beam') current.set(b, keyFrom(results[b]));
    if (!current.size) continue;
    const norms = new Map([...current].map(([b, k]) => [b, normalizeKey(k)]));
    const distinct = new Set(norms.values());
    if (distinct.size === 1) {
      const only = [...distinct][0];
      if (only !== normRep) {
        const nk = current.get(bnames[0])!; // shortcut: FPG reads b_names[0] too, which assumes the first beam has results
        if (rep) u.delete(keyId(rep));
        u.set(keyId(nk), { key: nk, name: dname });
        if (normRep !== null) normToNotation.delete(normRep);
        normToNotation.set(only, dname);
        notationToKey.set(dname, nk);
      }
      continue;
    }
    for (const [b, k] of current) {
      const norm = norms.get(b)!;
      if (norm === normRep) {
        n.beamNames.set(b, dname);
        continue;
      }
      const existing = normToNotation.get(norm);
      if (existing) n.beamNames.set(b, existing);
      else {
        const temp = `__split_${++split}`;
        u.set(keyId(k), { key: k, name: temp });
        normToNotation.set(norm, temp);
        n.beamNames.set(b, temp);
      }
    }
  }
  opts.customOverride?.(n, results);
  renumberNotations(n, chains, custom);
  const used = new Set(n.beamNames.values());
  for (const [id, d] of [...u]) if (!used.has(d.name)) u.delete(id);
}

/**
 * FPG analyze_beam_similarity: notations with the same section and top bars that
 * differ in at most 2 of the 10 bar/stirrup fields fall in one group (BFS in
 * unique_designs order); singletons get none. Returns notation -> group number.
 */
export function beamSimilarityGroups(u: UniqueDesigns): Map<string, number> {
  const ds = [...u.values()];
  const adj = ds.map(() => [] as number[]);
  for (let i = 0; i < ds.length; i++)
    for (let j = i + 1; j < ds.length; j++) {
      const a = ds[i].key, b = ds[j].key;
      if ([0, 1, 2, 3, 4].some((k) => a[k] !== b[k])) continue;
      if (a.slice(2).filter((v, k) => v !== b[k + 2]).length <= 2) {
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  const groups = new Map<string, number>();
  const seen = new Set<number>();
  let g = 0;
  for (let i = 0; i < ds.length; i++) {
    if (seen.has(i) || !adj[i].length) continue;
    seen.add(i);
    const comp = [i];
    for (let q = 0; q < comp.length; q++) for (const nb of adj[comp[q]]) if (!seen.has(nb)) seen.add(nb), comp.push(nb);
    g++;
    for (const k of comp) groups.set(ds[k].name, g);
  }
  return groups;
}

/** FPG notation_display_sort_key as a comparator: auto names by trailing number, custom names last by prefix then number. */
export function compareNotations(a: string, b: string, customNames: Set<string>): number {
  const key = (s: string): (number | string)[] => {
    const nums = s.match(/\d+/g);
    const num = nums ? Number(nums.at(-1)) : 0;
    if (!customNames.has(s)) return [0, num, s.toLowerCase()];
    return [1, nums ? s.slice(0, s.lastIndexOf(nums.at(-1)!)).toLowerCase() : s.toLowerCase(), num, s.toLowerCase()];
  };
  const ka = key(a), kb = key(b);
  for (let i = 0; i < Math.max(ka.length, kb.length); i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
  return 0;
}

/** FPG compute_notation_anchorage_flags: notation -> deduped review notes of any beam under it that needs one. */
export function notationAnchorageNotes(beamNames: Map<string, string>, results: Results): Map<string, string[]> {
  const notes = new Map<string, string[]>();
  for (const [b, name] of beamNames) {
    const r = results[b];
    if (!r?.AnchorageReviewFlag) continue;
    const bucket = notes.get(name) ?? notes.set(name, []).get(name)!;
    for (const n of r.AnchorageReviewNotes ?? []) if (!bucket.includes(n)) bucket.push(n);
  }
  return notes;
}

// ── Custom notations (FPG framing/notations.py, custom part) ──

/** The nine bar fields a custom definition owns; its section comes from the first beam assigned. */
export const CUSTOM_FIELDS = ['TopRebar_i', 'TopRebar_mid', 'TopRebar_j', 'BotRebar_i', 'BotRebar_mid', 'BotRebar_j', 'Stirrup_i', 'Stirrup_mid', 'Stirrup_j'] as const;
export type CustomField = (typeof CUSTOM_FIELDS)[number];
export type CustomDef = { width: number | null; depth: number | null } & Record<CustomField, string>;

/** FPG make_blank_custom_definition */
export const blankCustomDef = (): CustomDef => ({
  width: null, depth: null,
  TopRebar_i: '3#12', TopRebar_mid: '3#12', TopRebar_j: '3#12',
  BotRebar_i: '3#12', BotRebar_mid: '3#12', BotRebar_j: '3#12',
  Stirrup_i: '#8@150 2L', Stirrup_mid: '#8@150 2L', Stirrup_j: '#8@150 2L',
});

/** FPG custom_definition_from_results: a definition seeded from one beam's section and bars. */
export function customDefFromResults(r: R): CustomDef {
  const d = blankCustomDef();
  d.width = Number(r.Width ?? 300.0);
  d.depth = Number(r.Depth ?? 450.0);
  for (const f of CUSTOM_FIELDS) if (r[f]) d[f] = r[f];
  return d;
}

/** FPG sync_provided_areas: provided areas follow the bars a beam now holds. */
export function syncProvidedAreas(r: R, cat: Cat = DEFAULT_REBAR_OPTIONS): void {
  for (const p of ['i', 'mid', 'j']) {
    r[`TopRebarArea_${p}`] = getProvAst(r[`TopRebar_${p}`], cat);
    r[`BotRebarArea_${p}`] = getProvAst(r[`BotRebar_${p}`], cat);
    r[`ShearArea_${p}_prov`] = getStirrupArea(r[`Stirrup_${p}`]);
  }
}

/**
 * FPG assign_custom_notation_to_beam (name null releases). Mutates `defs` (the first
 * assignment stamps the section), `assign`, the beam's results and, if given, the
 * naming. Refuses an unknown name or a beam whose section differs by more than 0.5 mm.
 */
export function assignCustom(
  defs: Record<string, CustomDef>, assign: Record<string, string>, results: Results, naming: Naming | null,
  beam: string, name: string | null, label = '', cat: Cat = DEFAULT_REBAR_OPTIONS,
): [boolean, string] {
  const who = label || beam;
  if (!name) {
    const was = assign[beam];
    delete assign[beam];
    return [true, was ? `Beam ${who} released from '${was}' back to automatic naming.` : ''];
  }
  const def = defs[name];
  if (!def) return [false, `'${name}' has no definition.\n\nDefine it in the Custom Beams manager first.`];
  const r = results[beam];
  if (!r || r.Type !== 'Beam') return [false, `No design results are loaded for beam ${who}.`];
  const w = Number(r.Width ?? 300.0), d = Number(r.Depth ?? 450.0);
  if (def.width == null || def.depth == null) [def.width, def.depth] = [w, d];
  else if (Math.abs(def.width - w) > 0.5 || Math.abs(def.depth - d) > 0.5)
    return [false, `Section mismatch \u2014 cannot assign '${name}' to beam ${who}.\n\n'${name}' is defined for ${pyFmt0(def.width)}x${pyFmt0(def.depth)}mm, but this beam is ${pyFmt0(w)}x${pyFmt0(d)}mm in the model.\n\nA single beam notation cannot describe two different cross-sections.`];
  for (const f of CUSTOM_FIELDS) r[f] = def[f];
  syncProvidedAreas(r, cat);
  assign[beam] = name;
  naming?.beamNames.set(beam, name);
  return [true, `Beam ${who} assigned custom notation '${name}'.`];
}

/** FPG custom_definition_design_key: the schedule key of a definition (legs from the left stirrup). */
export function customDesignKey(def: CustomDef): DesignKey {
  const split = (s: string): [string, string] => {
    const p = splitWs(String(s ?? ''));
    return p.length >= 2 ? [p[0], p[1]] : [s ?? '', '2L'];
  };
  const [si, legs] = split(def.Stirrup_i), [sm] = split(def.Stirrup_mid), [sj] = split(def.Stirrup_j);
  return [Number(def.width ?? 0), Number(def.depth ?? 0), def.TopRebar_i, def.TopRebar_mid, def.TopRebar_j, def.BotRebar_i, def.BotRebar_mid, def.BotRebar_j, si, sm, sj, legs];
}

/**
 * FPG _apply_custom_notation_overrides, as a NamingOptions.customOverride: every assigned
 * beam carries its definition's bars and name, each custom name gets one schedule entry
 * (never merged with a value-identical auto one), and unused entries are pruned.
 */
export const customOverrides =
  (defs: Record<string, CustomDef>, assign: Record<string, string>, cat: Cat = DEFAULT_REBAR_OPTIONS) =>
  (n: Naming, results: Results): boolean => {
    let changed = false;
    const done = new Set<string>();
    for (const [b, name] of Object.entries(assign)) {
      const def = defs[name];
      const r = results[b];
      if (!def || !r || r.Type !== 'Beam') continue; // missing definition, or a beam of another story
      for (const f of CUSTOM_FIELDS)
        if (r[f] !== def[f]) {
          r[f] = def[f];
          changed = true;
        }
      syncProvidedAreas(r, cat);
      if (n.beamNames.get(b) !== name) {
        n.beamNames.set(b, name);
        changed = true;
      }
      if (!done.has(name)) {
        done.add(name);
        const id = `custom:${name}`; // identity, not value: FPG's CustomDesignKey
        n.uniqueDesigns.delete(id);
        n.uniqueDesigns.set(id, { key: customDesignKey({ ...def, width: def.width ?? Number(r.Width ?? 300.0), depth: def.depth ?? Number(r.Depth ?? 450.0) }), name, custom: true });
        changed = true;
      }
    }
    const used = new Set(n.beamNames.values());
    for (const [id, d] of [...n.uniqueDesigns])
      if (!used.has(d.name)) {
        n.uniqueDesigns.delete(id);
        changed = true;
      }
    return changed;
  };
