import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo, useState } from 'react';
import { useApp } from '../model/store';
import { emptyBeamDesign } from '../model/types';
import { framingStories, namingOf, scheduleRows } from '../beam/schedule';
import { Modal } from './Dialogs';
const POS = ['Left', 'Mid', 'Right'];
/** Beam Design → Generate Framing Plan & Beam Schedule: pick stories and naming, see the schedule, export. */
export function FramingPlanDialog() {
    const model = useApp((s) => s.model);
    const set = useApp((s) => s.setBeamDesign);
    const settings = (model.beamDesign ?? emptyBeamDesign()).settings;
    const saved = namingOf(settings);
    // text boxes are edited locally and saved on blur, so typing is one undo step, not one per key
    const [prefix, setPrefix] = useState(saved.prefix);
    const [bot, setBot] = useState(String(saved.mergeThrBot));
    const [stir, setStir] = useState(String(saved.mergeThrStirrup));
    const num = (s, d) => (s.trim() && Number.isFinite(Number(s)) ? Number(s) : d); // FPG: a bad box falls back to the default
    const naming = { prefix, mergeThrBot: num(bot, 200), mergeThrStirrup: num(stir, 10) };
    const save = (patch) => set((b) => ({ ...b, settings: { ...b.settings, ...patch } }));
    const saveNaming = () => {
        if (prefix !== saved.prefix || naming.mergeThrBot !== saved.mergeThrBot || naming.mergeThrStirrup !== saved.mergeThrStirrup)
            save({ notationPrefix: prefix, mergeThrBot: naming.mergeThrBot, mergeThrStirrup: naming.mergeThrStirrup });
    };
    const picked = framingStories(model);
    const toggle = (name) => save({ framingStories: picked.includes(name) ? picked.filter((n) => n !== name) : [...picked, name] });
    const rows = useMemo(() => scheduleRows(model, picked, naming), 
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, picked.join('\n'), naming.prefix, naming.mergeThrBot, naming.mergeThrStirrup]);
    return (_jsx(Modal, { title: "Generate Framing Plan & Beam Schedule", wide: true, children: _jsxs("div", { className: "framing-plan", children: [_jsxs("div", { className: "framing-side", children: [_jsx("b", { children: "Stories" }), model.stories.map((s) => (_jsxs("label", { children: [_jsx("input", { type: "checkbox", checked: picked.includes(s.name), onChange: () => toggle(s.name) }), " ", s.name] }, s.name))), _jsx("b", { children: "Naming" }), _jsxs("label", { children: ["Notation prefix ", _jsx("input", { value: prefix, onChange: (e) => setPrefix(e.target.value), onBlur: saveNaming })] }), _jsxs("label", { children: ["Bottom-steel merge threshold ", _jsx("input", { value: bot, onChange: (e) => setBot(e.target.value), onBlur: saveNaming }), " mm\u00B2"] }), _jsxs("label", { children: ["Stirrup merge threshold ", _jsx("input", { value: stir, onChange: (e) => setStir(e.target.value), onBlur: saveNaming }), " mm\u00B2/m"] }), _jsx("button", { disabled: true, title: "Coming soon (task 8)", children: "Export PDF\u2026" }), _jsx("button", { disabled: true, title: "Coming soon (task 9)", children: "Export Excel\u2026" })] }), _jsxs("div", { className: "framing-table", children: [!rows.length && _jsx("div", { className: "muted", children: "No designed beams on the picked stories. Run Beam design with ETABS demand first." }), !!rows.length && (_jsxs("table", { className: "beam-grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Story" }), _jsx("th", { children: "Notation" }), _jsx("th", { children: "Group" }), _jsx("th", { children: "W\u00D7D" }), POS.map((p) => _jsxs("th", { children: ["Top ", p] }, `t${p}`)), POS.map((p) => _jsxs("th", { children: ["Bot ", p] }, `b${p}`)), POS.map((p) => _jsxs("th", { children: ["Stirrup ", p] }, `s${p}`)), _jsx("th", { children: "Legs" }), _jsx("th", { children: "Nos" }), _jsx("th", { children: "Review" })] }) }), _jsx("tbody", { children: rows.map((r) => (_jsxs("tr", { children: [_jsx("td", { children: r.story }), _jsx("th", { children: r.notation }), _jsx("td", { children: r.group ?? '' }), _jsxs("td", { children: [r.width, "\u00D7", r.depth] }), [...r.top, ...r.bottom, ...r.stirrups].map((v, i) => _jsx("td", { children: v }, i)), _jsx("td", { children: r.legs }), _jsx("td", { children: r.count }), _jsx("td", { title: r.review.join('\n'), children: r.review.length ? '⚠' : '' })] }, `${r.story}/${r.notation}`))) })] }))] })] }) }));
}
