import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Right panel: which bathroom section lines are shown on the plan (and offered in the Section view).
import { useApp } from '../model/store';
import { setSectionsHidden, useBath } from './sections';
import { MIN_SINK, ZONE_KINDS, removeZone, underSunk, zoneArea, zoneName, zonesOn } from './zones';
import { fmt } from '../model/geom';
export function BathSectionsList() {
    const on = useApp((s) => s.show.bathSections);
    const cuts = useApp((s) => s.model.sectionLines) ?? []; // fallback outside the selector: a new [] each call would re-render forever
    const story = useApp((s) => s.activeStory);
    const active = useBath((s) => s.active);
    if (!on || !cuts.length)
        return null;
    const set = (ids, hidden) => useApp.getState().commit((m) => setSectionsHidden(m, ids, hidden));
    const all = cuts.map((c) => c.id);
    const shown = cuts.filter((c) => !c.hidden).length;
    return (_jsxs("div", { className: "section bath-sections-list", children: [_jsxs("h4", { children: [_jsx("span", { children: "Bath sections" }), ' ', _jsx("button", { disabled: shown === cuts.length, onClick: () => set(all, false), title: "Show every section line", children: "All" }), ' ', _jsx("button", { disabled: !shown, onClick: () => set(all, true), title: "Hide every section line", children: "None" })] }), cuts.map((c) => (_jsxs("label", { className: 'small' + (c.id === active ? ' on' : ''), title: c.story === story ? 'On this story' : `On ${c.story}; switch to that story to see it`, children: [_jsx("input", { type: "checkbox", checked: !c.hidden, onChange: (e) => set([c.id], !e.target.checked) }), " ", c.label, " ", _jsxs("span", { className: c.story === story ? '' : 'muted', children: ["\u00B7 ", c.story] })] }, c.id))), _jsxs("div", { className: "small muted", children: [shown, " of ", cuts.length, " shown. Ticked sections are drawn on the plan and listed in the Section view."] })] }));
}
/** Bath zones of the selected slab panels, each removable; says how many beams/slabs in them are sunk less than they need. */
export function BathZoneProps() {
    const story = useApp((s) => s.activeStory);
    const model = useApp((s) => s.model);
    const sel = useApp((s) => s.selection);
    const zs = zonesOn(model, story)
        .filter((z) => z.slabIds.some((id) => sel.includes(id)))
        .sort((a, b) => ZONE_KINDS.indexOf(a.kind) - ZONE_KINDS.indexOf(b.kind) || zoneName(a).localeCompare(zoneName(b)));
    if (!zs.length)
        return null;
    const low = zs.some((z) => MIN_SINK[z.kind]) ? underSunk(model, story, new Set(zs.map((z) => z.id))).size : -1;
    return (_jsxs("div", { className: "section bath-zones-list", children: [_jsx("h4", { children: _jsx("span", { children: "Bath zone" }) }), zs.map((z) => (_jsxs("div", { className: "small", style: z.kind === 'room' ? { fontWeight: 600 } : undefined, children: [zoneName(z), MIN_SINK[z.kind] ? ` ≥${MIN_SINK[z.kind]}` : '', " ", _jsxs("span", { className: "muted", children: ["\u00B7 ", z.polys.length, " panel", z.polys.length > 1 ? 's' : '', " \u00B7 ", fmt(zoneArea(z) / 1e6, 2), " m\u00B2"] }), ' ', _jsx("button", { title: "Select all panels of this zone", onClick: () => useApp.getState().setSelection(z.slabIds), children: "Select panels" }), ' ', _jsx("button", { title: z.kind === 'room' ? 'Remove this bathroom (its WC and wash areas stay)' : 'Remove this area', onClick: () => useApp.getState().commit((m) => removeZone(m, z.id)), children: "\u2715" })] }, z.id))), low >= 0 && (_jsx("div", { className: 'small' + (low ? '' : ' muted'), style: low ? { color: 'var(--danger)' } : undefined, children: low ? `${low} beam/slab${low > 1 ? 's' : ''} below the min sink (View by Sink level shows them).` : 'All beams and slabs in these areas meet the min sink.' }))] }));
}
