// The Beam Schedule: one row per notation per story, as FPG's build_schedule_rows.
import type { BeamDesignSettings, Model } from '../model/types';
import { designStory } from './design';
import { beamSimilarityGroups, compareNotations, notationAnchorageNotes, type NamingOptions } from './engine/notations';

export type ScheduleRow = {
  story: string;
  notation: string;
  /** similarity group number, if the notation has near-identical siblings */
  group?: number;
  width: number;
  depth: number;
  top: [string, string, string];
  bottom: [string, string, string];
  /** stirrup dia@spacing, legs separate */
  stirrups: [string, string, string];
  legs: string;
  /** beams carrying this notation */
  count: number;
  /** 20d anchorage review notes of its beams (empty: none) */
  review: string[];
};

/** The dialog's naming settings, with FPG's defaults (prefix B, 200 mm², 10 mm²/m). */
export const namingOf = (s: BeamDesignSettings): NamingOptions => ({
  prefix: s.notationPrefix ?? 'B', mergeThrBot: s.mergeThrBot ?? 200, mergeThrStirrup: s.mergeThrStirrup ?? 10,
});

/** Stories ticked for the framing plan: the saved list, else all (a renamed or removed story drops out). */
export const framingStories = (m: Model): string[] => {
  const all = m.stories.map((s) => s.name);
  const pick = m.beamDesign?.settings.framingStories;
  return pick ? all.filter((n) => pick.includes(n)) : all;
};

/** Schedule rows of `stories`, in model order; each story is named on its own, as FPG names a floor. */
export function scheduleRows(model: Model, stories: string[], naming: NamingOptions = {}): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  for (const s of model.stories.filter((x) => stories.includes(x.name))) {
    const { naming: n, results } = designStory(model, s.name, naming);
    if (!n) continue;
    const review = notationAnchorageNotes(n.beamNames, results);
    const counts = new Map<string, number>();
    for (const name of n.beamNames.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
    const groups = beamSimilarityGroups(n.uniqueDesigns);
    const custom = new Set(Object.values(model.beamDesign?.customAssign ?? {}));
    const seen = new Set<string>();
    const designs = [...n.uniqueDesigns.values()].sort((a, b) => compareNotations(a.name, b.name, custom));
    for (const { key: k, name } of designs) {
      if (seen.has(name)) continue; // FPG drops a duplicated notation rather than print it twice
      seen.add(name);
      rows.push({
        story: s.name, notation: name, group: groups.get(name), width: Number(k[0]), depth: Number(k[1]),
        top: [k[2], k[3], k[4]].map(String) as ScheduleRow['top'],
        bottom: [k[5], k[6], k[7]].map(String) as ScheduleRow['bottom'],
        stirrups: [k[8], k[9], k[10]].map(String) as ScheduleRow['stirrups'],
        legs: String(k[11]), count: counts.get(name) ?? 0, review: review.get(name) ?? [],
      });
    }
  }
  return rows;
}
