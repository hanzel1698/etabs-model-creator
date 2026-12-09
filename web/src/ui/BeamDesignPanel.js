import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, toast } from '../model/store';
import { emptyBeamDesign } from '../model/types';
import { bridge } from '../etabs/bridgeClient';
import { beamRows, designFor, geomHash, isBeamDesignStale, sizeOf } from '../beam/design';
import { choicesFor, rebarChoices, recheck, setOverride } from '../beam/edits';
import { assignCustomBeam } from '../beam/custom';
import { openDialog } from './dialogState';
import { beamCardRebarChoices, DEFAULT_REBAR_OPTIONS } from '../beam/engine/rebar';
/** which face each bar can go on at all, from its type (no exclusions applied); topMid holds every top bar */
const FACE_USE = beamCardRebarChoices(DEFAULT_REBAR_OPTIONS.map((o) => ({ ...o, excluded: false, excluded_top: false, excluded_bottom: false })));
const POS = ['i', 'mid', 'j'];
const ROWS = [
    { label: 'Top', field: 'TopRebar', req: 'TopArea', prov: 'TopRebarArea', unit: 'mm²' },
    { label: 'Bottom', field: 'BotRebar', req: 'BotArea', prov: 'BotRebarArea', unit: 'mm²' },
    { label: 'Stirrup', field: 'Stirrup', req: 'ShearArea', prov: 'ShearArea_{p}_prov', unit: 'mm²/m' },
];
const n0 = (x) => (typeof x === 'number' ? Math.round(x).toString() : '–');
/** provided − required, signed: +72 spare, −20 short */
const diff = (req, prov) => {
    if (typeof req !== 'number' || typeof prov !== 'number')
        return '–';
    const d = Math.round(prov - req);
    return d < 0 ? `−${-d}` : `+${d}`;
};
const ELEV_PX_PER_MM = 0.08;
/** Row elevation, mm from the story level: top at dz − sink, so a sunk (cast lower) beam sits lower by its sink. */
export function rowElevation(beams) {
    const g = new Map(beams.map((b) => [b.id, { top: (b.dz ?? 0) - (b.sink ?? 0), depth: b.depth, sunk: (b.sink ?? 0) > 0 }]));
    const vals = [...g.values()];
    return { g, hi: Math.max(0, ...vals.map((e) => e.top)), lo: Math.min(...vals.map((e) => e.top - e.depth)) };
}
/** Bottom drawer of beam design mode: one card per selected beam with its rebar, editable. */
export function BeamDesignPanel() {
    const open = useApp((s) => s.beamDesignOpen);
    const model = useApp((s) => s.model);
    const selection = useApp((s) => s.selection);
    const set = useApp((s) => s.setBeamDesign);
    const [height, setHeight] = useState(null);
    const [warnings, setWarnings] = useState(null);
    const [busy, setBusy] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const ref = useRef(null);
    const bd = useMemo(() => model.beamDesign ?? emptyBeamDesign(), [model.beamDesign]);
    const beamIds = useMemo(() => {
        const beams = new Set(model.beams.map((b) => b.id));
        return selection.filter((id) => beams.has(id));
    }, [model.beams, selection]);
    const designs = useMemo(() => (open ? designFor(model, beamIds) : new Map()), [open, model, beamIds]);
    const choices = useMemo(() => rebarChoices(bd.settings), [bd.settings]);
    const stale = useMemo(() => isBeamDesignStale(model), [model]);
    // a check result describes the data it ran on: drop it when any input changes
    useEffect(() => setWarnings(null), [bd.overrides, bd.settings, bd.demand]);
    if (!open)
        return null;
    // one undo step for the whole selection; refused beams keep their naming and say why
    const assignCustom = (name) => {
        let m = model;
        const refused = [];
        for (const id of beamIds) {
            const r = assignCustomBeam(m, id, name);
            if (r.ok)
                m = { ...m, beamDesign: r.design };
            else
                refused.push(r.message.split('\n\n').slice(0, 2).join(' '));
        }
        if (m !== model)
            set(() => m.beamDesign);
        if (refused.length)
            toast(refused.length === 1 ? refused[0] : `${refused.length} beams refused. ${refused[0]}`);
    };
    const customNames = Object.keys(bd.customDefs ?? {});
    const assigned = new Set(beamIds.map((id) => bd.customAssign?.[id] ?? ''));
    const commonCustom = assigned.size > 1 ? null : ([...assigned][0] ?? '');
    const fetchDemand = async () => {
        setBusy(true);
        try {
            const r = await bridge.beamDesign(model.beams.map((b) => b.id));
            if (!useApp.getState().beamDesignOpen)
                return toast('Fetch discarded: beam design was closed while it ran.');
            const hash = geomHash(model);
            set((b) => ({ ...b, demand: r.demand, warnings: r.warnings, fetchedAt: new Date().toISOString(), geomHash: hash }));
            setWarnings(null);
            toast(`Design data for ${Object.keys(r.demand).length} of ${model.beams.length} beams${r.designRan ? ' (ETABS ran the design)' : ''}`);
        }
        catch (e) {
            toast(e.message ?? String(e));
        }
        finally {
            setBusy(false);
        }
    };
    const settings = (patch) => set((b) => ({ ...b, settings: { ...b.settings, ...patch } }));
    const exclude = (comb, face, on) => settings({ excludedCombs: { ...bd.settings.excludedCombs, [comb]: { ...bd.settings.excludedCombs[comb], [face]: on } } });
    const drag = (e) => {
        const parent = ref.current?.parentElement;
        if (!parent)
            return;
        const bottom = parent.getBoundingClientRect().bottom;
        const move = (ev) => setHeight(Math.max(140, Math.min(bottom - ev.clientY, parent.clientHeight - 40)));
        const up = () => (window.removeEventListener('pointermove', move), window.removeEventListener('pointerup', up));
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        e.preventDefault();
    };
    const card = (id, el) => {
        const beam = model.beams.find((b) => b.id === id);
        const d = designs.get(beam.story);
        const r = d?.results[id];
        if (!d || !r)
            return null;
        const ov = bd.overrides[id] ?? {};
        const w = warnings?.[id];
        const custom = bd.customAssign?.[id];
        return (_jsxs("div", { className: "beam-card", children: [_jsxs("div", { className: "beam-card-head", children: [_jsx("b", { children: beam.name ?? id }), " ", _jsx("span", { children: beam.section }), " ", _jsx("span", { className: "muted", children: beam.story }), custom && _jsx("span", { className: "beam-custom", title: "Custom notation: its bars come from the definition (Beam Design \u2192 Custom beams\u2026)", children: custom }), _jsx("div", { className: "muted beam-line", children: `${d.chainOf[id].replace(/ \[[^\]]*\]/, '')} · ${beam.name ?? id}` })] }), (() => {
                    const e = el.g.get(id);
                    const y = (z) => (el.hi - z) * ELEV_PX_PER_MM;
                    return (_jsxs("div", { className: "beam-elev", style: { height: y(el.lo) }, title: e.sunk ? 'Elevation (depth only): cast lower, sunk below the story level' : 'Elevation: depth only, not to length', children: [_jsx("div", { className: "beam-elev-level", style: { top: y(0) } }), _jsxs("div", { className: e.sunk ? 'beam-elev-beam sunk' : 'beam-elev-beam', style: { top: y(e.top), height: e.depth * ELEV_PX_PER_MM }, children: [e.depth, e.top ? ` @ ${e.top > 0 ? '+' : ''}${Math.round(e.top)}` : ''] })] }));
                })(), d.noData.has(id) ? (_jsx("div", { className: "beam-nodata", children: "No design data \u2014 fetch from ETABS" })) : (_jsxs("table", { className: "beam-grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", {}), _jsx("th", { children: "Left" }), _jsx("th", { children: "Middle" }), _jsx("th", { children: "Right" })] }) }), _jsx("tbody", { children: ROWS.map((row) => (_jsxs("tr", { children: [_jsxs("th", { children: [row.label, _jsx("div", { className: "muted beam-area", children: row.unit })] }), POS.map((p) => {
                                        const field = `${row.field}_${p}`;
                                        const cur = r[field] ?? '';
                                        const prov = row.prov.includes('{p}') ? row.prov.replace('{p}', p) : `${row.prov}_${p}`;
                                        return (_jsxs("td", { className: ov[field] ? 'overridden' : '', children: [_jsx("select", { "aria-label": `${beam.name ?? id} ${row.label} ${p}`, value: cur, disabled: !!custom, title: custom ? `Set by custom notation ${custom}` : undefined, onChange: (e) => set((b) => setOverride(b, id, field, e.target.value)), children: choicesFor(choices, field, cur).map((c) => _jsx("option", { children: c }, c)) }), ov[field] && !custom && (_jsx("button", { className: "beam-reset", title: "Back to the designed bar", onClick: () => set((b) => setOverride(b, id, field, null)), children: "\u21BA" })), _jsxs("div", { className: "muted beam-area", children: [n0(r[`${row.req}_${p}`]), " / ", n0(r[prov]), " / ", diff(r[`${row.req}_${p}`], r[prov])] })] }, p));
                                    })] }, row.label))) })] })), r.AnchorageReviewFlag && (_jsxs("div", { className: "beam-anchor", children: ["Anchorage review: ", [r.AnchorageReviewNotes].flat().filter(Boolean).join(' ')] })), w && (w.length ? _jsx("ul", { className: "beam-warn", children: w.map((x, i) => _jsx("li", { children: x }, i)) }) : _jsx("div", { className: "beam-ok", children: "\u2713 Line checks pass" }))] }, id));
    };
    const rows = beamRows(beamIds, (id) => model.beams.find((b) => b.id === id).story, designs);
    return (_jsxs("div", { ref: ref, className: "beam-panel", style: height ? { height } : undefined, 
        // keep tool shortcuts (V, C, B, Delete…) from firing while typing here
        onKeyDown: (e) => !(e.ctrlKey || e.metaKey || ['Escape', 'F8', '`'].includes(e.key)) && e.stopPropagation(), children: [_jsx("div", { className: "beam-drag", onPointerDown: drag, title: "Drag to resize" }), _jsxs("div", { className: "log-head", children: [_jsx("b", { children: "Beam design" }), _jsxs("span", { className: "muted", children: [bd.fetchedAt ? `fetched ${new Date(bd.fetchedAt).toLocaleString()}` : 'no design data yet', bd.warnings?.length ? ` · ${bd.warnings.join(' · ')}` : ''] }), _jsx("span", { style: { flex: 1 } }), _jsx("button", { disabled: busy, onClick: fetchDemand, title: "Read the required steel of every beam from the ETABS concrete design", children: busy ? 'Fetching…' : 'Fetch from ETABS' }), _jsxs("label", { className: "beam-custom-pick", title: "Give the selected beams a notation you defined (Custom beams\u2026), or back to automatic naming", children: ["Custom notation", ' ', _jsxs("select", { "aria-label": "Custom notation of the selected beams", disabled: !beamIds.length, value: commonCustom ?? '*', onChange: (e) => (e.target.value === '+' ? openDialog({ kind: 'customBeams' }) : assignCustom(e.target.value || null)), children: [commonCustom === null && _jsx("option", { value: "*", disabled: true, children: "mixed" }), _jsx("option", { value: "", children: "automatic" }), customNames.map((n) => _jsx("option", { children: n }, n)), _jsx("option", { value: "+", children: "Manage\u2026" })] })] }), _jsx("button", { className: showSettings ? 'on' : '', onClick: () => setShowSettings(!showSettings), children: "Settings" }), _jsx("button", { disabled: !beamIds.length, onClick: () => setWarnings(recheck(model, beamIds)), title: "Check the beam lines of the selected beams against the detailing rules", children: "Accept" }), _jsx("button", { onClick: () => useApp.getState().exitBeamDesign(), title: "Back to model", children: "\u2715" })] }), stale && _jsx("div", { className: "beam-stale", children: "Design data out of date: beams, columns or sections changed since the fetch. Fetch again." }), showSettings && (_jsxs("div", { className: "beam-settings", children: [_jsxs("label", { children: [_jsx("input", { type: "checkbox", checked: bd.settings.enforce20d, onChange: (e) => settings({ enforce20d: e.target.checked }) }), " 20d anchorage rule"] }), _jsxs("label", { children: ["Min. difference, longitudinal (mm\u00B2)", ' ', _jsx("input", { type: "number", min: 0, value: bd.settings.minDiffLongitudinal, onChange: (e) => settings({ minDiffLongitudinal: +e.target.value || 0 }) })] }), _jsxs("label", { children: ["Min. difference, stirrups (mm\u00B2/m)", ' ', _jsx("input", { type: "number", min: 0, value: bd.settings.minDiffStirrups, onChange: (e) => settings({ minDiffStirrups: +e.target.value || 0 }) })] }), _jsxs("details", { children: [_jsx("summary", { children: "Bars offered" }), _jsxs("table", { className: "beam-excl", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Bars" }), _jsx("th", { children: "Top" }), _jsx("th", { children: "Bottom" })] }) }), _jsx("tbody", { children: DEFAULT_REBAR_OPTIONS.map((o) => {
                                            const x = bd.settings.excludedCombs[o.comb];
                                            // ticked = offered; a face the bar's type never goes on is greyed out
                                            const box = (face, excluded) => {
                                                const used = (face === 'top' ? FACE_USE.topMid : FACE_USE.bottom).includes(o.comb);
                                                return (_jsx("td", { children: _jsx("input", { type: "checkbox", "aria-label": `Offer ${o.comb} at ${face}`, title: used ? undefined : `This bar type is never used at the ${face}`, disabled: !used, checked: used && !excluded, onChange: (e) => exclude(o.comb, face, !e.target.checked) }) }));
                                            };
                                            return (_jsxs("tr", { children: [_jsx("td", { children: o.comb }), box('top', x?.top ?? !!o.excluded_top), box('bottom', x?.bottom ?? !!o.excluded_bottom)] }, o.comb));
                                        }) })] })] })] })), _jsxs("div", { className: "beam-cards", children: [!beamIds.length && _jsx("div", { className: "muted beam-hint", children: "Select beams on the plan" }), rows.map((row) => {
                        const el = rowElevation(row.ids.map((id) => {
                            const b = model.beams.find((x) => x.id === id);
                            return { id, dz: b.dz, sink: b.sink, depth: sizeOf(model, b.section, false).Depth };
                        }));
                        return (_jsx("div", { className: "beam-row", children: row.ids.map((id, k) => [
                                k > 0 && _jsx("div", { className: row.col[k - 1] ? 'beam-gap beam-gap-col' : 'beam-gap', title: row.col[k - 1] ? 'Column' : undefined }, `gap-${id}`),
                                card(id, el),
                            ]) }, row.ids[0]));
                    })] })] }));
}
