import { create } from 'zustand';
import RBush from 'rbush';
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import { parseDxf, readInsUnits, unitScaleFromInsunits } from './dxf';
import { toast, useApp } from '../model/store';
import { BASE, rangeFor, rangeLevels } from '../stair/ranges';
import { pdfPageCount, renderPdfPage } from './pdf';
import { bridge } from '../etabs/bridgeClient';
const defaultMeta = {
    kind: 'none',
    fileName: '',
    filePath: undefined,
    dxfScale: 1,
    regions: [],
    sheets: [],
    hiddenLayers: [],
    opacity: 0.55,
    showText: true,
};
export const useUnderlay = create((set) => ({
    ...defaultMeta,
    dxf: null,
    dxfText: '',
    pdfBytes: null,
    pdfPages: 0,
    rendered: {},
    setupMode: false,
    version: 0,
    set: (p) => set((s) => ({ ...p, version: s.version + 1 })),
}));
export const metaOf = (s) => ({
    kind: s.kind,
    fileName: s.fileName,
    filePath: s.filePath,
    dxfScale: s.dxfScale,
    regions: s.regions,
    sheets: s.sheets,
    hiddenLayers: s.hiddenLayers,
    opacity: s.opacity,
    showText: s.showText,
});
export async function saveUnderlayMeta() {
    const s = useUnderlay.getState();
    await idbSet('underlayMeta', metaOf(s));
    if (s.kind === 'dxf' && s.fileName) {
        // remembered per file name, so loading the drawing again after removing it keeps its units
        const scales = (await idbGet('dxfScales')) ?? {};
        if (scales[s.fileName] !== s.dxfScale)
            await idbSet('dxfScales', { ...scales, [s.fileName]: s.dxfScale });
        // likewise its story regions and hidden layers, stored with the scale their coordinates are in
        const files = (await idbGet('dxfFileSetup')) ?? {};
        await idbSet('dxfFileSetup', { ...files, [s.fileName]: { scale: s.dxfScale, regions: s.regions, hiddenLayers: s.hiddenLayers } });
    }
}
const scaleRegions = (regions, f) => regions.map((r) => ({
    ...r,
    rect: { minX: r.rect.minX * f, minY: r.rect.minY * f, maxX: r.rect.maxX * f, maxY: r.rect.maxY * f },
    ref: { x: r.ref.x * f, y: r.ref.y * f },
}));
function parseDxfWith(text, scale, hiddenLayers) {
    const dxf = parseDxf(text, scale);
    dxf.layers.forEach((l) => (l.visible = !hiddenLayers.includes(l.name)));
    return dxf;
}
/** Load a DWG/DXF through the bridge and link its path; no path asks for one. Returns the path, or undefined if cancelled. */
export async function loadDxfPath(path) {
    const r = await bridge.underlay(path);
    if (r.cancelled)
        return;
    await loadDxfFile(new File([r.dxf], r.name), r.path);
    return r.path;
}
export async function loadDxfFile(file, filePath) {
    const text = await file.text();
    const prev = useUnderlay.getState();
    if (prev.kind === 'dxf' && prev.fileName === file.name) {
        // same drawing again (e.g. an updated revision): keep its units, regions and layer settings
        prev.set({ dxf: parseDxfWith(text, prev.dxfScale, prev.hiddenLayers), dxfText: text, filePath });
        await idbSet('underlayFile', text);
        await saveUnderlayMeta();
        toast(`Reloaded ${file.name}, keeping its scale and story regions.`);
        return;
    }
    const known = (await idbGet('dxfScales'))?.[file.name];
    const units = readInsUnits(text);
    let scale = known ?? unitScaleFromInsunits(units);
    let dxf = parseDxf(text, scale);
    if (known)
        toast(`Using the units last set for ${file.name} (×${known}). Change them in Underlay → Setup if needed.`);
    // Many architectural DXFs are drawn in mm but carry a wrong $INSUNITS (often inches).
    // If the bulk of the drawing (fitBox) is over 500 m after scaling but a plausible 3–500 m when read as mm,
    // the header is wrong, so fall back to mm.
    const fb = dxf.fitBox;
    const size = Math.max(fb.maxX - fb.minX, fb.maxY - fb.minY);
    if (!known && scale > 1 && size > 5e5 && size / scale >= 3e3 && size / scale <= 5e5) {
        scale = 1;
        dxf = parseDxf(text, 1);
        toast(`The DXF says its units are ${units === 1 ? 'inches' : 'code ' + units}, but that makes the plan ${(size / 1000).toFixed(0)} m across, so mm is used. Change it in Underlay → Setup if needed.`);
    }
    const setup = (await idbGet('dxfFileSetup'))?.[file.name];
    const regions = setup ? scaleRegions(setup.regions, scale / setup.scale) : [];
    const hiddenLayers = setup?.hiddenLayers ?? [];
    if (hiddenLayers.length)
        dxf.layers.forEach((l) => (l.visible = !hiddenLayers.includes(l.name)));
    if (regions.length)
        toast(`Restored the story regions last defined for ${file.name}.`);
    clearPdf();
    useUnderlay.getState().set({ ...defaultMeta, kind: 'dxf', fileName: file.name, filePath, dxfScale: scale, dxf, dxfText: text, regions, hiddenLayers, setupMode: !regions.length });
    await idbSet('underlayFile', text);
    await saveUnderlayMeta();
}
export function rescaleDxf(scale) {
    const s = useUnderlay.getState();
    if (!s.dxfText)
        return;
    const regions = scaleRegions(s.regions, scale / s.dxfScale);
    s.set({ dxfScale: scale, dxf: parseDxfWith(s.dxfText, scale, s.hiddenLayers), regions });
    saveUnderlayMeta();
}
/** Apply the underlay settings saved in a project, if the loaded underlay is the same file. */
export function applySavedMeta(m) {
    const s = useUnderlay.getState();
    if (!m.fileName || s.fileName !== m.fileName)
        return;
    const scale = m.dxfScale ?? s.dxfScale;
    const hidden = m.hiddenLayers ?? s.hiddenLayers;
    const dxf = s.kind === 'dxf' && s.dxfText ? parseDxfWith(s.dxfText, scale, hidden) : s.dxf;
    s.set({
        dxf,
        dxfScale: scale,
        hiddenLayers: hidden,
        regions: m.regions ?? s.regions,
        sheets: m.sheets ?? s.sheets,
        opacity: m.opacity ?? s.opacity,
        showText: m.showText ?? s.showText,
    });
    saveUnderlayMeta();
}
function clearPdf() {
    const s = useUnderlay.getState();
    Object.values(s.rendered).forEach((r) => URL.revokeObjectURL(r.url));
    s.set({ pdfBytes: null, pdfPages: 0, rendered: {} });
}
export async function loadPdfFile(file, storyNames) {
    const bytes = await file.arrayBuffer();
    const n = await pdfPageCount(bytes);
    clearPdf();
    // default: page i → story i (bottom-up); assume 1:100
    const sheets = storyNames.slice(0, n).map((story, i) => ({ story, page: i + 1, s: 0.352778 * 100, ref: { x: 0, y: 0 } }));
    useUnderlay.getState().set({ ...defaultMeta, kind: 'pdf', fileName: file.name, pdfBytes: bytes, pdfPages: n, sheets, dxf: null, dxfText: '' });
    await idbSet('underlayFile', bytes);
    await saveUnderlayMeta();
}
export async function ensurePageRendered(page) {
    const s = useUnderlay.getState();
    if (!s.pdfBytes || s.rendered[page])
        return;
    const r = await renderPdfPage(s.pdfBytes, page);
    const cur = useUnderlay.getState();
    cur.set({ rendered: { ...cur.rendered, [page]: r } });
}
export async function restoreUnderlay() {
    const meta = (await idbGet('underlayMeta'));
    const file = await idbGet('underlayFile');
    if (!meta || !file || meta.kind === 'none')
        return;
    if (meta.kind === 'dxf' && typeof file === 'string') {
        useUnderlay.getState().set({ ...meta, dxf: parseDxfWith(file, meta.dxfScale, meta.hiddenLayers), dxfText: file });
    }
    else if (meta.kind === 'pdf' && file instanceof ArrayBuffer) {
        const n = await pdfPageCount(file);
        useUnderlay.getState().set({ ...meta, pdfBytes: file, pdfPages: n });
    }
}
export async function removeUnderlay() {
    clearPdf();
    useUnderlay.getState().set({ ...defaultMeta, dxf: null, dxfText: '' });
    await idbDel('underlayFile');
    await idbDel('underlayMeta');
}
// ---------- per-story placement ----------
export const rectOf = (a, b) => ({ minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) });
/** Give `stories` to `reg` (added if new), taking them out of every other region; regions left empty are dropped. */
export function withStories(regions, stories, reg) {
    const next = regions.some((r) => r.id === reg.id) ? regions : [...regions, reg];
    return next.map((r) => (r.id === reg.id ? { ...reg, stories } : { ...r, stories: r.stories.filter((s) => !stories.includes(s)) })).filter((r) => r.stories.length);
}
/**
 * Story whose drawing underlays `story`'s plan: inside a stair, the open range's From level on every level of it (Base
 * has no drawing, so its designed storey's own); else the one below it while "Underlay below" is on. The lowest keeps its own.
 */
