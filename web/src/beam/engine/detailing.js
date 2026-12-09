import { DEFAULT_REBAR_OPTIONS, RebarCombo, beamOrientation, choosePreferredMiddleOption, getAllowedMiddleOptions, getAllowedMiddleOptionsBilateral, getBaseDia, getColumnDimParallelToBeam, getMaxBarDiaInComb, getStirrupArea, getStirrupDia, getStirrupLegs, isFourBarOption, meetsRule8, orZero, pyInt, pyMax, pyRound, rebarSortKey, selectLongitudinalRebar, selectLongitudinalRebarConstrained, selectStirrup, selectStirrupConstrainedV2, sortByKey, } from './rebar';
/** Python f"{x:.0f}": the exact binary value, ties to even. */
export function pyFmt0(x) {
    const r = pyRound(Math.abs(x)).toFixed(0);
    return x < 0 || Object.is(x, -0) ? `-${r}` : r;
}
/** `any(name.strip() == x.strip() for x in excluded)` */
export const isExcluded = (name, excluded) => [...excluded].some((x) => x.trim() === name.trim());
const TOL = 0.05; // coordinate tolerance in metres
/** Integer grid coordinates, so lookups never compare floats. */
export const roundedJoint = (x, y) => `${pyRound(x / TOL)},${pyRound(y / TOL)}`;
const noSpace = (s) => s.replaceAll(' ', '');
/** Catalogue options named (spaces ignored) in `allowed`, not excluded from the top face. */
function optionsIn(allowed, cat, extra = () => true) {
    const clean = allowed.map(noSpace);
    return cat.filter((o) => clean.includes(noSpace(o.comb)) && extra(o) && !(o.excluded_top ?? false));
}
/** 20d cap for the top-middle bars: the more lenient of the two end caps. */
export const topMidDiaCap = (r) => Math.max(r.MaxAllowedDia_i ?? 999.0, r.MaxAllowedDia_j ?? 999.0);
/** Marks a beam as widened past its IS 13920 Cl 7.1.1 20d cap to meet demand. */
export function flagAnchorageReview(r, message) {
    r.AnchorageReviewNotes ??= [];
    if (!r.AnchorageReviewNotes.includes(message))
        r.AnchorageReviewNotes.push(message);
    r.AnchorageReviewFlag = true;
}
/** Final-state 20d audit: flags any position whose bars exceed its cap, whichever pass chose them. */
export function auditAnchorageCompliance(results) {
    let flagged = 0;
    for (const r of Object.values(results)) {
        if (r.Type !== 'Beam')
            continue;
        const checks = [
            ['Top Left', r.TopRebar_i ?? '', r.MaxAllowedDia_i ?? 999.0],
            ['Top Right', r.TopRebar_j ?? '', r.MaxAllowedDia_j ?? 999.0],
            ['Top Middle', r.TopRebar_mid ?? '', topMidDiaCap(r)],
            ['Bottom', r.BotRebar_mid ?? '', r.MaxAllowedDia ?? 999.0],
        ];
        for (const [pos, comb, cap] of checks) {
            if (!comb || comb === 'None' || cap >= 999.0)
                continue;
            const clean = String(comb).replaceAll(' (Insufficient!)', '').trim();
            if (clean && getMaxBarDiaInComb(clean) > cap) {
                flagAnchorageReview(r, `${pos}: provided '${clean}' exceeds 20d anchorage cap (MaxAllowedDia=${pyFmt0(cap)}mm) — verify joint anchorage/detailing.`);
                flagged += 1;
            }
        }
    }
    return flagged;
}
export function applyRebarMapping(results, opts = {}) {
    const excluded = opts.excluded ?? new Set();
    const chains = opts.chains ?? {};
    const mdl = opts.minDiffLongitudinal ?? 0.0;
    const mds = opts.minDiffStirrups ?? 0.0;
    const enforce20d = opts.enforce20d ?? true;
    const cat = opts.cat ?? DEFAULT_REBAR_OPTIONS;
    // Plan points carrying a column (Rule 4 column detector); a later column at a joint wins.
    const columnJoints = new Set();
    const columnByJoint = new Map();
    for (const r of Object.values(results)) {
        if (r.Type !== 'Column')
            continue;
        const ki = roundedJoint(r.Xi ?? 0.0, r.Yi ?? 0.0);
        const kj = roundedJoint(r.Xj ?? 0.0, r.Yj ?? 0.0);
        columnJoints.add(ki).add(kj);
        columnByJoint.set(ki, r).set(kj, r);
    }
    // MaxAllowedDia per beam end from the 20d rule (IS 13920 Clause 7.1.1 & 8.2.1)
    for (const r of Object.values(results)) {
        if (r.Type !== 'Beam')
            continue;
        const xi = r.Xi ?? 0.0, yi = r.Yi ?? 0.0, xj = r.Xj ?? 0.0, yj = r.Yj ?? 0.0;
        const orient = beamOrientation(xj - xi, yj - yi);
        if (!enforce20d) {
            r.MaxAllowedDia_i = 999.0;
            r.MaxAllowedDia_j = 999.0;
            r.MaxAllowedDia = 999.0;
            r.AnchorageReviewNotes = [];
            r.AnchorageReviewFlag = false;
            continue;
        }
        let minColDim = 999999.0;
        const colI = columnByJoint.get(roundedJoint(xi, yi));
        const colJ = columnByJoint.get(roundedJoint(xj, yj));
        let dimI = null;
        let dimJ = null;
        if (colI) {
            dimI = getColumnDimParallelToBeam(colI, orient);
            if (dimI)
                minColDim = Math.min(minColDim, dimI);
        }
        if (colJ) {
            dimJ = getColumnDimParallelToBeam(colJ, orient);
            if (dimJ)
                minColDim = Math.min(minColDim, dimJ);
        }
        r.MaxAllowedDia_i = dimI ? dimI / 20.0 : 999.0;
        r.MaxAllowedDia_j = dimJ ? dimJ / 20.0 : 999.0;
        r.MaxAllowedDia = minColDim < 999999.0 ? minColDim / 20.0 : 999.0;
        r.AnchorageReviewNotes = [];
        r.AnchorageReviewFlag = false;
    }
    initTopRebars(mdl, results, cat);
    const jointEnds = coordinateTopRebars(chains, excluded, mdl, results, cat);
    harmonizeLayer1Diameters(chains, excluded, jointEnds, mdl, results, cat);
    initBottomRebars(mdl, results, cat);
    coordinateBottomContinuity(chains, excluded, results, cat);
    coordinateStirrups(columnJoints, mdl, mds, results, cat);
    auditAnchorageCompliance(results);
}
/** Tighten "#8@150 2L" to "#8@<maxS> 2L"; tighter spacings are kept. */
function capSpacing(stirrupComb, maxS) {
    if (!stirrupComb || stirrupComb === 'None')
        return `#8@${maxS} 2L`;
    const parts = stirrupComb.split(/\s+/).filter((p) => p !== '');
    if (parts.length >= 2 && parts[0].includes('@')) {
        const at = parts[0].indexOf('@');
        const diaPart = parts[0].slice(0, at);
        const n = pyInt(parts[0].slice(at + 1));
        const newSpacing = n !== null && n <= maxS ? parts[0] : `${diaPart}@${maxS}`;
        return [newSpacing, ...parts.slice(1)].join(' ');
    }
    return stirrupComb;
}
const has12Dia = (comb) => RebarCombo.parse(comb).dias.has(12);
function initTopRebars(mdl, results, cat) {
    // 1. Initialise top rebars by local unconstrained matching
    for (const r of Object.values(results)) {
        if (r.Type !== 'Beam')
            continue;
        const [ci, ai] = selectLongitudinalRebar(r.TopArea_i ?? 0.0, true, mdl, r.MaxAllowedDia_i ?? 999.0, cat);
        const [cm, am] = selectLongitudinalRebar(r.TopArea_mid ?? 0.0, true, mdl, topMidDiaCap(r), cat);
        const [cj, aj] = selectLongitudinalRebar(r.TopArea_j ?? 0.0, true, mdl, r.MaxAllowedDia_j ?? 999.0, cat);
        r.TopRebar_i = ci;
        r.TopRebarArea_i = ai;
        r.TopRebar_mid = cm;
        r.TopRebarArea_mid = am;
        r.TopRebar_j = cj;
        r.TopRebarArea_j = aj;
    }
}
/**
 * Rule 3 Part A: every collinear end meeting at a joint takes the joint's
 * heaviest combination, upscaled to the largest base diameter any of those
 * beams uses. FPG writes this loop twice, identically; returns `changed`.
 */
