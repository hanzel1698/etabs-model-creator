import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, toast } from '../model/store';
import { emptyBeamDesign, type BeamDesign, type RebarField } from '../model/types';
import { bridge } from '../etabs/bridgeClient';
import { beamRows, designFor, geomHash, isBeamDesignStale, sizeOf } from '../beam/design';
import { choicesFor, rebarChoices, recheck, setOverride } from '../beam/edits';
import { assignCustomBeam } from '../beam/custom';
import { openDialog } from './dialogState';
import { beamCardRebarChoices, DEFAULT_REBAR_OPTIONS } from '../beam/engine/rebar';

/** which face each bar can go on at all, from its type (no exclusions applied); topMid holds every top bar */
const FACE_USE = beamCardRebarChoices(
  DEFAULT_REBAR_OPTIONS.map((o) => ({ ...o, excluded: false, excluded_top: false, excluded_bottom: false })),
);

const POS = ['i', 'mid', 'j'] as const;
const ROWS = [
  { label: 'Top', field: 'TopRebar', req: 'TopArea', prov: 'TopRebarArea', unit: 'mm²' },
  { label: 'Bottom', field: 'BotRebar', req: 'BotArea', prov: 'BotRebarArea', unit: 'mm²' },
  { label: 'Stirrup', field: 'Stirrup', req: 'ShearArea', prov: 'ShearArea_{p}_prov', unit: 'mm²/m' },
] as const;
const n0 = (x: unknown) => (typeof x === 'number' ? Math.round(x).toString() : '–');
/** provided − required, signed: +72 spare, −20 short */
const diff = (req: unknown, prov: unknown) => {
  if (typeof req !== 'number' || typeof prov !== 'number') return '–';
  const d = Math.round(prov - req);
  return d < 0 ? `−${-d}` : `+${d}`;
};
const ELEV_PX_PER_MM = 0.08;
type Elev = { top: number; depth: number; sunk: boolean };
/** Row elevation, mm from the story level: top at dz − sink, so a sunk (cast lower) beam sits lower by its sink. */
export function rowElevation(beams: { id: string; dz?: number; sink?: number; depth: number }[]) {
  const g = new Map<string, Elev>(
    beams.map((b) => [b.id, { top: (b.dz ?? 0) - (b.sink ?? 0), depth: b.depth, sunk: (b.sink ?? 0) > 0 }]),
  );
  const vals = [...g.values()];
  return { g, hi: Math.max(0, ...vals.map((e) => e.top)), lo: Math.min(...vals.map((e) => e.top - e.depth)) };
}

