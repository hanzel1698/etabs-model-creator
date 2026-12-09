// All lengths are millimetres. Plan axes: X right, Y up (same as ETABS global).
export const defaultStairParams = () => ({ fck: 25, fy: 500, cover: 20, bar: 12, dbar: 8, ff: 1.5, ll: 4, gc: 25, gf: 1.5, T: 300, R: 150, width: 1200, t: 200, tl: 200 });
// ---------- loads (values in kN, kN/m, kN/m², kN·m; absolute distances in mm) ----------
export const PATTERN_TYPES = ['Dead', 'SuperDead', 'Live', 'ReduceLive', 'Rooflive', 'Snow', 'Wind', 'Quake', 'Notional', 'Other'];
/** Gravity acts down (positive value = downward); X/Y/Z global; 1/2/3 local axes; P* projected. */
export const LOAD_DIRS = ['Gravity', 'X', 'Y', 'Z', '1', '2', '3', 'PX', 'PY', 'PZ', 'PGravity'];
export const DEFAULT_BEAM_DESIGN_SETTINGS = {
    enforce20d: true, minDiffLongitudinal: 0, minDiffStirrups: 0, excludedCombs: {},
};
export const emptyBeamDesign = () => ({
    settings: { ...DEFAULT_BEAM_DESIGN_SETTINGS, excludedCombs: {} }, demand: {}, overrides: {},
});
export const emptyModel = () => ({
    baseElevation: 0,
    stories: [
        { name: 'Story1', height: 3000, isMaster: true, similarTo: '' },
        { name: 'Story2', height: 3000, isMaster: false, similarTo: 'Story1' },
        { name: 'Story3', height: 3000, isMaster: false, similarTo: 'Story1' },
    ],
    grids: [],
    refPlanes: [],
    columns: [],
    beams: [],
    slabs: [],
    stairs: [],
    frameSections: [
        { name: 'C400x400', shape: 'Rectangle', t3: 400, t2: 400, material: '4000Psi', fromEtabs: false },
        { name: 'B300x500', shape: 'Rectangle', t3: 500, t2: 300, material: '4000Psi', fromEtabs: false },
    ],
    slabSections: [{ name: 'S150', thickness: 150, material: '4000Psi', fromEtabs: false }],
    materials: [{ name: '4000Psi', type: 'Concrete' }],
    pushedIds: [],
    loadPatterns: defaultPatterns(),
    jointLoads: [],
    pushedJointKeys: [],
});
/** `m` as the stair engine sees it: inside a stair the view model already is one, elsewhere it has no stair. */
export const asStair = (m) => ('flights' in m ? m : { ...m, flights: [], landings: [], spans: [], stair: defaultStairParams() });
export const emptyStairModel = () => ({ ...emptyModel(), flights: [], landings: [], spans: [], stair: defaultStairParams() });
export const defaultPatterns = () => [
    { name: 'Dead', type: 'Dead', selfWeight: 1 },
    { name: 'SDL', type: 'SuperDead', selfWeight: 0 },
    { name: 'Live', type: 'Live', selfWeight: 0 },
];
// Ids double as ETABS GUIDs, so they must be RFC-4122 shaped (randomUUID is missing on plain-http origins).
export const uid = () => crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
export function storyElevations(m) {
    const out = {};
    let z = m.baseElevation;
    m.stories.forEach((s, i) => {
        out[s.name] = { bottom: z, top: z + s.height, index: i };
        z += s.height;
    });
    return out;
}
/** Stories a column passes through, bottom → top (one story unless it was joined). */
export function columnStories(m, c) {
    if (!c.base || c.base === c.story)
        return [c.story];
    const names = m.stories.map((s) => s.name);
    const lo = names.indexOf(c.base), hi = names.indexOf(c.story);
    return lo < 0 || hi < lo ? [c.story] : names.slice(lo, hi + 1);
}
/** The column stands on `story` (a joined column stands on every story it spans). */
export const columnOn = (m, c, story) => c.story === story || (!!c.base && columnStories(m, c).includes(story));
/** Ids of columns that stop at their top floor: no column continues at the same point on the story above (top-story columns excluded). */
export function terminatingColumns(m) {
    const names = m.stories.map((s) => s.name);
    // shortcut: points matched by rounding to 1 mm, so columns 0.5 mm apart can miss; use a TOL search if that bites
    const key = (s, c) => `${s}|${Math.round(c.x)}|${Math.round(c.y)}`;
    const on = new Set(m.columns.flatMap((c) => columnStories(m, c).map((s) => key(s, c))));
    const out = new Set();
    for (const c of m.columns) {
        const up = names[names.indexOf(c.story) + 1];
        if (up && !on.has(key(up, c)))
            out.add(c.id);
    }
    return out;
}
/** Bottom and top elevation of a column, or null if its story is missing. */
export function columnSpan(el, c) {
    const top = el[c.story];
    if (!top)
        return null;
    const bot = c.base && el[c.base] && el[c.base].index <= top.index ? el[c.base] : top;
    return { bottom: bot.bottom + (c.baseDz ?? 0), top: top.top + (c.dz ?? 0) };
}
/** The column runs up to or through the level of `x` (a beam or slab, on its story level or a reference plane). */
export function columnReaches(m, c, x) {
    const el = storyElevations(m);
    const span = columnSpan(el, c), z = levelZ(el, x);
    return !!span && z !== null && z > span.bottom + LEVEL_TOL && z <= span.top + LEVEL_TOL;
}
/** Elevation of a beam, slab or joint load (its story level plus its offset), or null if its story is missing. */
export const levelZ = (el, x) => (el[x.story] ? el[x.story].top + (x.dz ?? 0) : null);
/** Elevations of a beam's two ends, or null if its story is missing. (Beams are level here; kept as a pair for the stair engine.) */
export function beamEndsZ(el, b) {
    const z = levelZ(el, b);
    return z === null ? null : [z, z];
}
/**
 * Story and offset for something at elevation `z`: the story whose level it is (offset 0), else the story it lies in,
 * as ETABS assigns it (above the level below, up to this level), with a negative offset. Below the first story's level
 * it is the first story; above the top story, the top story with a positive offset. Null with no stories.
 */
export function placeAt(m, z) {
    let top = m.baseElevation;
    for (const s of m.stories) {
        top += s.height;
        if (z <= top + LEVEL_TOL)
            return { story: s.name, dz: Math.abs(z - top) <= LEVEL_TOL ? 0 : z - top };
    }
    const last = m.stories[m.stories.length - 1];
    return last ? { story: last.name, dz: z - top } : null;
}
/**
 * Where an element off its story level sits, for labels: the reference plane at that elevation, else its offset
 * ("−1500"). Empty for an element on its story level.
 */
export function levelTag(m, x) {
    if (!x.dz)
        return '';
    const z = levelZ(storyElevations(m), x);
    const rp = z === null ? undefined : m.refPlanes.find((r) => Math.abs(r.z - z) <= LEVEL_TOL);
    return rp?.name ? rp.name : `${x.dz > 0 ? '+' : '−'}${Math.round(Math.abs(x.dz))}`;
}
/** Elevations closer than this (mm) are the same level. */
export const LEVEL_TOL = 1;
/** `x` with offset `dz`; an offset of 0 is left out, so on-level elements keep their usual shape. */
export function withDz(x, dz) {
    const { dz: _, ...rest } = x;
    return (Math.abs(dz) > 1e-6 ? { ...rest, dz } : rest);
}
