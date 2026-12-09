import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo } from 'react';
import { useApp, viewModel } from '../model/store';
import { ACTIVE_PATTERN, ALL_PATTERNS, LOAD_KINDS, defaultLoadFilter, loadPeaks } from '../model/loadFilter';
import { activePattern } from './LoadDialogs';
const n = (v) => String(Math.round(v * 1000) / 1000);
// a number typed in applies on Enter or leaving the field, so a half-typed "-" doesn't reset the bound
function Bound({ value, onSet }) {
    const apply = (el) => {
        const v = parseFloat(el.value);
        if (isFinite(v))
            onSet(v);
        else
            el.value = n(value);
    };
    return _jsx("input", { type: "number", step: "any", defaultValue: n(value), onBlur: (e) => apply(e.currentTarget), onKeyDown: (e) => e.key === 'Enter' && apply(e.currentTarget) }, n(value));
}
/** Filter for the loads the 3D wireframe draws: pattern, kind and a min–max range on each load's peak value. */
export function LoadFilterSection() {
    const on = useApp((s) => s.loads3d);
    const model = useApp(viewModel); // inside a stair: with its stair loads, as the 3D view draws them
    const active = useApp(activePattern);
    const f = useApp((s) => s.loadFilter);
    const set = useApp((s) => s.setLoadFilter);
    const peaks = useMemo(() => loadPeaks(model, f, active), [model, f.pattern, f.kinds, active]);
    if (!on)
        return null;
    const min = peaks.length ? Math.min(...peaks) : 0, max = peaks.length ? Math.max(...peaks) : 0;
    const lo = Math.min(Math.max(f.lo ?? min, min), max), hi = Math.max(Math.min(f.hi ?? max, max), lo);
    const shown = peaks.filter((p) => p >= lo - 1e-9 && p <= hi + 1e-9).length;
    const span = max - min;
    const pct = (v) => (span > 0 ? ((v - min) / span) * 100 : 0);
    // a bound at the end of the range is open, so it follows the loads as they change
    const setLo = (v) => set({ lo: !isFinite(v) || v <= min ? null : Math.min(v, hi) });
    const setHi = (v) => set({ hi: !isFinite(v) || v >= max ? null : Math.max(v, lo) });
    const toggleKind = (k) => set({ kinds: f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k] });
    return (_jsxs("div", { className: "section load-filter", children: [_jsxs("h4", { children: ["Load filter ", _jsx("button", { onClick: () => set(defaultLoadFilter()), title: "Show every load of the active pattern", children: "Reset" })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Pattern" }), _jsxs("select", { value: f.pattern, onChange: (e) => set({ pattern: e.target.value, lo: null, hi: null }), children: [_jsxs("option", { value: ACTIVE_PATTERN, children: ["Active (", active, ")"] }), model.loadPatterns.map((p) => (_jsx("option", { value: p.name, children: p.name }, p.name))), _jsx("option", { value: ALL_PATTERNS, children: "All patterns" })] })] }), _jsx("div", { className: "chips", style: { marginBottom: 6 }, children: LOAD_KINDS.map(({ kind, name, title }) => (_jsx("button", { className: f.kinds.includes(kind) ? 'on' : '', title: title, onClick: () => toggleKind(kind), children: name }, kind))) }), _jsx("div", { className: "small muted", title: "Each load's largest-magnitude value, with its sign: kN/m for frame distributed loads, kN for point and joint loads, kN/m\u00B2 for slabs", children: "Value (peak of each load)" }), _jsxs("div", { className: "dual-range", "aria-disabled": span <= 0, children: [_jsx("div", { className: "rail" }), _jsx("div", { className: "fill", style: { left: `${pct(lo)}%`, right: `${100 - pct(hi)}%` } }), _jsx("input", { type: "range", "aria-label": "Minimum value", min: min, max: max, step: span / 200 || 1, value: lo, disabled: span <= 0, onChange: (e) => setLo(+e.target.value) }), _jsx("input", { type: "range", "aria-label": "Maximum value", min: min, max: max, step: span / 200 || 1, value: hi, disabled: span <= 0, onChange: (e) => setHi(+e.target.value) })] }), _jsxs("div", { className: "row", children: [_jsx("span", { children: "Min" }), _jsx(Bound, { value: lo, onSet: setLo }), _jsx("span", { children: "Max" }), _jsx(Bound, { value: hi, onSet: setHi })] }), _jsx("div", { className: "small muted", children: peaks.length ? `${shown} of ${peaks.length} loads shown · range ${n(min)} to ${n(max)}` : 'No loads of this pattern and type.' })] }));
}
