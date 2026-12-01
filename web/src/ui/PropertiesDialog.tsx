import type { ReactNode } from 'react';
import { useApp } from '../model/store';
import { columnSpan, levelTag, storyElevations } from '../model/types';
import { dist, fmt, polyArea } from '../model/geom';
import { describeFrameLoad, describeShellLoad } from '../model/loads';
import { Modal } from './Dialogs';

/** Read-only sheet for one column, beam or slab: name, geometry, section and applied loads (right-click → Properties…). */
export function PropertiesDialog({ id }: { id: string }) {
  const m = useApp((s) => s.model);
  const col = m.columns.find((x) => x.id === id);
  const beam = m.beams.find((x) => x.id === id);
  const slab = m.slabs.find((x) => x.id === id);
  const el = col ?? beam ?? slab;
  if (!el) return <Modal title="Properties">This element no longer exists.</Modal>;

  const kind = col ? 'Column' : beam ? 'Beam' : 'Slab';
  const rows: [string, ReactNode][] = [
    ['Name', el.name ?? '—'],
    ['Type', kind],
    ['Story', col?.base ? `${col.base} – ${col.story}` : el.story],
  ];
  const lvl = levelTag(m, el);
  if (lvl) rows.push(['Level', lvl]);

  if (col) {
    const span = columnSpan(storyElevations(m), col);
    rows.push(['Location', `${fmt(col.x)}, ${fmt(col.y)}`], ['Angle', `${col.angle}°`]);
    if (span) rows.push(['Height', `${fmt(span.top - span.bottom)} mm`]);
  }
  if (beam) {
    rows.push(['Start', `${fmt(beam.x1)}, ${fmt(beam.y1)}`], ['End', `${fmt(beam.x2)}, ${fmt(beam.y2)}`], ['Length', `${fmt(dist({ x: beam.x1, y: beam.y1 }, { x: beam.x2, y: beam.y2 }))} mm`]);
    if (beam.sink) rows.push(['Sink', `${beam.sink} mm`]);
  }
  if (slab) {
    rows.push(['Vertices', slab.pts.length], ['Area', `${(Math.abs(polyArea(slab.pts)) / 1e6).toFixed(2)} m²`]);
    if (slab.sink) rows.push(['Sink', `${slab.sink} mm`]);
    if (slab.duct) rows.push(['Duct', 'Yes (opening)']);
  }

  const sec: [string, ReactNode][] = [['Section', el.section]];
  if (slab) {
    const s = m.slabSections.find((x) => x.name === slab.section);
    if (s) sec.push(['Thickness', `${s.thickness} mm`], ['Material', s.material]);
  } else {
    const s = m.frameSections.find((x) => x.name === el.section);
    if (s) {
      sec.push(['Shape', s.shape]);
      if (s.shape === 'Circle') sec.push(['Diameter', `${s.t3} mm`]);
      else sec.push(['Width (t2)', `${s.t2} mm`], ['Depth (t3)', `${s.t3} mm`]);
      sec.push(['Material', s.material]);
    }
  }
  if (!sec[1]) sec.push(['', <span className="muted">Section not defined</span>]);

  const loads = slab ? (slab.loads ?? []).map((l) => [l.pattern, describeShellLoad(l)]) : (col ?? beam)!.loads?.map((l) => [l.pattern, describeFrameLoad(l) + (l.src ? ' (stair)' : '')]) ?? [];

  const table = (title: string, r: [string, ReactNode][]) => (
    <>
      <h4>{title}</h4>
      <table className="grid" style={{ width: '100%', marginBottom: 10 }}>
        <tbody>
          {r.map(([k, v], i) => (
            <tr key={i}>
              <td className="muted" style={{ width: '40%' }}>{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  return (
    <Modal title={`${kind} ${el.name ?? ''} – Properties`}>
      {table('General', rows)}
      {table('Section', sec)}
      {table('Applied loads', loads.length ? (loads as [string, ReactNode][]) : [['', <span className="muted">None</span>]])}
      <div className="small muted" style={{ userSelect: 'text' }}>ID {el.id}</div>
    </Modal>
  );
}