/** Bottom drawer of beam design mode: one card per selected beam with its rebar, editable. */
export function BeamDesignPanel() {
  const open = useApp((s) => s.beamDesignOpen);
  const model = useApp((s) => s.model);
  const selection = useApp((s) => s.selection);
  const set = useApp((s) => s.setBeamDesign);
  const [height, setHeight] = useState<number | null>(null);
  const [warnings, setWarnings] = useState<Record<string, string[]> | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const bd: BeamDesign = useMemo(() => model.beamDesign ?? emptyBeamDesign(), [model.beamDesign]);
  const beamIds = useMemo(() => {
    const beams = new Set(model.beams.map((b) => b.id));
    return selection.filter((id) => beams.has(id));
  }, [model.beams, selection]);
  const designs = useMemo(() => (open ? designFor(model, beamIds) : new Map()), [open, model, beamIds]);
  const choices = useMemo(() => rebarChoices(bd.settings), [bd.settings]);
  const stale = useMemo(() => isBeamDesignStale(model), [model]);
  // a check result describes the data it ran on: drop it when any input changes
  useEffect(() => setWarnings(null), [bd.overrides, bd.settings, bd.demand]);

  if (!open) return null;

  // one undo step for the whole selection; refused beams keep their naming and say why
  const assignCustom = (name: string | null) => {
    let m = model;
    const refused: string[] = [];
    for (const id of beamIds) {
      const r = assignCustomBeam(m, id, name);
      if (r.ok) m = { ...m, beamDesign: r.design };
      else refused.push(r.message.split('\n\n').slice(0, 2).join(' '));
    }
    if (m !== model) set(() => m.beamDesign!);
    if (refused.length) toast(refused.length === 1 ? refused[0] : `${refused.length} beams refused. ${refused[0]}`);
  };
  const customNames = Object.keys(bd.customDefs ?? {});
  const assigned = new Set(beamIds.map((id) => bd.customAssign?.[id] ?? ''));
  const commonCustom = assigned.size > 1 ? null : ([...assigned][0] ?? '');

  const fetchDemand = async () => {
    setBusy(true);
    try {
      const r = await bridge.beamDesign(model.beams.map((b) => b.id));
      if (!useApp.getState().beamDesignOpen) return toast('Fetch discarded: beam design was closed while it ran.');
      const hash = geomHash(model);
      set((b) => ({ ...b, demand: r.demand, warnings: r.warnings, fetchedAt: new Date().toISOString(), geomHash: hash }));
      setWarnings(null);
      toast(`Design data for ${Object.keys(r.demand).length} of ${model.beams.length} beams${r.designRan ? ' (ETABS ran the design)' : ''}`);
    } catch (e: any) {
      toast(e.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };
  const settings = (patch: Partial<BeamDesign['settings']>) => set((b) => ({ ...b, settings: { ...b.settings, ...patch } }));
  const exclude = (comb: string, face: 'top' | 'bottom', on: boolean) =>
    settings({ excludedCombs: { ...bd.settings.excludedCombs, [comb]: { ...bd.settings.excludedCombs[comb], [face]: on } } });
  const drag = (e: React.PointerEvent) => {
    const parent = ref.current?.parentElement;
    if (!parent) return;
    const bottom = parent.getBoundingClientRect().bottom;
    const move = (ev: PointerEvent) => setHeight(Math.max(140, Math.min(bottom - ev.clientY, parent.clientHeight - 40)));
    const up = () => (window.removeEventListener('pointermove', move), window.removeEventListener('pointerup', up));
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    e.preventDefault();
  };

  const card = (id: string, el: ReturnType<typeof rowElevation>) => {
    const beam = model.beams.find((b) => b.id === id)!;
    const d = designs.get(beam.story);
    const r = d?.results[id];
    if (!d || !r) return null;
    const ov = bd.overrides[id] ?? {};
    const w = warnings?.[id];
    const custom = bd.customAssign?.[id];
    return (
      <div key={id} className="beam-card">
        <div className="beam-card-head">
          <b>{beam.name ?? id}</b> <span>{beam.section}</span> <span className="muted">{beam.story}</span>
          {custom && <span className="beam-custom" title="Custom notation: its bars come from the definition (Beam Design → Custom beams…)">{custom}</span>}
          <div className="muted beam-line">{`${d.chainOf[id].replace(/ \[[^\]]*\]/, '')} · ${beam.name ?? id}`}</div>
        </div>
        {(() => {
          const e = el.g.get(id)!;
          const y = (z: number) => (el.hi - z) * ELEV_PX_PER_MM;
          return (
            <div className="beam-elev" style={{ height: y(el.lo) }} title={e.sunk ? 'Elevation (depth only): cast lower, sunk below the story level' : 'Elevation: depth only, not to length'}>
              <div className="beam-elev-level" style={{ top: y(0) }} />
              <div className={e.sunk ? 'beam-elev-beam sunk' : 'beam-elev-beam'} style={{ top: y(e.top), height: e.depth * ELEV_PX_PER_MM }}>
                {e.depth}{e.top ? ` @ ${e.top > 0 ? '+' : ''}${Math.round(e.top)}` : ''}
              </div>
            </div>
          );
        })()}
        {d.noData.has(id) ? (
          <div className="beam-nodata">No design data — fetch from ETABS</div>
        ) : (
          <table className="beam-grid">
            <thead>
              <tr><th /><th>Left</th><th>Middle</th><th>Right</th></tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.label}>
                  <th>{row.label}<div className="muted beam-area">{row.unit}</div></th>
                  {POS.map((p) => {
                    const field = `${row.field}_${p}` as RebarField;
                    const cur: string = r[field] ?? '';
                    const prov = row.prov.includes('{p}') ? row.prov.replace('{p}', p) : `${row.prov}_${p}`;
                    return (
                      <td key={p} className={ov[field] ? 'overridden' : ''}>
                        <select aria-label={`${beam.name ?? id} ${row.label} ${p}`} value={cur} disabled={!!custom} title={custom ? `Set by custom notation ${custom}` : undefined} onChange={(e) => set((b) => setOverride(b, id, field, e.target.value))}>
                          {choicesFor(choices, field, cur).map((c) => <option key={c}>{c}</option>)}
                        </select>
                        {ov[field] && !custom && (
                          <button className="beam-reset" title="Back to the designed bar" onClick={() => set((b) => setOverride(b, id, field, null))}>↺</button>
                        )}
                        <div className="muted beam-area">{n0(r[`${row.req}_${p}`])} / {n0(r[prov])} / {diff(r[`${row.req}_${p}`], r[prov])}</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {r.AnchorageReviewFlag && (
          <div className="beam-anchor">Anchorage review: {[r.AnchorageReviewNotes].flat().filter(Boolean).join(' ')}</div>
        )}
        {w && (w.length ? <ul className="beam-warn">{w.map((x, i) => <li key={i}>{x}</li>)}</ul> : <div className="beam-ok">✓ Line checks pass</div>)}
      </div>
    );
  };
  const rows = beamRows(beamIds, (id) => model.beams.find((b) => b.id === id)!.story, designs);

  return (
    <div
      ref={ref}
      className="beam-panel"
      style={height ? { height } : undefined}
      // keep tool shortcuts (V, C, B, Delete…) from firing while typing here
      onKeyDown={(e) => !(e.ctrlKey || e.metaKey || ['Escape', 'F8', '`'].includes(e.key)) && e.stopPropagation()}
    >
      <div className="beam-drag" onPointerDown={drag} title="Drag to resize" />
      <div className="log-head">
        <b>Beam design</b>
        <span className="muted">
          {bd.fetchedAt ? `fetched ${new Date(bd.fetchedAt).toLocaleString()}` : 'no design data yet'}
          {bd.warnings?.length ? ` · ${bd.warnings.join(' · ')}` : ''}
        </span>
        <span style={{ flex: 1 }} />
        <button disabled={busy} onClick={fetchDemand} title="Read the required steel of every beam from the ETABS concrete design">
          {busy ? 'Fetching…' : 'Fetch from ETABS'}
        </button>
        <label className="beam-custom-pick" title="Give the selected beams a notation you defined (Custom beams…), or back to automatic naming">
          Custom notation{' '}
          <select
            aria-label="Custom notation of the selected beams"
            disabled={!beamIds.length}
            value={commonCustom ?? '*'}
            onChange={(e) => (e.target.value === '+' ? openDialog({ kind: 'customBeams' }) : assignCustom(e.target.value || null))}
          >
            {commonCustom === null && <option value="*" disabled>mixed</option>}
            <option value="">automatic</option>
            {customNames.map((n) => <option key={n}>{n}</option>)}
            <option value="+">Manage…</option>
          </select>
        </label>
        <button className={showSettings ? 'on' : ''} onClick={() => setShowSettings(!showSettings)}>Settings</button>
        <button disabled={!beamIds.length} onClick={() => setWarnings(recheck(model, beamIds))} title="Check the beam lines of the selected beams against the detailing rules">
          Accept
        </button>
        <button onClick={() => useApp.getState().exitBeamDesign()} title="Back to model">✕</button>
      </div>
      {stale && <div className="beam-stale">Design data out of date: beams, columns or sections changed since the fetch. Fetch again.</div>}
      {showSettings && (
        <div className="beam-settings">
          <label>
            <input type="checkbox" checked={bd.settings.enforce20d} onChange={(e) => settings({ enforce20d: e.target.checked })} /> 20d anchorage rule
          </label>
          <label>
            Min. difference, longitudinal (mm²){' '}
            <input type="number" min={0} value={bd.settings.minDiffLongitudinal} onChange={(e) => settings({ minDiffLongitudinal: +e.target.value || 0 })} />
          </label>
          <label>
            Min. difference, stirrups (mm²/m){' '}
            <input type="number" min={0} value={bd.settings.minDiffStirrups} onChange={(e) => settings({ minDiffStirrups: +e.target.value || 0 })} />
          </label>
          <details>
            <summary>Bars offered</summary>
            <table className="beam-excl">
              <thead>
                <tr><th>Bars</th><th>Top</th><th>Bottom</th></tr>
              </thead>
              <tbody>
                {DEFAULT_REBAR_OPTIONS.map((o) => {
                  const x = bd.settings.excludedCombs[o.comb];
                  // ticked = offered; a face the bar's type never goes on is greyed out
                  const box = (face: 'top' | 'bottom', excluded: boolean) => {
                    const used = (face === 'top' ? FACE_USE.topMid : FACE_USE.bottom).includes(o.comb);
                    return (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Offer ${o.comb} at ${face}`}
                          title={used ? undefined : `This bar type is never used at the ${face}`}
                          disabled={!used}
                          checked={used && !excluded}
                          onChange={(e) => exclude(o.comb, face, !e.target.checked)}
                        />
                      </td>
                    );
                  };
                  return (
                    <tr key={o.comb}>
                      <td>{o.comb}</td>
                      {box('top', x?.top ?? !!o.excluded_top)}
                      {box('bottom', x?.bottom ?? !!o.excluded_bottom)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </details>
        </div>
      )}
      <div className="beam-cards">
        {!beamIds.length && <div className="muted beam-hint">Select beams on the plan</div>}
        {rows.map((row) => {
          const el = rowElevation(row.ids.map((id) => {
            const b = model.beams.find((x) => x.id === id)!;
            return { id, dz: b.dz, sink: b.sink, depth: sizeOf(model, b.section, false).Depth };
          }));
          return (
            <div key={row.ids[0]} className="beam-row">
              {row.ids.map((id, k) => [
                k > 0 && <div key={`gap-${id}`} className={row.col[k - 1] ? 'beam-gap beam-gap-col' : 'beam-gap'} title={row.col[k - 1] ? 'Column' : undefined} />,
                card(id, el),
              ])}
            </div>
          );
        })}
      </div>
    </div>
  );
}
