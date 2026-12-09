import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * The generated section.
 *
 * Drawn in (d, level) space: d along the section line, level down-positive from
 * the datum. Screen y also runs down, so no flip is needed.
 *
 * Bays are metres and slab thicknesses are millimetres, so the level axis has
 * its own exaggeration factor. It only scales the drawing — every reported
 * number comes from the checks, untouched.
 */
import { useMemo, useRef } from 'react';
import { levelTags, sectionGeometry } from './engine/levels';
import { useSize } from './useSize';
const PAD = { top: 46, right: 40, bottom: 40, left: 86 };
const GRID_BUBBLE_R = 10;
/** Clearance between the grid line/bubble and the section drawing itself. */
const GRID_LINE_GAP = 10;
/**
 * A conventional break symbol: a single zigzag jog across an otherwise
 * straight line, drawn across a member wherever it is shown cut short of its
 * true extent — an overshoot end on a column, or a mid-span cut on a beam or
 * slab — so the drawing reads as "keeps going" rather than "ends here".
 */
function BreakLine({ x1, y1, x2, y2 }) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const amp = Math.max(2, Math.min(6, len * 0.12));
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const points = [
        [x1, y1],
        [x1 + dx * 0.35, y1 + dy * 0.35],
        [mx - nx * amp, my - ny * amp],
        [mx + nx * amp, my + ny * amp],
        [x1 + dx * 0.65, y1 + dy * 0.65],
        [x2, y2],
    ]
        .map(([px, py]) => `${px},${py}`)
        .join(' ');
    return _jsx("polyline", { className: "section-break-line", points: points });
}
/**
 * Marks a beam-slab junction that is not drawn as a break: the concrete is
 * monolithic there, so a plain dotted line stands in for the "keeps going"
 * cue instead of the zigzag break symbol, which would wrongly suggest the
 * member is shown cut short.
 */