function coordinateJoints(jointEnds, results, cat) {
    let changed = false;
    for (const ends of jointEnds.values()) {
        if (ends.length <= 1)
            continue;
        let maxArea = 0.0;
        let maxComb = 'None';
        for (const [name, end] of ends) {
            const r = results[name];
            const comb = r[end === 'i' ? 'TopRebar_i' : 'TopRebar_j'] ?? 'None';
            const area = r[end === 'i' ? 'TopRebarArea_i' : 'TopRebarArea_j'] ?? 0.0;
            if (area > maxArea) {
                maxArea = area;
                maxComb = comb;
            }
        }
        if (maxComb !== 'None') {
            let maxBeamDiaAtJoint = 0;
            for (const [name] of ends) {
                const r = results[name];
                maxBeamDiaAtJoint = Math.max(maxBeamDiaAtJoint, getBaseDia(r.TopRebar_i ?? '3#12'), getBaseDia(r.TopRebar_mid ?? '3#12'), getBaseDia(r.TopRebar_j ?? '3#12'));
            }
            if (getBaseDia(maxComb) < maxBeamDiaAtJoint) {
                const jointMaxDia = Math.min(...ends.map(([n, e]) => results[n][e === 'i' ? 'MaxAllowedDia_i' : 'MaxAllowedDia_j'] ?? 999.0));
                [maxComb, maxArea] = selectLongitudinalRebarConstrained(maxArea, true, maxBeamDiaAtJoint, 0.0, jointMaxDia, cat);
            }
        }
        if (maxComb !== 'None') {
            for (const [name, end] of ends) {
                const r = results[name];
                const key = end === 'i' ? 'TopRebar_i' : 'TopRebar_j';
                if (r[key] !== maxComb) {
                    r[key] = maxComb;
                    r[end === 'i' ? 'TopRebarArea_i' : 'TopRebarArea_j'] = maxArea;
                    changed = true;
                }
            }
        }
    }
    return changed;
}
/**
 * Rule 1 Part B: each beam's supports take its largest base diameter, and the
 * top middle is re-derived from both supports (Rules 9, 14, 15). FPG writes
 * this loop twice, differing only in the flag label; returns `changed`.
 */
