// Hand edits on top of the designed rebar, and the Accept re-check (FPG check_beam_line).
import type { BeamDesign, BeamDesignSettings, Model, RebarField } from '../model/types';
import { emptyBeamDesign } from '../model/types';
import { catalogue, designFor } from './design';
import { checkBeamLine } from './engine/checking';
import { beamCardRebarChoices, choicesForField, type RebarChoices } from './engine/rebar';

/** value null: back to the designed bar (the override key goes, and the beam's entry when empty) */
export function setOverride(b: BeamDesign, beamId: string, field: RebarField, value: string | null): BeamDesign {
  const cur = { ...b.overrides[beamId] };
  if (value === null) delete cur[field];
  else cur[field] = value;
  const overrides = { ...b.overrides };
  if (Object.keys(cur).length) overrides[beamId] = cur;
  else delete overrides[beamId];
  return { ...b, overrides };
}

/** The dropdown lists for a beam card; build once per render (not memoised). */
export const rebarChoices = (settings: BeamDesignSettings): RebarChoices =>
  beamCardRebarChoices(catalogue({ ...emptyBeamDesign(), settings }));

/** A cell's list; a current value no longer offered (excluded since) stays in it so the select shows it. */
export function choicesFor(choices: RebarChoices, field: RebarField, current?: string): string[] {
  const list = choicesForField(choices, field);
  return current && !list.includes(current) ? [current, ...list] : list;
}

/** Warnings per beam id for every beam line holding one of `beamIds` (empty list = clean). */
export function recheck(model: Model, beamIds: string[]): Record<string, string[]> {
  const b = model.beamDesign ?? emptyBeamDesign();
  const choices = rebarChoices(b.settings);
  const out: Record<string, string[]> = {};
  for (const d of designFor(model, beamIds).values()) {
    const idOf = new Map(d.frames.map((f) => [f.Label ?? f.Name, f.Name]));
    const lines = new Set(beamIds.map((id) => d.chainOf[id]).filter(Boolean));
    const state = { chains: d.chains, results: d.results, frames: d.frames, excluded: d.excluded };
    for (const line of lines) {
      for (const f of d.chains[line]) out[f.Name] ??= [];
      for (const [label, warnings] of checkBeamLine(state, line)) out[idOf.get(label) ?? label].push(...warnings);
    }
    for (const id of Object.keys(out)) {
      for (const [field, value] of Object.entries(b.overrides[id] ?? {}) as [RebarField, string][])
        if (d.results[id] && !choicesForField(choices, field).includes(value))
          out[id].push(`• [Catalogue] ${field} '${value}' is excluded from the bar catalogue for this face.`);
    }
  }
  return out;
}
