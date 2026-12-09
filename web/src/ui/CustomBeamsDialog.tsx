import { useMemo, useState } from 'react';
import { useApp, toast } from '../model/store';
import { emptyBeamDesign, type RebarField } from '../model/types';
import { defineCustom, deleteCustom, renameCustom } from '../beam/custom';
import { designFor } from '../beam/design';
import { choicesFor, rebarChoices } from '../beam/edits';
import { blankCustomDef, customDefFromResults } from '../beam/engine/notations';
import { Modal } from './Dialogs';

const POS = [['i', 'Left'], ['mid', 'Middle'], ['j', 'Right']] as const;
const ROWS = [['Top', 'TopRebar'], ['Bottom', 'BotRebar'], ['Stirrup', 'Stirrup']] as const;
const beamsWord = (n: number) => `${n} beam${n === 1 ? '' : 's'}`;

/** Beam Design → Custom beams: notations you name and define yourself (FPG Custom Beams manager). */
export function CustomBeamsDialog() {
  const model = useApp((s) => s.model);
  const selection = useApp((s) => s.selection);
  const set = useApp((s) => s.setBeamDesign);
  const bd = model.beamDesign ?? emptyBeamDesign();
  const defs = bd.customDefs ?? {};
  const names = Object.keys(defs);
  const [pick, setPick] = useState<string | null>(names[0] ?? null);
  const cur = pick && defs[pick] ? pick : (names[0] ?? null);
  const [newName, setNewName] = useState('');
  const choices = useMemo(() => rebarChoices(bd.settings), [bd.settings]);
  const uses = (n: string) => Object.values(bd.customAssign ?? {}).filter((x) => x === n).length;
  const freeName = () => {
    let i = 1;
    while (defs[`C${i}`]) i++;
    return `C${i}`;
  };
  const seedBeam = model.beams.find((b) => selection.includes(b.id));

  const add = (seed: boolean) => {
    const name = freeName();
    let def = blankCustomDef();
    if (seed) {
      const r = seedBeam && designFor(model, [seedBeam.id]).get(seedBeam.story)?.results[seedBeam.id];
      if (!r || !bd.demand[seedBeam!.id]) return toast('Select a beam that has design data to copy from.');
      def = customDefFromResults(r);
    }
    set((b) => defineCustom(b, name, def));
    setPick(name);
  };
  const rename = () => {
    const to = newName.trim();
    if (!cur || !to || to === cur) return;
    const n = uses(cur);
    if (n && !confirm(`Rename '${cur}' to '${to}'? ${beamsWord(n)} carry it and will be renamed too.`)) return;
    const r = renameCustom(bd, cur, to);
    if (!r.ok) return toast(r.message);
    set(() => r.design);
    setPick(to);
    setNewName('');
  };
  const remove = () => {
    if (!cur) return;
    const n = uses(cur);
    if (!confirm(`Delete '${cur}'?${n ? ` ${beamsWord(n)} carry it and go back to automatic naming.` : ''}`)) return;
    set((b) => deleteCustom(b, cur));
    setPick(null);
  };
  const edit = (field: RebarField, value: string) => set((b) => defineCustom(b, cur!, { ...defs[cur!], [field]: value }));

  const def = cur ? defs[cur] : null;
  return (
    <Modal title="Custom beams" wide>
      <div className="custom-beams">
        <div className="custom-list">
          {!names.length && <div className="muted">No custom notations yet.</div>}
          {names.map((n) => (
            <button key={n} className={n === cur ? 'on' : ''} onClick={() => setPick(n)}>
              <b>{n}</b>{' '}
              <span className="muted">
                {defs[n].width == null ? 'section set on first assign' : `${defs[n].width}×${defs[n].depth}`} · {beamsWord(uses(n))}
              </span>
            </button>
          ))}
          <button onClick={() => add(false)}>New</button>
          <button disabled={!seedBeam} onClick={() => add(true)} title="A new notation with the section and bars of the first selected beam">
            New from selected beam
          </button>
        </div>
        {def && cur && (
          <div className="custom-edit">
            <div className="custom-name">
              <b>{cur}</b>
              <input placeholder="New name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && rename()} />
              <button disabled={!newName.trim() || newName.trim() === cur} onClick={rename}>Rename</button>
              <span style={{ flex: 1 }} />
              <button className="danger" onClick={remove}>Delete</button>
            </div>
            <div className="muted">
              {def.width == null ? 'Section: taken from the first beam assigned' : `Section ${def.width} × ${def.depth} mm; only beams of this section can carry it`}
            </div>
            <table className="beam-grid">
              <thead>
                <tr><th />{POS.map(([, l]) => <th key={l}>{l}</th>)}</tr>
              </thead>
              <tbody>
                {ROWS.map(([label, f]) => (
                  <tr key={label}>
                    <th>{label}</th>
                    {POS.map(([p]) => {
                      const field = `${f}_${p}` as RebarField;
                      return (
                        <td key={p}>
                          <select aria-label={`${cur} ${label} ${p}`} value={def[field]} onChange={(e) => edit(field, e.target.value)}>
                            {choicesFor(choices, field, def[field]).map((c) => <option key={c}>{c}</option>)}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="muted">Assign it in Beam design: select beams, then pick it under Custom notation.</div>
          </div>
        )}
      </div>
    </Modal>
  );
}
