import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useApp, viewModel, planeLevel, stairLevelSteps } from '../model/store';
import { fmt } from '../model/geom';
import { setTool } from '../plan/tools';
import { deleteStair, renameStair, setTypicals } from '../stair/regions';
import { BASE, levelNames, rangeFor, rangeLevels, rangesOf, validateRanges } from '../stair/ranges';
import { uid } from '../model/types';
/** Left panel list of stair boxes: draw one, open one to design it, rename, delete. */
export function StairsList() {
    const stairs = useApp((s) => s.model.stairs);
    const tool = useApp((s) => s.tool);
    return (_jsxs("div", { className: "section", children: [_jsxs("h4", { children: ["Stairs", ' ', _jsx("button", { className: tool === 'stairBox' ? 'on' : '', title: "Draw a box around a stair on any plan; it gets a name like STAIR-01", onClick: () => setTool('stairBox'), children: "+ Box" })] }), !stairs.length && _jsx("div", { className: "small muted", children: "No stairs yet. Draw a box around one on the plan." }), stairs.map((r) => (_jsxs("div", { className: "row stair-row", children: [_jsx("span", { className: "stair-name", children: r.name }), _jsx("button", { className: "primary", title: "Design this stair", onClick: () => useApp.getState().enterStair(r.id), children: "Open" }), _jsx("button", { title: "Rename", "aria-label": `Rename ${r.name}`, onClick: () => renameStair(r.id), children: "\u270E" }), _jsx("button", { className: "danger", title: "Delete this stair and everything drawn in it", "aria-label": `Delete ${r.name}`, onClick: () => deleteStair(r.id), children: "\u2715" })] }, r.id)))] }));
}
/** Left panel while designing a stair: its stories (read-only building levels in its box) and the way back. */
export function StairSide() {
    const st = useApp.getState();
    const r = useApp((s) => s.model.stairs.find((x) => x.id === s.activeStair));
    const m = useApp(viewModel);
    const active = useApp((s) => s.activeStory);
    const labels = useApp((s) => s.show.sectionLabels);
    const withPlanes = useApp((s) => s.refPlanesInPlan);
    const plane = useApp((s) => planeLevel(s) && s.activePlane);
    const model = useApp((s) => s.model);
    const activeRange = useApp((s) => s.activeRange);
    if (!r)
        return null;
    // the Base row only when the range starts there
    const rg = rangeFor(model, r, activeRange), lv = rg && rangeLevels(model, rg);
    const levels = stairLevelSteps({ model, activeStair: r.id, activeRange }, m, withPlanes).reverse();
    return (_jsxs("div", { className: "side", children: [_jsxs("div", { className: "section", children: [_jsxs("h4", { children: [r.name, " ", _jsx("button", { onClick: st.exitStair, children: "Back to model" })] }), _jsxs("div", { className: "small muted", children: ["Box ", fmt(r.x2 - r.x1), " \u00D7 ", fmt(r.y2 - r.y1), " mm. The building's grids, columns and beams in it are shown read-only; edit them in the model."] })] }), _jsx(TypicalRanges, { r: r }), _jsxs("div", { className: "section", children: [_jsxs("h4", { children: [withPlanes ? 'Stories & reference planes' : 'Stories', ' ', _jsxs("label", { className: "small", title: "List reference planes too; flights and landings show on the level they start from", children: [_jsx("input", { type: "checkbox", checked: withPlanes, onChange: st.toggleRefPlanesInPlan }), " Ref planes"] })] }), _jsxs("div", { className: "stories", children: [levels.map((l) => (_jsxs("div", { className: 'story ' + ((l.plane ? l.plane === plane : !plane && l.story === active) ? 'active' : ''), onClick: () => (l.plane ? st.setActivePlane(l.plane, l.story) : st.setActiveStory(l.story)), children: [l.plane ? `⊟ ${l.name}` : l.name, _jsx("span", { className: "elev", children: fmt(l.z) })] }, l.plane ?? l.name))), (!lv || rg.from === BASE) && (_jsxs("div", { className: "story muted small", children: ["Base ", _jsx("span", { className: "elev", children: fmt(m.baseElevation) })] }))] })] }), _jsxs("div", { className: "section", children: [_jsx("h4", { children: "View" }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: labels, onChange: () => st.toggleShow('sectionLabels') }), " Section labels"] })] })] }));
}
/** Typical story ranges of the open stair: "all stories same", or From → To rows; the selected row is the one designed. */
function TypicalRanges({ r }) {
    const model = useApp((s) => s.model);
    const activeRange = useApp((s) => s.activeRange);
    const typ = r.typicals ?? [];
    const levels = levelNames(model);
    const rgs = rangesOf(model, r);
    const cur = rgs.find((x) => x.id === activeRange) ?? rgs[0];
    const issues = validateRanges(model, typ);
    const top = levels[levels.length - 1];
    const add = () => {
        const from = typ.length ? typ[typ.length - 1].to : levels[0];
        setTypicals([...typ, { id: uid(), from: from === top ? levels[0] : from, to: top }]);
    };
    const edit = (id, k, v) => setTypicals(typ.map((x) => (x.id === id ? { ...x, [k]: v } : x)));
    const pick = (id, k, v) => (_jsx("select", { value: v, title: v, style: { flex: '1 1 0', minWidth: 0, maxWidth: '45%', padding: '2px 2px', textOverflow: 'ellipsis' }, "aria-label": k === 'from' ? 'From level' : 'To level', onClick: (e) => e.stopPropagation(), onChange: (e) => edit(id, k, e.target.value), children: levels.map((l) => (_jsx("option", { children: l }, l))) }));
    return (_jsxs("div", { className: "section", children: [_jsx("h4", { children: "Typical stories" }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "radio", checked: !typ.length, onChange: () => setTypicals([]) }), " All stories same"] }), _jsxs("label", { className: "small", children: [_jsx("input", { type: "radio", checked: !!typ.length, onChange: () => !typ.length && add() }), " Typical ranges"] }), typ.length > 0 && (_jsxs("div", { className: "stories", children: [typ.map((x) => {
                        const lv = rangeLevels(model, x);
                        return (_jsxs("div", { className: 'story ' + (x.id === cur?.id ? 'active' : ''), style: { minWidth: 0 }, title: "Design this range (its first storey; loads repeat up to To)", onClick: () => useApp.getState().setActiveRange(x.id), children: [pick(x.id, 'from', x.from), " \u2192 ", pick(x.id, 'to', x.to), _jsx("span", { className: "elev", children: lv ? `×${lv.repeats}` : '—' }), _jsx("button", { className: "danger", "aria-label": `Remove ${x.from} to ${x.to}`, onClick: (e) => (e.stopPropagation(), setTypicals(typ.filter((y) => y.id !== x.id))), children: "\u2715" })] }, x.id));
                    }), _jsx("button", { onClick: add, children: "+ Add typical stories" })] })), issues.map((t) => (_jsx("div", { className: "small", style: { color: 'var(--danger)', overflowWrap: 'anywhere' }, children: t }, t))), cur && _jsxs("div", { className: "small muted", style: { overflowWrap: 'anywhere' }, children: ["Designing ", cur.from, " \u2192 ", cur.to, rangeLevels(model, cur) ? ` on storey ${rangeLevels(model, cur).story}` : '', "."] })] }));
}