function coordinateBeamSpans(results, mdl, cat, flagLabel) {
    let changed = false;
    for (const r of Object.values(results)) {
        if (r.Type !== 'Beam')
            continue;
        const tI = r.TopRebar_i ?? '3#12';
        const tM = r.TopRebar_mid ?? '3#12';
        const tJ = r.TopRebar_j ?? '3#12';
        const diaI = getBaseDia(tI);
        const diaJ = getBaseDia(tJ);
        let maxBeamDia = Math.max(diaI, getBaseDia(tM), diaJ);
        if (maxBeamDia === 0)
            maxBeamDia = 12;
        // A support Part A already brought to maxBeamDia that meets demand is kept.
        const end = (dia, comb, s) => {
            const cur = r[`TopRebarArea_${s}`] ?? 0.0;
            if (dia === maxBeamDia && cur >= pyMax(orZero(r[`TopArea_${s}`] ?? 0.0) + mdl, 339.0))
                return [comb, cur];
            return selectLongitudinalRebarConstrained(r[`TopArea_${s}`] ?? 0.0, true, maxBeamDia, mdl, r[`MaxAllowedDia_${s}`] ?? 999.0, cat);
        };
        const [newI, areaI] = end(diaI, tI, 'i');
        const [newJ, areaJ] = end(diaJ, tJ, 'j');
        // Rule 9 + Rule 14: the middle must connect cleanly to both supports
        let allowed = optionsIn(getAllowedMiddleOptionsBilateral(newI, newJ), cat);
        if (!allowed.length)
            allowed = optionsIn(getAllowedMiddleOptions(newI), cat); // left-only fallback
        const cap = topMidDiaCap(r);
        const valMid = pyMax(orZero(r.TopArea_mid ?? 0.0) + mdl, 339.0);
        const candidates = allowed.filter((o) => o.ast >= valMid && !isFourBarOption(o.comb) && getMaxBarDiaInComb(o.comb) <= cap);
        let newM;
        let areaM;
        if (candidates.length) {
            const best = choosePreferredMiddleOption(newI, newJ, candidates, false, valMid, cat);
            newM = best.comb;
            areaM = Number(best.ast);
        }
        else {
            // Ignore the 20d cap, since the supports are upscaled
            const unconstrained = allowed.filter((o) => o.ast >= valMid && !isFourBarOption(o.comb));
            if (unconstrained.length) {
                const best = sortByKey(unconstrained, rebarSortKey)[0];
                newM = best.comb;
                areaM = Number(best.ast);
                if (getMaxBarDiaInComb(best.comb) > cap)
                    flagAnchorageReview(r, `${flagLabel}: required ${pyFmt0(valMid)} mm² not achievable within MaxAllowedDia=${pyFmt0(cap)}mm; widened to '${best.comb}' to meet demand — verify joint anchorage.`);
            }
            else {
                const non4 = allowed.filter((o) => !isFourBarOption(o.comb) && getMaxBarDiaInComb(o.comb) <= cap);
                const withinMax = non4.length ? non4 : allowed.filter((o) => getMaxBarDiaInComb(o.comb) <= cap);
                if (withinMax.length) {
                    sortByKey(withinMax, rebarSortKey);
                    const best = withinMax[withinMax.length - 1];
                    newM = best.ast >= valMid ? best.comb : `${best.comb} (Insufficient!)`;
                    areaM = Number(best.ast);
                }
                else if (allowed.length) {
                    // Nothing respects the cap: the smallest exceeding diameter
                    sortByKey(allowed, (o) => [getMaxBarDiaInComb(o.comb), Number(o.ast)]);
                    newM = `${allowed[0].comb} (Insufficient!)`;
                    areaM = Number(allowed[0].ast);
                }
                else {
                    newM = '3#12 (Insufficient!)';
                    areaM = 339.0;
                }
            }
        }
        // Rule 15: the middle carries at least 25% of the heavier support, within the legal pool
        const rule15Floor = 0.25 * Math.max(areaI, areaJ);
        if (areaM < rule15Floor && !newM.includes('(Insufficient!)')) {
            const pool15 = allowed.filter((o) => o.ast >= rule15Floor && !isFourBarOption(o.comb) && getMaxBarDiaInComb(o.comb) <= cap);
            if (pool15.length) {
                const best15 = sortByKey(pool15, rebarSortKey)[0];
                if (best15.ast > areaM) {
                    newM = best15.comb;
                    areaM = Number(best15.ast);
                }
            }
        }
        for (const [pos, comb, area] of [['i', newI, areaI], ['mid', newM, areaM], ['j', newJ, areaJ]]) {
            if (r[`TopRebar_${pos}`] !== comb) {
                r[`TopRebar_${pos}`] = comb;
                r[`TopRebarArea_${pos}`] = area;
                changed = true;
            }
        }
    }
    return changed;
}
function coordinateTopRebars(chains, excluded, mdl, results, cat) {
    // 2. Coordinate base diameters within beams (Rule 1) and across joints (Rule 3).
    // Stepped/standalone and lowered beams are kept out of joint coordination.
    const standalone = new Set();
    for (const [chainName, chain] of Object.entries(chains))
        if (chainName.startsWith('Standalone Beam'))
            for (const b of chain)
                standalone.add(b.Name);
    for (const [name, r] of Object.entries(results))
        if (r.Type === 'Beam' && Math.abs((r.Zi ?? 0.0) - (r.Zj ?? 0.0)) > 0.3)
            standalone.add(name);
    // Collinear ends grouped by snapped joint and orientation
    const jointEnds = new Map();
    const push = (key, e) => (jointEnds.get(key) ?? jointEnds.set(key, []).get(key)).push(e);
    for (const [name, r] of Object.entries(results)) {
        if (r.Type !== 'Beam' || isExcluded(name, excluded) || standalone.has(name))
            continue;
        const xi = r.Xi ?? 0.0, yi = r.Yi ?? 0.0, xj = r.Xj ?? 0.0, yj = r.Yj ?? 0.0;
        const orient = beamOrientation(xj - xi, yj - yi);
        push(`${roundedJoint(xi, yi)}|${orient}`, [name, 'i']);
        push(`${roundedJoint(xj, yj)}|${orient}`, [name, 'j']);
    }
    for (let iteration = 0; iteration < 10; iteration++) {
        let changed = coordinateJoints(jointEnds, results, cat);
        if (coordinateBeamSpans(results, mdl, cat, 'Top-Middle'))
            changed = true;
        if (!changed)
            break;
    }
    return jointEnds;
}
const HARMONIZE_MAX_OVERDESIGN_RATIO = 2.0; // up to 100% overdesign to share the chain's diameter
/** Largest top area a support capped at `limit` can carry in bars no wider than `dia`. */
function maxCompliantTopAst(limit, dia, cat) {
    const ok = cat.filter((o) => !(o.excluded ?? false) &&
        !(o.excluded_top ?? false) &&
        !isFourBarOption(o.comb) &&
        getMaxBarDiaInComb(o.comb) <= limit &&
        getMaxBarDiaInComb(o.comb) <= dia &&
        (o.type === 'both' || o.type === 'top'));
    return ok.length ? Math.max(...ok.map((o) => Number(o.ast))) : 0.0;
}
function harmonizeLayer1Diameters(chains, excluded, jointEnds, mdl, results, cat) {
    // 2B. Chain-wide layer-1 diameter harmonisation (constructability)
    if (!Object.keys(chains).length)
        return;
    for (const chain of Object.values(chains)) {
        // Most common base diameter over every top position in the chain; Counter keeps the first-seen on ties
        const votes = new Map();
        for (const b of chain) {
            const bname = b.Name ?? '';
            if (isExcluded(bname, excluded))
                continue;
            const r = results[bname] ?? {};
            if (r.Type !== 'Beam')
                continue;
            for (const key of ['TopRebar_i', 'TopRebar_mid', 'TopRebar_j']) {
                const comb = r[key] ?? '';
                if (comb && comb !== 'None') {
                    const dia = getBaseDia(comb);
                    if (dia > 0)
                        votes.set(dia, (votes.get(dia) ?? 0) + 1);
                }
            }
        }
        if (!votes.size)
            continue;
        let dominantDia = 0;
        let most = 0;
        for (const [dia, n] of votes)
            if (n > most) {
                most = n;
                dominantDia = dia;
            }
        chain.forEach((b, idxInChain) => {
            const bname = b.Name ?? '';
            if (isExcluded(bname, excluded))
                return;
            const r = results[bname] ?? {};
            if (r.Type !== 'Beam')
                return;
            let beamChanged = false;
            for (const s of ['i', 'j']) {
                const rebarKey = `TopRebar_${s}`;
                const currentComb = r[rebarKey] ?? '';
                if (getBaseDia(currentComb) === dominantDia)
                    continue;
                // Keep the joint matchable: skip when the neighbour across this end cannot take dominantDia
                const nb = s === 'i' ? (idxInChain > 0 ? chain[idxInChain - 1] : null) : idxInChain < chain.length - 1 ? chain[idxInChain + 1] : null;
                if (nb) {
                    const rn = results[nb.Name ?? ''] ?? {};
                    const o = s === 'i' ? 'j' : 'i';
                    if (rn.Type === 'Beam') {
                        const reqN = pyMax(orZero(rn[`TopArea_${o}`] ?? 0.0) + mdl, 339.0);
                        if (reqN > maxCompliantTopAst(rn[`MaxAllowedDia_${o}`] ?? 999.0, dominantDia, cat))
                            continue;
                    }
                }
                const reqArea = pyMax(orZero(r[`TopArea_${s}`] ?? 0.0) + mdl, 339.0);
                const [candComb, candArea] = selectLongitudinalRebarConstrained(reqArea, true, dominantDia, 0.0, r[`MaxAllowedDia_${s}`] ?? 999.0, cat);
                if (getBaseDia(candComb) !== dominantDia)
                    continue; // demand too high for the dominant diameter
                if (reqArea > 0 && candArea > HARMONIZE_MAX_OVERDESIGN_RATIO * reqArea)
                    continue;
                if (currentComb !== candComb) {
                    r[rebarKey] = candComb;
                    r[`TopRebarArea_${s}`] = candArea;
                    beamChanged = true;
                }
            }
            if (!beamChanged)
                return;
            // Re-apply Rule 1 within the beam, then Rules 9/14 for the middle
            const maxBeamDia = Math.max(getBaseDia(r.TopRebar_i ?? '3#12'), getBaseDia(r.TopRebar_j ?? '3#12'), 12);
            for (const s of ['i', 'j']) {
                const curDia = getBaseDia(r[`TopRebar_${s}`] ?? '3#12');
                const curArea = r[`TopRebarArea_${s}`] ?? 0.0;
                const req = pyMax(orZero(r[`TopArea_${s}`] ?? 0.0) + mdl, 339.0);
                if (curDia !== maxBeamDia || curArea < req) {
                    const [c, a] = selectLongitudinalRebarConstrained(r[`TopArea_${s}`] ?? 0.0, true, maxBeamDia, mdl, r[`MaxAllowedDia_${s}`] ?? 999.0, cat);
                    r[`TopRebar_${s}`] = c;
                    r[`TopRebarArea_${s}`] = a;
                }
            }
            const ti = r.TopRebar_i ?? '3#12';
            const tj = r.TopRebar_j ?? '3#12';
            const allowed = optionsIn(getAllowedMiddleOptionsBilateral(ti, tj), cat);
            const cap = topMidDiaCap(r);
            const valMid = pyMax(orZero(r.TopArea_mid ?? 0.0) + mdl, 339.0);
            const candidates = allowed.filter((o) => o.ast >= valMid && !isFourBarOption(o.comb) && getMaxBarDiaInComb(o.comb) <= cap);
            let best = null;
            if (candidates.length)
                best = choosePreferredMiddleOption(ti, tj, candidates, false, valMid, cat);
            else if (allowed.length) {
                const unconstrained = allowed.filter((o) => o.ast >= valMid && !isFourBarOption(o.comb));
                if (unconstrained.length)
                    best = sortByKey(unconstrained, rebarSortKey)[0];
                else {
                    const non4 = allowed.filter((o) => !isFourBarOption(o.comb) && getMaxBarDiaInComb(o.comb) <= cap);
                    let fallback = non4.length ? non4 : allowed.filter((o) => getMaxBarDiaInComb(o.comb) <= cap);
                    if (!fallback.length)
                        fallback = allowed;
                    sortByKey(fallback, rebarSortKey);
                    best = fallback[fallback.length - 1];
                }
            }
            if (best) {
                // Keep the current middle if it already meets demand within the cap
                const currMid = r.TopRebar_mid ?? '3#12';
                const currMidAst = r.TopRebarArea_mid ?? 0.0;
                if (!(currMidAst >= valMid && getMaxBarDiaInComb(currMid) <= cap)) {
                    const bestAst = Number(best.ast);
                    r.TopRebar_mid = bestAst >= valMid ? best.comb : `${best.comb} (Insufficient!)`;
                    r.TopRebarArea_mid = bestAst;
                    if (getMaxBarDiaInComb(best.comb) > cap)
                        flagAnchorageReview(r, `Top-Middle (harmonization): required ${pyFmt0(valMid)} mm² not achievable within MaxAllowedDia=${pyFmt0(cap)}mm; widened to '${best.comb}' to meet demand — verify joint anchorage.`);
                }
            }
        });
    }
    // 2B-post. Harmonisation can break Rules 3 and 1: rerun the joint and span passes
    for (let iteration = 0; iteration < 5; iteration++) {
        let changed = coordinateJoints(jointEnds, results, cat);
        if (coordinateBeamSpans(results, mdl, cat, 'Top-Middle (joint pass)'))
            changed = true;
        if (!changed)
            break;
    }
    // 2C. Terminal beam: the most economical top bars at the chain's free end, in
    // the other end's diameter family. The free end is the one no collinear
    // neighbour shares (i/j follow the drawing direction).
    const shared = new Set();
    for (const ends of jointEnds.values())
        if (ends.length > 1)
            for (const [n, e] of ends)
                shared.add(`${n}\0${e}`);
    for (const chain of Object.values(chains)) {
        if (!chain.length)
            continue;
        const bname = chain[chain.length - 1].Name ?? '';
        const r = results[bname] ?? {};
        if (!Object.keys(r).length || r.Type !== 'Beam')
            continue;
        let end;
        let other;
        if (!shared.has(`${bname}\0j`))
            [end, other] = ['j', 'i'];
        else if (!shared.has(`${bname}\0i`))
            [end, other] = ['i', 'j'];
        else
            continue; // both ends sit at joints: Rule 3 owns them
        const famDia = Math.max(getBaseDia(r[`TopRebar_${other}`] ?? '3#12'), getBaseDia(r.TopRebar_mid ?? '3#12'));
        const reqArea = pyMax(orZero(r[`TopArea_${end}`] ?? 0.0) + mdl, 339.0);
        const maxAllowed = r[`MaxAllowedDia_${end}`] ?? 999.0;
        // Only options meeting demand within the cap: this pass saves steel, never relaxes
        const cands = cat.filter((o) => getBaseDia(o.comb) === famDia &&
            !(o.excluded_top ?? false) &&
            !isFourBarOption(o.comb) &&
            (o.type === 'both' || o.type === 'top') &&
            getMaxBarDiaInComb(o.comb) <= maxAllowed &&
            Number(o.ast) >= reqArea);
        if (!cands.length)
            continue;
        const best = sortByKey(cands, rebarSortKey)[0]; // min() keeps the first of equals; so does a stable sort
        if (r[`TopRebar_${end}`] !== best.comb) {
            r[`TopRebar_${end}`] = best.comb;
            r[`TopRebarArea_${end}`] = Number(best.ast);
        }
    }
}
function initBottomRebars(mdl, results, cat) {
    // 3A. Bottom bars: the span's largest demand, at least half the heavier top support (Rules 2, 5)
    for (const r of Object.values(results)) {
        if (r.Type !== 'Beam')
            continue;
        let maxBot = Math.max(orZero(r.BotArea_i ?? 0.0), orZero(r.BotArea_mid ?? 0.0), orZero(r.BotArea_j ?? 0.0));
        const maxTop = Math.max(r.TopRebarArea_i ?? 0.0, r.TopRebarArea_j ?? 0.0);
        maxBot = Math.max(maxBot, 0.5 * maxTop);
        const [comb, area] = selectLongitudinalRebar(maxBot, false, mdl, r.MaxAllowedDia ?? 999.0, cat);
        for (const pos of ['i', 'mid', 'j']) {
            r[`BotRebar_${pos}`] = comb;
            r[`BotRebarArea_${pos}`] = area;
        }
    }
}
/** Two bottom layouts continue through a joint when they share >= 2 bars of one diameter in B1. */
function checkBottomContinuity(comb1, comb2) {
    if (!comb1 || comb1 === 'None' || !comb2 || comb2 === 'None')
        return false;
    const c1 = RebarCombo.parse(comb1).layerBarCounts(1);
    const c2 = RebarCombo.parse(comb2).layerBarCounts(1);
    for (const [dia, n1] of c1)
        if (c2.has(dia) && Math.min(n1, c2.get(dia)) >= 2)
            return true;
    return false;
}
function coordinateBottomContinuity(chains, excluded, results, cat) {
    // 3B. Chain-wide bottom continuity: the lightest per-beam choice (DP over the chain) whose
    // neighbours always share a continuous B1 diameter.
    if (!Object.keys(chains).length)
        return;
    const candidates = cat.filter((o) => !(o.excluded_bottom ?? false) && (o.type === 'bot' || o.type === 'both') && !isFourBarOption(o.comb));
    const candidateByComb = new Map(candidates.map((c) => [c.comb, c]));
    const strongest = () => candidates.reduce((m, o) => (o.ast > m.ast ? o : m));
    /** Options for one beam, widening past the 20d cap (flagged) before ever under-designing. */
    const viable = (bname) => {
        const r = results[bname];
        const minArea = r.BotRebarArea_mid ?? 339.0;
        let v = candidates.filter((o) => o.ast >= minArea && getMaxBarDiaInComb(o.comb) <= (r.MaxAllowedDia ?? 999.0));
        if (v.length)
            return [v, false];
        v = candidates.filter((o) => o.ast >= minArea);
        if (v.length) {
            flagAnchorageReview(r, `Bottom: required ${pyFmt0(minArea)} mm² not achievable within MaxAllowedDia=${pyFmt0(r.MaxAllowedDia ?? 999.0)}mm; bar diameter widened to meet structural demand — verify joint anchorage.`);
            return [v, false];
        }
        return [[strongest()], true];
    };
    const keyOf = (o, insufficient) => (insufficient ? `${o.comb} (Insufficient!)` : o.comb);
    for (const chain of Object.values(chains)) {
        const active = [];
        for (const b of chain) {
            const bname = b.Name ?? '';
            if (isExcluded(bname, excluded))
                continue;
            if ((results[bname] ?? {}).Type === 'Beam')
                active.push(bname);
        }
        if (active.length < 2)
            continue;
        const N = active.length;
        const dp = Array.from({ length: N }, () => new Map());
        const [v0, ins0] = viable(active[0]);
        for (const o of v0)
            dp[0].set(keyOf(o, ins0), { cost: o.ast, parent: null });
        let success = true;
        for (let i = 1; i < N; i++) {
            const [vi, insI] = viable(active[i]);
            for (const cur of vi) {
                let minCost = Infinity;
                let bestParent = null;
                for (const [prevComb, st] of dp[i - 1]) {
                    if (checkBottomContinuity(prevComb, cur.comb)) {
                        const cost = st.cost + cur.ast;
                        if (cost < minCost) {
                            minCost = cost;
                            bestParent = prevComb;
                        }
                    }
                }
                if (bestParent !== null)
                    dp[i].set(keyOf(cur, insI), { cost: minCost, parent: bestParent });
            }
            if (!dp[i].size) {
                success = false;
                break;
            }
        }
        if (!success || !dp[N - 1].size)
            continue; // no continuous solution: keep the per-beam picks
        let bestLast = '';
        let bestCost = Infinity;
        for (const [k, st] of dp[N - 1])
            if (st.cost < bestCost) {
                bestCost = st.cost;
                bestLast = k;
            }
        const path = [bestLast];
        let curr = bestLast;
        for (let i = N - 1; i > 0; i--) {
            curr = dp[i].get(curr).parent;
            path.push(curr);
        }
        path.reverse();
        active.forEach((bname, idx) => {
            const optComb = path[idx];
            const area = candidateByComb.get(optComb.replaceAll(' (Insufficient!)', '')).ast;
            const r = results[bname];
            for (const pos of ['i', 'mid', 'j']) {
                r[`BotRebar_${pos}`] = optComb;
                r[`BotRebarArea_${pos}`] = area;
            }
        });
    }
}
function coordinateStirrups(columnJoints, mdl, mds, results, cat) {
    // 3C. Stirrups: one diameter and leg count per beam (Rules 10, 11), confined at columns (Rule 4)
    for (const r of Object.values(results)) {
        if (r.Type !== 'Beam')
            continue;
        const sI = r.ShearArea_i ?? 0.0;
        const sM = r.ShearArea_mid ?? 0.0;
        const sJ = r.ShearArea_j ?? 0.0;
        const isColI = columnJoints.has(roundedJoint(r.Xi ?? 0.0, r.Yi ?? 0.0));
        const isColJ = columnJoints.has(roundedJoint(r.Xj ?? 0.0, r.Yj ?? 0.0));
        let [sIComb, sIArea] = selectStirrup(sI, mds, !isColI);
        let [sMComb, sMArea] = selectStirrup(sM, mds);
        let [sJComb, sJArea] = selectStirrup(sJ, mds, !isColJ);
        const maxDia = Math.max(getStirrupDia(sIComb), getStirrupDia(sMComb), getStirrupDia(sJComb));
        const legs = [sIComb, sMComb, sJComb].map(getStirrupLegs);
        const maxLegs = legs.includes('3L') ? '3L' : '2L';
        if ([sIComb, sMComb, sJComb].some((c, k) => getStirrupDia(c) !== maxDia || legs[k] !== maxLegs)) {
            [sIComb, sIArea] = selectStirrupConstrainedV2(sI, maxDia, maxLegs, mds, !isColI);
            [sMComb, sMArea] = selectStirrupConstrainedV2(sM, maxDia, maxLegs, mds);
            [sJComb, sJArea] = selectStirrupConstrainedV2(sJ, maxDia, maxLegs, mds, !isColJ);
        }
        const contains12 = ['TopRebar_i', 'TopRebar_mid', 'TopRebar_j', 'BotRebar_i', 'BotRebar_mid', 'BotRebar_j'].some((k) => has12Dia(r[k] ?? ''));
        // 90 mm next to a column when the beam carries 12 dia bars, else 100 mm; the area follows the spacing
        const confined = contains12 && (maxDia === 8 || maxDia === 10) ? 90 : 100;
        if (isColI) {
            sIComb = capSpacing(sIComb, confined);
            sIArea = getStirrupArea(sIComb);
        }
        if (isColJ) {
            sJComb = capSpacing(sJComb, confined);
            sJArea = getStirrupArea(sJComb);
        }
        // Rule 8: with 3L stirrups the top middle needs exactly 3 bars in its outer layer
        if (sIComb.includes('3L') || sMComb.includes('3L') || sJComb.includes('3L')) {
            const currentMid = r.TopRebar_mid ?? '3#12';
            if (!meetsRule8(currentMid)) {
                let allowed = optionsIn(getAllowedMiddleOptionsBilateral(r.TopRebar_i, r.TopRebar_j), cat, (o) => meetsRule8(o.comb));
                if (!allowed.length)
                    allowed = optionsIn(getAllowedMiddleOptions(r.TopRebar_i ?? '3#12'), cat, (o) => meetsRule8(o.comb));
                const valMid = pyMax((r.TopArea_mid ?? 0.0) + mdl, 339.0);
                const candidates = allowed.filter((o) => o.ast >= valMid);
                let best = null;
                if (candidates.length)
                    best = choosePreferredMiddleOption(r.TopRebar_i, r.TopRebar_j, candidates, true, valMid, cat);
                else if (allowed.length)
                    best = sortByKey(allowed, rebarSortKey)[allowed.length - 1];
                if (best !== null) {
                    // The 3-bar pool is capped by Rules 9/14, so tag a shortfall rather than hide it
                    const bestAst = Number(best.ast);
                    r.TopRebar_mid = bestAst >= valMid ? best.comb : `${best.comb} (Insufficient!)`;
                    r.TopRebarArea_mid = bestAst;
                }
                else {
                    r.TopRebar_mid = '3#12 (Insufficient!)';
                    r.TopRebarArea_mid = 339.0;
                }
            }
        }
        r.Stirrup_i = sIComb;
        r.Stirrup_mid = sMComb;
        r.Stirrup_j = sJComb;
        r.ShearArea_i_prov = sIArea;
        r.ShearArea_mid_prov = sMArea;
        r.ShearArea_j_prov = sJArea;
    }
}
