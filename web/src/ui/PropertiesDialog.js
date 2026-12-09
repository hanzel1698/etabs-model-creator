import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useApp } from '../model/store';
import { columnSpan, levelTag, storyElevations } from '../model/types';
import { dist, fmt, polyArea } from '../model/geom';
import { describeFrameLoad, describeShellLoad } from '../model/loads';
import { Modal } from './Dialogs';
/** Read-only sheet for one column, beam or slab: name, geometry, section and applied loads (right-click → Properties…). */
export function PropertiesDialog({ id }) {
    const m = useApp((s) => s.model);
    const col = m.columns.find((x) => x.id === id);
    const beam = m.beams.find((x) => x.id === id);
    const slab = m.slabs.find((x) => x.id === id);
    const el = col ?? beam ?? slab;
    if (!el)
        return _jsx(Modal, { title: "Properties", children: "This element no longer exists." });
    const kind = col ? 'Column' : beam ? 'Beam' : 'Slab';
    const rows = [
        ['Name', el.name ?? '—'],
        ['Type', kind],
        ['Story', col?.base ? `${col.base} – ${col.story}` : el.story],
    ];
    const lvl = levelTag(m, el);
    if (lvl)
        rows.push(['Level', lvl]);
    if (col) {
        const span = columnSpan(storyElevations(m), col);
        rows.push(['Location', `${fmt(col.x)}, ${fmt(col.y)}`], ['Angle', `${col.angle}°`]);
        if (span)
            rows.push(['Height', `${fmt(span.top - span.bottom)} mm`]);
    }
    if (beam) {
        rows.push(['Start', `${fmt(beam.x1)}, ${fmt(beam.y1)}`], ['End', `${fmt(beam.x2)}, ${fmt(beam.y2)}`], ['Length', `${fmt(dist({ x: beam.x1, y: beam.y1 }, { x: beam.x2, y: beam.y2 }))} mm`]);
        if (beam.sink)
            rows.push(['Sink', `${beam.sink} mm`]);
    }
    if (slab) {
        rows.push(['Vertices', slab.pts.length], ['Area', `${(Math.abs(polyArea(slab.pts)) / 1e6).toFixed(2)} m²`]);
        if (slab.sink)
            rows.push(['Sink', `${slab.sink} mm`]);
        if (slab.duct)
            rows.push(['Duct', 'Yes (opening)']);
    }
    const sec = [['Section', el.section]];
    if (slab) {
        const s = m.slabSections.find((x) => x.name === slab.section);
        if (s)
            sec.push(['Thickness', `${s.thickness} mm`], ['Material', s.material]);
    }
    else {
        const s = m.frameSections.find((x) => x.name === el.section);
        if (s) {
            sec.push(['Shape', s.shape]);
            if (s.shape === 'Circle')
                sec.push(['Diameter', `${s.t3} mm`]);
            else
                sec.push(['Width (t2)', `${s.t2} mm`], ['Depth (t3)', `${s.t3} mm`]);
            sec.push(['Material', s.material]);
        }
    }
    if (!sec[1])
        sec.push(['', _jsx("span", { className: "muted", children: "Section not defined" })]);
    const loads = slab ? (slab.loads ?? []).map((l) => [l.pattern, describeShellLoad(l)]) : (col ?? beam).loads?.map((l) => [l.pattern, describeFrameLoad(l) + (l.src ? ' (stair)' : '')]) ?? [];
    const table = (title, r) => (_jsxs(_Fragment, { children: [_jsx("h4", { children: title }), _jsx("table", { className: "grid", style: { width: '100%', marginBottom: 10 }, children: _jsx("tbody", { children: r.map(([k, v], i) => (_jsxs("tr", { children: [_jsx("td", { className: "muted", style: { width: '40%' }, children: k }), _jsx("td", { children: v })] }, i))) }) })] }));
    return (_jsxs(Modal, { title: `${kind} ${el.name ?? ''} – Properties`, children: [table('General', rows), table('Section', sec), table('Applied loads', loads.length ? loads : [['', _jsx("span", { className: "muted", children: "None" })]]), _jsxs("div", { className: "small muted", style: { userSelect: 'text' }, children: ["ID ", el.id] })] }));
}