export function underlayStory(story) {
    const a = useApp.getState();
    const r = a.activeStair && a.model.stairs.find((x) => x.id === a.activeStair);
    const rg = r && rangeFor(a.model, r, a.activeRange), lv = rg && rangeLevels(a.model, rg);
    if (rg && lv)
        return rg.from === BASE ? lv.story : rg.from;
    if (!a.activeStair && !a.underlayBelow)
        return story;
    const i = a.model.stories.findIndex((s) => s.name === story);
    return i > 0 ? a.model.stories[i - 1].name : story;
}
/** Region for a story, or null (with no regions defined, the whole DXF is shown untransformed). */
export function regionFor(story) {
    const u = underlayStory(story);
    return useUnderlay.getState().regions.find((r) => r.stories.includes(u)) ?? null;
}
export function sheetFor(story) {
    const u = underlayStory(story);
    return useUnderlay.getState().sheets.find((s) => s.story === u) ?? null;
}
// ---------- snapping geometry ----------
let cache = null;
/** Underlay segments/points for the story in model coordinates, spatially indexed. */
export function underlayGeom(story) {
    const s = useUnderlay.getState();
    if (s.kind !== 'dxf' || !s.dxf)
        return null;
    const key = `${underlayStory(story)}|${s.version}|${s.setupMode}`;
    if (cache?.key === key)
        return cache;
    const reg = s.setupMode ? null : regionFor(story);
    if (!s.setupMode && s.regions.length && !reg)
        return null;
    const off = reg ? reg.ref : { x: 0, y: 0 };
    const inR = (p) => !reg || (p.x >= reg.rect.minX && p.x <= reg.rect.maxX && p.y >= reg.rect.minY && p.y <= reg.rect.maxY);
    const boxes = [];
    // keep every segment whose box overlaps the region: a line crossing it with both ends outside (a grid line running out to its bubbles) is drawn, so it must snap too
    const overlaps = (a, b) => !reg || (Math.max(a.x, b.x) >= reg.rect.minX && Math.min(a.x, b.x) <= reg.rect.maxX && Math.max(a.y, b.y) >= reg.rect.minY && Math.min(a.y, b.y) <= reg.rect.maxY);
    for (const [a0, b0] of s.dxf.segs) {
        if (!overlaps(a0, b0))
            continue;
        const a = { x: a0.x - off.x, y: a0.y - off.y }, b = { x: b0.x - off.x, y: b0.y - off.y };
        boxes.push({ minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y), a, b });
    }
    const tree = new RBush();
    tree.load(boxes);
    const pts = s.dxf.points.filter(inR).map((p) => ({ x: p.x - off.x, y: p.y - off.y }));
    cache = { key, tree, pts };
    return cache;
}
