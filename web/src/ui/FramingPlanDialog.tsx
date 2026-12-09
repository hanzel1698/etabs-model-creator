import { useMemo, useState } from 'react';
import { useApp, toast } from '../model/store';
import { emptyBeamDesign, type BeamDesignSettings } from '../model/types';
import { framingStories, namingOf, scheduleRows } from '../beam/schedule';
import { Modal } from './Dialogs';
import { framingDrawings } from '../beam/framingPlan';
import { suggestOrient } from '../export/sheets';
import { plansPdf } from '../export/pdf';
import { pickExportFolder, projectName, writeToFolder } from '../model/persist';
import { log } from '../log/sessionLog';
import { scheduleWorkbook } from '../beam/scheduleExport';

// FPG file names: "<model> - <story> - Framing Plan", with characters Windows refuses taken out
const fileOf = (parts: string[], ext: string) => `${parts.filter(Boolean).join(' - ').replace(/[\\/*?:"<>|]/g, '')}${ext}`;

const POS = ['Left', 'Mid', 'Right'];

/** Beam Design → Generate Framing Plan & Beam Schedule: pick stories and naming, see the schedule, export. */
export function FramingPlanDialog() {
  const model = useApp((s) => s.model);
  const set = useApp((s) => s.setBeamDesign);
  const settings = (model.beamDesign ?? emptyBeamDesign()).settings;
  const saved = namingOf(settings);
  // text boxes are edited locally and saved on blur, so typing is one undo step, not one per key
  const [prefix, setPrefix] = useState(saved.prefix!);
  const [bot, setBot] = useState(String(saved.mergeThrBot));
  const [stir, setStir] = useState(String(saved.mergeThrStirrup));
  const num = (s: string, d: number) => (s.trim() && Number.isFinite(Number(s)) ? Number(s) : d); // FPG: a bad box falls back to the default
  const naming = { prefix, mergeThrBot: num(bot, 200), mergeThrStirrup: num(stir, 10) };
  const save = (patch: Partial<BeamDesignSettings>) => set((b) => ({ ...b, settings: { ...b.settings, ...patch } }));
  const saveNaming = () => {
    if (prefix !== saved.prefix || naming.mergeThrBot !== saved.mergeThrBot || naming.mergeThrStirrup !== saved.mergeThrStirrup)
      save({ notationPrefix: prefix, mergeThrBot: naming.mergeThrBot, mergeThrStirrup: naming.mergeThrStirrup });
  };

  const picked = framingStories(model);
  const toggle = (name: string) =>
    save({ framingStories: picked.includes(name) ? picked.filter((n) => n !== name) : [...picked, name] });
  const rows = useMemo(
    () => scheduleRows(model, picked, naming),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, picked.join('\n'), naming.prefix, naming.mergeThrBot, naming.mergeThrStirrup],
  );

  const [busy, setBusy] = useState(false);
  const exportPdf = async () => {
    setBusy(true);
    try {
      // pick before building the PDF: the picker needs the click's user activation
      const dir = await pickExportFolder();
      if (dir === undefined) return;
      const name = projectName();
      const ds = framingDrawings(model, picked, naming, [name, `Generated ${new Date().toLocaleString()}`]);
      if (!ds.length) return toast('No beams on the picked stories.');
      const doc = await plansPdf(ds.map((item) => ({ item, o: suggestOrient(item) })));
      // FPG: "<model> - <story> - Framing Plan.pdf"
      const file = fileOf([name, picked.length === 1 ? picked[0] : '', 'Framing Plan'], '.pdf');
      const saved = dir ? await writeToFolder(dir, file, doc.output('blob')) : (doc.save(file), file);
      log('file', `Exported ${saved}${dir ? ` to ${dir.name}` : ''} (${ds.length} framing plan sheets)`);
      if (saved !== file) toast(`Saved as ${saved} (${file} is open elsewhere)`);
    } catch (e) {
      toast(`PDF export failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  // one workbook per story, as FPG writes one per floor
  const exportExcel = async () => {
    setBusy(true);
    try {
      const dir = await pickExportFolder();
      if (dir === undefined) return;
      const name = projectName();
      const when = new Date().toLocaleString('sv-SE'); // FPG's YYYY-MM-DD HH:MM:SS
      for (const story of picked.filter((st) => rows.some((r) => r.story === st))) {
        const wb = await scheduleWorkbook(model, story, naming, name, when);
        const blob = new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const file = fileOf([name, story, 'Beam Schedule'], '.xlsx');
        let saved = file;
        if (dir) saved = await writeToFolder(dir, file, blob);
        else {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = file;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }
        log('file', `Exported ${saved}${dir ? ` to ${dir.name}` : ''}`);
        if (saved !== file) toast(`Saved as ${saved} (${file} is open elsewhere)`);
      }
    } catch (e) {
      toast(`Excel export failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Generate Framing Plan & Beam Schedule" wide>
      <div className="framing-plan">
        <div className="framing-side">
          <b>Stories</b>
          {model.stories.map((s) => (
            <label key={s.name}>
              <input type="checkbox" checked={picked.includes(s.name)} onChange={() => toggle(s.name)} /> {s.name}
            </label>
          ))}
          <b>Naming</b>
          <label>
            Notation prefix <input value={prefix} onChange={(e) => setPrefix(e.target.value)} onBlur={saveNaming} />
          </label>
          <label>
            Bottom-steel merge threshold <input value={bot} onChange={(e) => setBot(e.target.value)} onBlur={saveNaming} /> mm²
          </label>
          <label>
            Stirrup merge threshold <input value={stir} onChange={(e) => setStir(e.target.value)} onBlur={saveNaming} /> mm²/m
          </label>
          <button disabled={busy || !picked.length} onClick={exportPdf} title="Framing plan of each picked story (A2, two A3 sheets per page); stepped down beams on their own sheet">
            {busy ? 'Exporting…' : 'Export PDF…'}
          </button>
          <button disabled={busy || !rows.length} onClick={exportExcel} title="Beam schedule workbook of each picked story: Beam Schedule, Beam Schedule for checking, Rebar Checking, Legend">
            Export Excel…
          </button>
        </div>
        <div className="framing-table">
          {!rows.length && <div className="muted">No designed beams on the picked stories. Run Beam design with ETABS demand first.</div>}
          {!!rows.length && (
            <table className="beam-grid">
              <thead>
                <tr>
                  <th>Story</th><th>Notation</th><th>Group</th><th>W×D</th>
                  {POS.map((p) => <th key={`t${p}`}>Top {p}</th>)}
                  {POS.map((p) => <th key={`b${p}`}>Bot {p}</th>)}
                  {POS.map((p) => <th key={`s${p}`}>Stirrup {p}</th>)}
                  <th>Legs</th><th>Nos</th><th>Review</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.story}/${r.notation}`}>
                    <td>{r.story}</td><th>{r.notation}</th><td>{r.group ?? ''}</td><td>{r.width}×{r.depth}</td>
                    {[...r.top, ...r.bottom, ...r.stirrups].map((v, i) => <td key={i}>{v}</td>)}
                    <td>{r.legs}</td><td>{r.count}</td><td title={r.review.join('\n')}>{r.review.length ? '⚠' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Modal>
  );
}
