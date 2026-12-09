import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
// Sink and upstand dialogs for the bathroom section check (app-only; nothing here reaches ETABS).
import { useEffect, useState } from 'react';
import { Modal } from '../ui/Dialogs';
import { closeDialog, useFramePick } from '../ui/dialogState';
import { endFramePick, picking, startFramePick } from '../plan/tools';
import { useApp } from '../model/store';
import { fmt } from '../model/geom';
import { addUpstand, removeUpstands, setBeamSink, setSlabSink } from './sections';
export function SinkDialog({ target, ids }) {
    const m = useApp((s) => s.model);
    const items = target === 'beam' ? m.beams.filter((b) => ids.includes(b.id)) : m.slabs.filter((s) => ids.includes(s.id));
    const cur = new Set(items.map((x) => x.sink ?? 0));
    const [v, setV] = useState(cur.size === 1 ? String([...cur][0]) : '');
    const n = Number(v);
    const ok = v.trim() !== '' && Number.isFinite(n);
    const save = () => {
        useApp.getState().commit((mm) => (target === 'beam' ? setBeamSink(mm, ids, n) : setSlabSink(mm, ids, n)));
        closeDialog();
    };
    const what = `${items.length} ${target}${items.length === 1 ? '' : 's'}`;
    return (_jsxs(Modal, { title: `Bathroom sink: ${what}`, footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", disabled: !ok, onClick: save, children: "Set" })] }), children: [_jsx("div", { className: "small muted", children: "How far the top sits below the story level, for the bathroom section check only. Not pushed to ETABS. 0 is flush; negative is an upstand above the level." }), _jsxs("label", { className: "row", children: [_jsx("span", { children: "Sink (mm)" }), _jsx("input", { type: "number", autoFocus: true, value: v, placeholder: cur.size > 1 ? 'varies' : '', onChange: (e) => setV(e.target.value), onKeyDown: (e) => e.key === 'Enter' && ok && save() })] }), _jsxs("div", { className: "row", children: [_jsx("span", {}), [150, 300].map((p) => (_jsx("button", { className: v === String(p) ? 'primary' : undefined, onClick: () => setV(String(p)), children: p }, p)))] })] }));
}
export function UpstandDialog({ beamId }) {
    const m = useApp((s) => s.model);
    const b = m.beams.find((x) => x.id === beamId);
    const L = b ? Math.hypot(b.x2 - b.x1, b.y2 - b.y1) : 0;
    const has = (m.upstands ?? []).filter((u) => u.beamId === beamId);
    const [from, setFrom] = useState('0');
    const [to, setTo] = useState(String(Math.round(L)));
    const [depth, setDepth] = useState('150');
    const [f, t, d] = [Number(from), Number(to), Number(depth)];
    const ok = L > 0 && d > 0 && Number.isFinite(f) && Number.isFinite(t) && Math.abs(t - f) > 0;
    const hidden = useFramePick((s) => !!s.done);
    // closing the dialog some other way while picking must not leave the plan in pick mode
    useEffect(() => () => void (picking() && endFramePick()), []);
    // the picker reads the nearest selected beam, so this beam alone is selected (and must be on the plan's story)
    const pick = (set, hint, then) => {
        const st = useApp.getState();
        if (b && b.story !== st.activeStory)
            st.setActiveStory(b.story);
        st.setSelection([beamId]);
        startFramePick((tt, len) => (set(String(Math.round(tt * len))), then?.()), hint);
    };
    const pickFrom = (then) => pick(setFrom, 'Upstand start: click where it begins along the beam.', then);
    const pickTo = () => pick(setTo, 'Upstand end: click where it stops along the beam.');
    const pickBtn = (run, what) => (_jsx("button", { title: `Pick on plan: click a point along the beam; its distance from the beam start fills ${what}`, onClick: run, children: "\u2316 Pick" }));
    const save = () => {
        useApp.getState().commit((mm) => addUpstand(mm, beamId, f / L, t / L, d));
        closeDialog();
    };
    return (_jsxs(Modal, { hidden: hidden, title: `Upstand on ${b?.section ?? 'beam'}`, footer: _jsxs(_Fragment, { children: [has.length > 0 && (_jsxs("button", { className: "danger", onClick: () => (useApp.getState().commit((mm) => removeUpstands(mm, beamId)), closeDialog()), children: ["Remove ", has.length, " upstand", has.length === 1 ? '' : 's'] })), _jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", disabled: !ok, onClick: save, children: "Add" })] }), children: [_jsxs("div", { className: "small muted", children: ["A nib cast on top of the beam, for the bathroom section check only (not pushed to ETABS). All values in mm; From and To are measured from the beam's start (it is ", fmt(L), " mm long)."] }), _jsxs("div", { className: "row", children: [_jsx("span", { id: "up-from", children: "From" }), _jsx("input", { "aria-labelledby": "up-from", type: "number", autoFocus: true, value: from, onChange: (e) => setFrom(e.target.value) }), pickBtn(() => pickFrom(), 'From')] }), _jsxs("div", { className: "row", children: [_jsx("span", { id: "up-to", children: "To" }), _jsx("input", { "aria-labelledby": "up-to", type: "number", value: to, onChange: (e) => setTo(e.target.value) }), pickBtn(pickTo, 'To')] }), _jsxs("div", { className: "row", children: [_jsx("span", {}), _jsx("button", { title: "Pick on plan: click the start, then the end, along the beam", onClick: () => pickFrom(pickTo), children: "\u2316 Pick start and end" })] }), _jsxs("label", { className: "row", children: [_jsx("span", { children: "Height" }), _jsx("input", { type: "number", value: depth, onChange: (e) => setDepth(e.target.value), onKeyDown: (e) => e.key === 'Enter' && ok && save() })] })] }));
}
