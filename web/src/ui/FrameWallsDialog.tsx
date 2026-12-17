import { useState } from 'react';
import { toast, useApp } from '../model/store';
import type { Pt } from '../model/types';
import { WALL_DEFAULTS } from '../walls/readWalls';
import { FRAME_DEFAULTS, WALL_PATTERN, frameFromWalls, type FrameReport } from '../walls/frameWalls';
import { goToIssue } from './Checks';
import { Modal } from './Dialogs';
import { closeDialog } from './dialogState';
import { goToWall } from './ReadWallsDialog';

/** Go to a beam or slab by id (selecting it), or to a point on a story. */
function goTo(story: string, ids: string[], at: Pt = { x: 0, y: 0 }) {
  goToIssue({ kind: 'overlap', story, ids, text: '', at });
}

export function FrameWallsDialog() {
  const model = useApp((s) => s.model);
  const active = useApp((s) => s.activeStory);
  const also = useApp((s) => s.alsoStories);
  const saved = model.frameWalls;
  const stories = model.stories.map((s) => s.name).filter((n) => n === active || also.includes(n));
  const [noSlab, setNoSlab] = useState<string[]>(saved?.noSlab ?? (model.foundation && model.stories[0] ? [model.stories[0].name] : []));
  const [spanLimit, setSpanLimit] = useState(saved?.spanLimit ?? FRAME_DEFAULTS.spanLimit);
  const [gamma, setGamma] = useState(saved?.gamma ?? FRAME_DEFAULTS.gamma);
  const [toiletH, setToiletH] = useState(model.wallToiletH ?? WALL_DEFAULTS.toiletH);
  const [report, setReport] = useState<FrameReport | null>(null);
  const noPattern = !model.loadPatterns.some((p) => p.name === WALL_PATTERN);
  const noWalls = !(model.walls ?? []).some((w) => stories.includes(w.story));
  const find = (id: string) => model.beams.find((b) => b.id === id) ?? model.slabs.find((s) => s.id === id);
  const storyOf = (id: string) => find(id)?.story ?? '';
  const nameOf = (id: string) => find(id)?.name ?? id;

  const run = () => {
    const app = useApp.getState();
    const r = frameFromWalls(app.model, { stories, slabStories: stories.filter((s) => !noSlab.includes(s)), spanLimit, gamma, toiletH, beamSection: app.active.beam, slabSection: app.active.slab });
    if ('error' in r) return toast(r.error);
    // one commit, one undo; noSlab keeps the choices made for stories not shown now
    app.commit(() => ({ ...r.model, wallToiletH: toiletH, frameWalls: { spanLimit, gamma, noSlab: [...new Set([...(saved?.noSlab ?? []).filter((s) => !stories.includes(s)), ...noSlab.filter((s) => stories.includes(s))])] } }));
    setReport(r.report);
  };

  const num = (v: number, set: (n: number) => void, step: number, unit: string, label: string) => (
    <div className="row">
      <span>{label}</span>
      <input type="number" value={v} step={step} onChange={(e) => set(Math.max(0, +e.target.value || 0))} />
      <span className="small muted">{unit}</span>
    </div>
  );
  const list = (title: string, rows: { key: string; text: string; go: () => void }[]) =>
    rows.length > 0 && (
      <>
        <b>
          {title} ({rows.length})
        </b>
        <div style={{ maxHeight: 160, overflow: 'auto' }}>
          {rows.map((r) => (
            <div key={r.key} className="row" style={{ cursor: 'pointer' }} onClick={r.go} title="Show it">
              {r.text}
            </div>
          ))}
        </div>
      </>
    );

  return (
    <Modal
      title="Frame from walls"
      wide={!!report}
      footer={
        <>
          <button className="primary" disabled={noPattern || noWalls} onClick={run}>
            {report ? 'Run again' : 'Run'}
          </button>
          <button onClick={closeDialog}>Close</button>
        </>
      }
    >
      <div className="small muted">Adds column-to-column beams, beams under walls, slabs in closed bays (halving long panels), sizes the new beams and puts wall line loads in {WALL_PATTERN} on the ticked stories.</div>
      <b className="small">Stories</b>
      {stories.map((s) => (
        <label key={s} className="row">
          <span>{s}</span>
          <span>
            <input type="checkbox" checked={!noSlab.includes(s)} onChange={(e) => setNoSlab(e.target.checked ? noSlab.filter((x) => x !== s) : [...noSlab, s])} /> Has slabs
          </span>
        </label>
      ))}
      {num(spanLimit, setSpanLimit, 500, 'mm', 'Long-panel limit')}
      {num(gamma, setGamma, 1, 'kN/m³', 'Wall unit weight')}
      {num(toiletH, setToiletH, 100, 'mm', 'Toilet partition height')}
      {noPattern ? (
        <div className="small" style={{ color: 'var(--danger)' }}>
          Define the WALL LOAD pattern in ETABS and read the model again.
        </div>
      ) : (
        noWalls && <div className="small" style={{ color: 'var(--danger)' }}>Read walls first.</div>
      )}
      {report && (
        <div className="small">
          <table className="grid">
            <thead>
              <tr>
                <th>Story</th>
                <th>Column beams</th>
                <th>Wall beams</th>
                <th>Slabs added</th>
                <th>Slabs split</th>
                <th>Panels halved</th>
                <th>Walls loaded</th>
              </tr>
            </thead>
            <tbody>
              {report.perStory.map((r) => (
                <tr key={r.story}>
                  <td>{r.story}</td>
                  <td>{r.columnBeams}</td>
                  <td>{r.wallBeams}</td>
                  <td>{r.slabsAdded}</td>
                  <td>{r.slabsSplit}</td>
                  <td>{r.halved}</td>
                  <td>{r.wallsLoaded}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list('Walls not square, no beam or load', report.unplaced.map((w) => ({ key: w.id, text: `${w.story}: ${w.t} mm wall`, go: () => goToWall(w) })))}
          {list('Wall beams ending free', report.freeEnds.map((f, i) => ({ key: String(i), text: `${f.story}: at ${Math.round(f.at.x)}, ${Math.round(f.at.y)}`, go: () => goTo(f.story, [], f.at) })))}
          {list('Long panels not halved', report.longPanels.map((p) => ({ key: p.slabId, text: `${p.story}: ${nameOf(p.slabId)}`, go: () => goTo(p.story, [p.slabId]) })))}
          {list('Beams no section fits', report.noFit.map((id) => ({ key: id, text: `${storyOf(id)}: ${nameOf(id)}`, go: () => goTo(storyOf(id), [id]) })))}
          {list('Beams that also carry a hand-drawn WALL LOAD', report.handLoaded.map((id) => ({ key: id, text: `${storyOf(id)}: ${nameOf(id)}`, go: () => goTo(storyOf(id), [id]) })))}
          {list('Column beams longer than the limit', report.longColumnBeams.map((id) => ({ key: id, text: `${storyOf(id)}: ${nameOf(id)}`, go: () => goTo(storyOf(id), [id]) })))}
          <div className="muted">Beams from earlier runs are not removed.</div>
          <div className="muted">Re-running refills bays you deleted; untick Has slabs on finished floors.</div>
        </div>
      )}
    </Modal>
  );
}
