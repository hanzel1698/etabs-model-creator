import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * The answer: for every beam the section cuts, does it catch the slabs beside
 * it, and if not how deep would it need to be.
 *
 * Two faces are checked on every beam, so every beam gets two rows: the top,
 * which the slab bears on, and the soffit, which has to reach under it. A beam
 * fails if either row does — a sink deep enough for the slab on one side often
 * strands the slab on the other, and that only shows on the top row.
 *
 * A third row appears only when the beam's ENDS are not caught. That is a
 * separate fault with a separate fix — it is answered by putting something under
 * the end, not by re-levelling the beam — so it gets its own row rather than
 * being folded into the two face rows, whose Level/Slab/Margin columns say
 * nothing about it. The plan carries the same finding as a leader and text box
 * against the offending end.
 */
import { Fragment } from 'react';
import { summarise } from './engine/checks';
const signed = (value) => `${value >= 0 ? '+' : ''}${Math.round(value)}`;
export function ResultsPanel({ checks, run }) {
    const { total, failing } = summarise(checks);
    const uncaught = checks.reduce((n, c) => n + c.endBearing.filter((e) => !e.pass).length, 0);
    return (_jsxs("div", { className: "results", children: [_jsxs("header", { className: "results-header", children: [_jsx("h2", { children: "Catch check" }), total > 0 && (_jsx("span", { className: failing === 0 ? 'verdict verdict--pass' : 'verdict verdict--fail', children: failing === 0 ? `${total} beam${total === 1 ? '' : 's'} OK` : `${failing} of ${total} fail` })), uncaught > 0 && (_jsxs("span", { className: "verdict verdict--fail", children: [uncaught, " end", uncaught === 1 ? '' : 's', " uncaught"] }))] }), run.warnings.map((warning) => (_jsx("p", { className: "warning", children: warning }, warning))), total === 0 ? (_jsx("p", { className: "empty-note", children: "No beams on this section line." })) : (_jsxs("table", { className: "results-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Beam" }), _jsx("th", { children: "Face" }), _jsx("th", { children: "Level" }), _jsx("th", { children: "Slab" }), _jsx("th", { children: "Margin" }), _jsx("th", { children: "Needs" })] }) }), _jsx("tbody", { children: checks.map((check) => {
                            // The two faces can be governed by different sides: the flush slab
                            // usually decides the top, the sunken one the soffit.
                            const top = check.sides.find((s) => s.side === check.governingTopSide);
                            const soffit = check.sides.find((s) => s.side === check.governingSide);
                            const rowClass = check.pass ? '' : 'row--fail';
                            const topFails = check.sides.some((s) => !s.topPass);
                            const tooShallow = Math.round(check.requiredDepth) > Math.round(check.depth);
                            const badEnds = check.endBearing.filter((e) => !e.pass);
                            const rows = badEnds.length > 0 ? 3 : 2;
                            return (_jsxs(Fragment, { children: [_jsxs("tr", { className: `row--face-top ${rowClass}`, children: [_jsxs("td", { rowSpan: rows, children: [_jsx("strong", { children: check.label }), check.sides.length > 0 && (_jsx("span", { className: "sides", children: check.sides.map((s) => s.slabLabel).join(' | ') }))] }), _jsx("td", { children: "Top" }), _jsx("td", { children: check.topLevel }), _jsx("td", { children: top ? top.slabTop : '—' }), _jsx("td", { className: top ? (top.topPass ? 'ok' : 'bad') : '', children: top ? signed(top.topMargin) : '—' }), _jsx("td", { rowSpan: 2, children: check.pass ? ('—') : (_jsxs(_Fragment, { children: [topFails && (_jsxs("span", { className: "needs-line", children: ["top ", check.requiredTopLevel] })), tooShallow && (_jsxs("span", { className: "needs-line", children: [Math.round(check.requiredDepth), " deep"] }))] })) })] }), _jsxs("tr", { className: `${rowClass} ${rows === 3 ? 'row--joined' : ''}`, children: [_jsx("td", { children: "Soffit" }), _jsx("td", { children: check.soffitLevel }), _jsx("td", { children: soffit ? soffit.slabSoffit : '—' }), _jsx("td", { className: soffit ? (soffit.soffitPass ? 'ok' : 'bad') : '', children: soffit ? signed(soffit.margin) : '—' })] }), badEnds.length > 0 && (_jsxs("tr", { className: "row--fail row--ends", children: [_jsx("td", { children: "Ends" }), _jsx("td", { className: "bad", colSpan: 4, children: badEnds
                                                    .map((e) => `${e.which === 'start' ? 'first end' : 'far end'}: ${e.note}` +
                                                    (e.supports.length
                                                        ? ` (on ${e.supports.map((s) => s.label).join(' + ')})`
                                                        : ''))
                                                    .join(' · ') })] }))] }, `${check.beamId}-${check.d0}`));
                        }) })] })), checks.some((c) => c.warnings.length + c.bearingWarnings.length > 0) && (_jsx("div", { className: "check-warnings", children: [...new Set(checks.flatMap((c) => [...c.warnings, ...c.bearingWarnings]))].map((warning) => (_jsx("p", { className: "warning", children: warning }, warning))) })), _jsxs("p", { className: "legend", children: ["Levels are millimetres below the general floor slab structural concrete top. The soffit margin is how far the beam soffit reaches past the slab soffit; the top margin is how far the beam top sits above the slab top. Either one negative means the beam cannot catch that slab \u2014 ", _jsx("em", { children: "top" }), " is the level it must come back up to, ", _jsx("em", { children: "deep" }), " the overall depth it then needs. The ", _jsx("em", { children: "Ends" }), " row is the other half of the check: a column catches any beam, but a beam or an upstand catches only the depth it has itself, so it is flagged when part of the beam landing on it has nothing under it."] })] }));
}
