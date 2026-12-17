import { useState } from 'react';
import { useApp } from '../model/store';
import type { Wall } from '../model/types';
import { useUnderlay } from '../underlay/store';
import { WALL_DEFAULTS, needsReview, wallsFromDrawing } from '../walls/readWalls';
import { viewport } from '../plan/viewport';
import { Modal } from './Dialogs';
import { closeDialog } from './dialogState';

type Report = Omit<ReturnType<typeof wallsFromDrawing>, 'walls'> & { counts: [string, number][]; review: Wall[]; arcs: number };

/** Fit the plan to a wall on its own story. */
export function goToWall(w: Wall) {
  useApp.getState().setActiveStory(w.story);
  const el = document.getElementById('plan-host');
  const pad = 2000;
  viewport.fit(Math.min(w.x1, w.x2) - pad, Math.min(w.y1, w.y2) - pad, Math.max(w.x1, w.x2) + pad, Math.max(w.y1, w.y2) + pad, el?.clientWidth ?? 800, el?.clientHeight ?? 600);
}

const heightText = (h: Wall['height']) => (h === 'full' ? 'full height' : h === 'toilet' ? 'toilet partition' : `${h} mm high`);

export function ReadWallsDialog() {
  const u = useUnderlay();
  const toiletH = useApp((s) => s.model.wallToiletH ?? WALL_DEFAULTS.toiletH);
  const [tol, setTol] = useState(WALL_DEFAULTS.tol);
  const [angTol, setAngTol] = useState(WALL_DEFAULTS.angTol);
  const [report, setReport] = useState<Report | null>(null);
  const isDxf = u.kind === 'dxf' && !!u.dxf;

  const read = () => {
    const app = useApp.getState();
    const r = wallsFromDrawing(app.model, u.dxf!.walls, u.regions, { tol, angTol });
    app.commit((m) => ({ ...m, walls: r.walls })); // replaces every wall read before
    const counts = app.model.stories.filter((s) => !r.noRegion.includes(s.name)).map((s): [string, number] => [s.name, r.walls.filter((w) => w.story === s.name).length]);
    const review = r.walls.filter(needsReview);
    setReport({ badLayers: r.badLayers, outside: r.outside, noRegion: r.noRegion, counts, review, arcs: u.dxf!.wallArcs });
  };

  return (
    <Modal
      title="Read walls from the drawing"
      wide={!!report}
      footer={
        <>
          <button className="primary" disabled={!isDxf} onClick={read}>
            {report ? 'Read again' : 'Read walls'}
          </button>
          <button onClick={closeDialog}>Close</button>
        </>
      }
    >
      {!isDxf ? (
        <div className="small muted">Walls are read from a DWG/DXF underlay's S-WALL-* layers; load one first.</div>
      ) : (
        <>
          <div className="small muted">
            Draw one line per wall along its centreline on a layer named S-WALL-&lt;thickness&gt;-FULL, -TOILET or -H&lt;height mm&gt;, e.g. S-WALL-200-FULL, S-WALL-100-TOILET, S-WALL-200-H2400. Each story takes the walls inside its own region. Reading replaces the walls read before.
          </div>
          <div className="row">
            <span>Snap tolerance</span>
            <input type="number" value={tol} step={50} onChange={(e) => setTol(Math.max(0, +e.target.value || 0))} />
            <span className="small muted">mm</span>
          </div>
          <div className="row">
            <span>Angle tolerance</span>
            <input type="number" value={angTol} step={1} onChange={(e) => setAngTol(Math.max(0, +e.target.value || 0))} />
            <span className="small muted">°</span>
          </div>
          <div className="row">
            <span>Toilet partition height</span>
            <input type="number" value={toiletH} step={100} onChange={(e) => useApp.getState().commit((m) => ({ ...m, wallToiletH: Math.max(0, +e.target.value || 0) }))} />
            <span className="small muted">mm</span>
          </div>
        </>
      )}
      {report && (
        <div className="small">
          <b>Walls per story</b>
          <div>{report.counts.map(([s, n]) => `${s}: ${n}`).join(' · ') || 'none'}</div>
          {report.noRegion.length > 0 && <div className="muted">No region (no walls read): {report.noRegion.join(', ')}</div>}
          {report.outside > 0 && <div className="muted">{report.outside} wall line{report.outside > 1 ? 's' : ''} outside every story region, not read.</div>}
          {report.arcs > 0 && <div style={{ color: 'var(--danger)' }}>{report.arcs} curved wall segment{report.arcs > 1 ? 's' : ''} not read; draw curved walls as straight pieces.</div>}
          {report.badLayers.length > 0 && <div style={{ color: 'var(--danger)' }}>Layer names not understood, not read: {report.badLayers.join(', ')}</div>}
          <b>To check ({report.review.length})</b>
          {report.review.length === 0 ? (
            <div className="muted">Every wall sits within {WALL_DEFAULTS.reviewMm} mm of where it was drawn.</div>
          ) : (
            <div style={{ maxHeight: 260, overflow: 'auto' }}>
              {report.review.map((w) => (
                <div key={w.id} className="row" style={{ cursor: 'pointer' }} onClick={() => goToWall(w)} title="Show this wall">
                  <span>{w.story}</span>
                  <span>
                    {w.t} mm, {heightText(w.height)}, {(Math.hypot(w.x2 - w.x1, w.y2 - w.y1) / 1000).toFixed(2)} m
                  </span>
                  <span style={{ color: 'var(--warn)' }}>{[w.unplaced ? 'not square, left as drawn' : (w.moved ?? 0) > WALL_DEFAULTS.reviewMm && `moved ${w.moved} mm`, w.overlap && 'overlaps a wall on another layer'].filter(Boolean).join('; ')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
