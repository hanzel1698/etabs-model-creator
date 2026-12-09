import { uid, withDz } from './types';
const TOL = 1; // mm
const r6 = (v) => Math.round(v * 1e6) / 1e6;
export const frameLoadKey = (l) => [l.pattern, l.kind, l.force, l.dir, l.rel, r6(l.d1), r6(l.d2), r6(l.v1), r6(l.v2)].join('|');
export const shellLoadKey = (l) => [l.pattern, l.dir, r6(l.value)].join('|');
export const jointLoadKey = (l) => [l.pattern, ...l.f.map(r6)].join('|');
const sameSet = (a, b) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
function combine(cur, load, mode) {
    const rest = (cur ?? []).filter((l) => mode === 'add' || l.pattern !== load.pattern);
    const out = mode === 'delete' ? rest : [...rest, load];
    return out.length ? out : undefined;
}
const withLoads = (x, loads) => {
    const { loads: _, ...rest } = x;
    return (loads && loads.length ? { ...rest, loads } : rest);
};
/**
 * A uniform load over part of a frame, from `a` to `b` (either order; mm, or 0–1 when `rel`). ETABS' Uniform tab
 * only covers the whole length, but a distributed load is stored as a segment with a value at each end, so this
 * is one segment with equal end values: what the Trapezoidal tab gives with the same load at both distances.
 */
export function partialUniform(base, a, b, v) {
    return { ...base, kind: 'dist', d1: Math.min(a, b), d2: Math.max(a, b), v1: v, v2: v };
}
/** Assign a frame load to the columns and beams among `ids`. */
export function assignFrameLoad(m, ids, load, mode) {
    const s = new Set(ids);
    return {
        ...m,
        columns: m.columns.map((c) => (s.has(c.id) ? withLoads(c, combine(c.loads, load, mode)) : c)),
        beams: m.beams.map((b) => (s.has(b.id) ? withLoads(b, combine(b.loads, load, mode)) : b)),
    };
}
/** Assign a shell load to the slabs among `ids`. */
export function assignShellLoad(m, ids, load, mode) {
    const s = new Set(ids);
    return { ...m, slabs: m.slabs.map((sl) => (s.has(sl.id) ? withLoads(sl, combine(sl.loads, load, mode)) : sl)) };
}
/** Paste copied loads onto the matching elements among `ids`: on top (skipping exact duplicates) or replacing all their loads. */
export function pasteLoads(m, ids, clip, replace) {
    const s = new Set(ids);
    const merge = (cur, add, key) => {
        const have = new Set(replace ? [] : (cur ?? []).map(key));
        return [...(replace ? [] : (cur ?? [])), ...add.filter((l) => !have.has(key(l)))];
    };
    if (clip.frame) {
        const f = (x) => (s.has(x.id) ? withLoads(x, merge(x.loads, clip.loads, frameLoadKey)) : x);
        return { ...m, columns: m.columns.map(f), beams: m.beams.map(f) };
    }
    return { ...m, slabs: m.slabs.map((x) => (s.has(x.id) ? withLoads(x, merge(x.loads, clip.loads, shellLoadKey)) : x)) };
}
const at = (j, story, p, dz = 0) => j.story === story && Math.abs((j.dz ?? 0) - dz) < TOL && Math.abs(j.x - p.x) < TOL && Math.abs(j.y - p.y) < TOL;
/** Assign a joint load at plan points of a story (on each of `stories`), `dz` mm off its level. */
export function assignJointLoad(m, stories, pts, load, mode, dz = 0) {
    let jl = m.jointLoads;
    for (const story of stories)
        for (const p of pts) {
            const old = jl.find((j) => at(j, story, p, dz) && j.pattern === load.pattern);
            if (old && mode !== 'add')
                jl = jl.filter((j) => j !== old);
            if (mode === 'delete')
                continue;
            if (old && mode === 'add') {
                // added on top of a load in the same pattern by summing, so a joint has one load per pattern (as in ETABS)
                jl = jl.map((j) => (j === old ? { ...j, f: j.f.map((v, i) => v + load.f[i]) } : j));
                continue;
            }
            jl = [...jl, withDz({ id: uid(), story, x: p.x, y: p.y, pattern: load.pattern, f: [...load.f] }, dz)];
        }
    return jl === m.jointLoads ? m : { ...m, jointLoads: jl };
}
export const jointLoadsAt = (m, story, p, dz = 0) => m.jointLoads.filter((j) => at(j, story, p, dz));
/** Remove the load with the given key (see *LoadKey) from the elements in `ids`, and joint loads by id. */
export function removeLoad(m, ids, key) {
    const s = new Set(ids);
    const fr = (x) => (s.has(x.id) && x.loads ? withLoads(x, x.loads.filter((l) => frameLoadKey(l) !== key)) : x);
    return {
        ...m,
        columns: m.columns.map(fr),
        beams: m.beams.map(fr),
        slabs: m.slabs.map((x) => (s.has(x.id) && x.loads ? withLoads(x, x.loads.filter((l) => shellLoadKey(l) !== key)) : x)),
        jointLoads: m.jointLoads.filter((j) => !s.has(j.id)),
    };
}
// ---------- patterns ----------
/** Delete a pattern and every load in it. */
export function deletePattern(m, name) {
    const keep = (l) => l.pattern !== name;
    const el = (x) => (x.loads?.some((l) => !keep(l)) ? withLoads(x, x.loads.filter(keep)) : x);
    return {
        ...m,
        loadPatterns: m.loadPatterns.filter((p) => p.name !== name),
        columns: m.columns.map(el),
        beams: m.beams.map(el),
        slabs: m.slabs.map(el),
        jointLoads: m.jointLoads.filter(keep),
    };
}
/** How many loads (element assignments and joint loads) use a pattern. */
export function patternUse(m, name) {
    const n = (x) => x.loads?.filter((l) => l.pattern === name).length ?? 0;
    return [...m.columns, ...m.beams, ...m.slabs].reduce((s, x) => s + n(x), 0) + m.jointLoads.filter((j) => j.pattern === name).length;
}
// ---------- carrying loads through edits that replace elements ----------
/**
 * Loads for an element made from several: the shared loads when every piece carries the same set, otherwise none
 * (`mixed` is then true so the caller can warn).
 */