function InterfaceLine({ x1, y1, x2, y2 }) {
    return _jsx("line", { className: "section-interface-line", x1: x1, y1: y1, x2: x2, y2: y2 });
}
export function SectionView({ model, run: fullRun, checks, exaggeration, onEditBeamSink }) {
    // grid lines the adapter made from column positions with no EMC grid behind them carry no label
    const run = useMemo(() => ({ ...fullRun, gridCrossings: fullRun.gridCrossings.filter((g) => g.label) }), [fullRun]);
    const hostRef = useRef(null);
    const size = useSize(hostRef);
    const geometry = useMemo(() => sectionGeometry(model, run, checks), [model, run, checks]);
    const tags = useMemo(() => levelTags(geometry), [geometry]);
    const width = size.width;
    const height = size.height;
    const availW = Math.max(width - PAD.left - PAD.right, 1);
    const availH = Math.max(height - PAD.top - PAD.bottom, 1);
    // A little headroom above and below so upstands and soffits are not clipped.
    const levelSpan = Math.max(geometry.maxLevel - geometry.minLevel, 1) * 1.25;
    const baseScale = Math.min(availW / Math.max(geometry.length, 1), availH / levelSpan);
    const sx = baseScale;
    const sy = Math.min(baseScale * exaggeration, availH / levelSpan);
    const originY = PAD.top + availH / 2 - ((geometry.minLevel + geometry.maxLevel) / 2) * sy;
    const toX = (d) => PAD.left + d * sx;
    const toY = (level) => originY + level * sy;
    // Grid lines only need to span the drawing itself, with a small gap for the
    // bubble — not the full canvas height.
    const gridLineTop = toY(geometry.minLevel) - GRID_LINE_GAP;
    const gridLineBottom = toY(geometry.maxLevel) + GRID_LINE_GAP;
    const gridBubbleY = gridLineTop - GRID_BUBBLE_R - 4;
    if (run.items.length === 0) {
        return (_jsx("div", { className: "canvas-host section-host", ref: hostRef, children: _jsx("p", { className: "empty-note", children: run.warnings[0] ?? 'Nothing to cut here: the section line crosses no beams or slabs on this story.' }) }));
    }
    return (_jsxs("div", { className: "canvas-host section-host", ref: hostRef, children: [_jsxs("svg", { className: "section-svg", width: width, height: height, onContextMenu: (e) => e.preventDefault(), children: [_jsxs("g", { className: "datum", children: [_jsx("line", { x1: PAD.left - 60, y1: toY(0), x2: width - PAD.right, y2: toY(0) }), _jsx("text", { x: PAD.left - 66, y: toY(0) - 5, children: "0.000 SLAB TOP" })] }), _jsx("g", { className: "level-tags", children: tags
                            .filter((level) => level !== 0)
                            .map((level) => (_jsxs("g", { children: [_jsx("line", { x1: PAD.left - 46, y1: toY(level), x2: width - PAD.right, y2: toY(level) }), _jsxs("text", { x: PAD.left - 52, y: toY(level) - 4, children: ["\u25BC ", level] })] }, level))) }), _jsx("g", { className: "section-grid-lines", children: run.gridCrossings.map((crossing) => {
                            const x = toX(crossing.d);
                            return (_jsx("line", { x1: x, y1: gridLineTop, x2: x, y2: gridLineBottom }, `${crossing.axis}-${crossing.lineId}`));
                        }) }), _jsx("g", { className: "section-elements", children: geometry.elements.map((element) => {
                            const x = toX(element.d0);
                            const w = Math.max((element.d1 - element.d0) * sx, 1);
                            const y = toY(element.top);
                            const h = Math.max((element.bottom - element.top) * sy, 1);
                            const cls = [
                                `sec-${element.kind}`,
                                element.sunken ? 'sec--sunken' : '',
                                element.longitudinal ? 'sec--longitudinal' : '',
                                element.kind === 'beam' && !element.pass ? 'sec--fail' : '',
                            ]
                                .filter(Boolean)
                                .join(' ');
                            const beamId = element.beamId;
                            return (_jsxs("g", { className: beamId ? `${cls} sec--editable` : cls, onContextMenu: beamId
                                    ? (e) => {
                                        e.preventDefault();
                                        onEditBeamSink(beamId, e);
                                    }
                                    : undefined, children: [_jsx("rect", { x: x, y: y, width: w, height: h }), element.kind === 'column' ? (_jsxs(_Fragment, { children: [_jsx(BreakLine, { x1: x, y1: y, x2: x + w, y2: y }), _jsx(BreakLine, { x1: x, y1: y + h, x2: x + w, y2: y + h })] })) : (_jsxs(_Fragment, { children: [element.d0Cut && _jsx(InterfaceLine, { x1: x, y1: y, x2: x, y2: y + h }), element.d1Cut && _jsx(InterfaceLine, { x1: x + w, y1: y, x2: x + w, y2: y + h })] })), element.kind !== 'column' && w > 26 && (_jsx("text", { x: x + w / 2, y: y + h / 2, children: element.label }))] }, element.key));
                        }) }), _jsx("g", { className: "fail-marks", children: checks
                            .filter((check) => !check.pass)
                            .map((check) => {
                            const x = toX((check.d0 + check.d1) / 2);
                            const topShort = check.requiredTopLevel !== null && check.requiredTopLevel < check.topLevel;
                            return (_jsxs("g", { children: [check.requiredSoffitLevel > check.soffitLevel && (_jsxs(_Fragment, { children: [_jsx("line", { x1: x, y1: toY(check.soffitLevel), x2: x, y2: toY(check.requiredSoffitLevel) }), _jsxs("text", { x: x, y: toY(check.requiredSoffitLevel) + 14, children: ["needs ", Math.round(check.requiredDepth)] })] })), topShort && (_jsxs(_Fragment, { children: [_jsx("line", { x1: x, y1: toY(check.topLevel), x2: x, y2: toY(check.requiredTopLevel) }), _jsxs("text", { x: x, y: toY(check.requiredTopLevel) - 7, children: ["top ", check.requiredTopLevel] })] }))] }, `${check.beamId}-${check.d0}`));
                        }) }), _jsx("g", { className: "section-grid-bubbles", children: run.gridCrossings.map((crossing) => {
                            const x = toX(crossing.d);
                            return (_jsxs("g", { children: [_jsx("circle", { cx: x, cy: gridBubbleY, r: GRID_BUBBLE_R }), _jsx("text", { x: x, y: gridBubbleY, children: crossing.label })] }, `${crossing.axis}-${crossing.lineId}`));
                        }) })] }), _jsx("div", { className: "scale-readout", children: exaggeration === 1 ? 'true scale' : `levels exaggerated ${exaggeration}×` })] }));
}