export function mergedLoads(pieces, key) {
    const sets = pieces.map((p) => (p.loads ?? []).map(key));
    if (sets.every((s) => sameSet(s, sets[0])))
        return { loads: pieces[0].loads?.length ? pieces[0].loads : undefined, mixed: false };
    return { loads: undefined, mixed: true };
}
/** Joint loads at the old tops of moved columns, carried by (dx,dy) and to their new story and level offset. */
export function moveJointLoads(m, moved) {
    if (!moved.length || !m.jointLoads.length)
        return m.jointLoads;
    return m.jointLoads.map((j) => {
        const mv = moved.find((c) => at(j, c.story, c.from, c.dz));
        return mv ? withDz({ ...j, story: mv.toStory, x: mv.to.x, y: mv.to.y }, mv.toDz ?? 0) : j;
    });
}
// ---------- display ----------
const n = (v) => String(Math.round(v * 1000) / 1000);
export const DIR_LABEL = { Gravity: 'Gravity', X: 'Global X', Y: 'Global Y', Z: 'Global Z', '1': 'Local 1', '2': 'Local 2', '3': 'Local 3', PX: 'Projected X', PY: 'Projected Y', PZ: 'Projected Z', PGravity: 'Projected gravity' };
export function describeFrameLoad(l) {
    const u = l.kind === 'dist' ? (l.force === 'F' ? 'kN/m' : 'kN·m/m') : l.force === 'F' ? 'kN' : 'kN·m';
    const d = (v) => (l.rel ? n(v) : `${n(v / 1000)} m`);
    if (l.kind === 'point')
        return `point ${n(l.v1)} ${u} @ ${d(l.d1)} · ${DIR_LABEL[l.dir]}`;
    const full = l.rel && l.d1 === 0 && l.d2 === 1;
    const val = l.v1 === l.v2 ? `${n(l.v1)} ${u}` : `${n(l.v1)}→${n(l.v2)} ${u}`;
    return `${val}${full ? '' : ` from ${d(l.d1)} to ${d(l.d2)}`} · ${DIR_LABEL[l.dir]}`;
}
export const describeShellLoad = (l) => `${n(l.value)} kN/m² · ${DIR_LABEL[l.dir]}`;
export function describeJointLoad(f) {
    const names = ['Fx', 'Fy', 'Fz', 'Mx', 'My', 'Mz'];
    const parts = f.map((v, i) => (v ? `${names[i]} ${n(v)}` : '')).filter(Boolean);
    return parts.length ? parts.join(', ') : '0';
}
/** Short label for the plan: the value of a frame/shell load, or the main joint component. */
export function shortFrameLoad(l) {
    if (l.kind === 'point')
        return `P${n(l.v1)}`;
    return (l.v1 === l.v2 ? n(l.v1) : `${n(l.v1)}→${n(l.v2)}`) + (l.set ? '*' : '');
}
/** Unit of a frame load's value: line or point, force or moment. */
export const frameLoadUnit = (l) => (l.kind === 'point' ? (l.force === 'F' ? 'kN' : 'kN·m') : l.force === 'F' ? 'kN/m' : 'kN·m/m');
/** Distinct non-zero values (or joint vectors) that `items` yields, the most used first, at most `max`. */
function byUse(items, max) {
    const count = new Map();
    for (const v of items) {
        const k = JSON.stringify(v);
        count.set(k, { v, n: (count.get(k)?.n ?? 0) + 1 });
    }
    return [...count.values()].sort((a, b) => b.n - a.n).slice(0, max).map((c) => c.v);
}
/** Load values already assigned in the model: frame values per unit, shell values, joint vectors. */
export function usedLoadValues(m, pattern, max = 8) {
    const inPat = (l) => pattern === undefined || l.pattern === pattern;
    const frame = {};
    for (const f of [...m.columns, ...m.beams])
        for (const l of (f.loads ?? []).filter(inPat))
            for (const v of l.kind === 'point' ? [l.v1] : [l.v1, l.v2])
                if (v)
                    (frame[frameLoadUnit(l)] ??= []).push(+v.toFixed(3));
    return {
        frame: Object.fromEntries(Object.entries(frame).map(([u, vs]) => [u, byUse(vs, max)])),
        shell: byUse(m.slabs.flatMap((s) => (s.loads ?? []).filter(inPat).map((l) => +l.value.toFixed(3)).filter(Boolean)), max),
        joint: byUse(m.jointLoads.filter(inPat).map((j) => j.f).filter((f) => f.some(Boolean)), max),
    };
}
