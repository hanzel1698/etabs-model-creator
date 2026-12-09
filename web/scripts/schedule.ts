// Prints the beam schedule of a saved project, to compare with FPG's for the same ETABS model.
// npx --prefix web vite-node web/scripts/schedule.ts -- <project.emc.json> [story ...] [--prefix=B] [--bot=200] [--stir=10]
import { readFileSync } from 'node:fs';
import { emptyModel, type Model } from '../src/model/types';
import { designStory } from '../src/beam/design';
import { scheduleRows } from '../src/beam/schedule';

const args = process.argv.slice(2).filter((a) => a !== '--');
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const [file, ...picked] = args.filter((a) => !a.startsWith('--'));
if (!file) throw new Error('usage: schedule.ts <project.emc.json> [story ...] [--prefix=B] [--bot=200] [--stir=10]');

const j = JSON.parse(readFileSync(file, 'utf8'));
const model: Model = { ...emptyModel(), ...j.model };
if (!Object.keys(model.beamDesign?.demand ?? {}).length) console.warn('No fetched ETABS demand in this project: every beam is detailed for zero.');
const stories = picked.length ? picked : model.stories.filter((s) => model.beams.some((b) => b.story === s.name)).map((s) => s.name);
const naming = { prefix: flag('prefix'), mergeThrBot: flag('bot') ? +flag('bot')! : undefined, mergeThrStirrup: flag('stir') ? +flag('stir')! : undefined };
const label = new Map(model.beams.map((b) => [b.id, b.name ?? b.id]));

for (const story of stories) {
  const n = designStory(model, story, naming).naming!;
  const beamsOf = (notation: string) => [...n.beamNames].filter(([, x]) => x === notation).map(([b]) => label.get(b)).join(' ');
  console.log(`\n== ${story} ==`);
  console.table(
    scheduleRows(model, [story], naming).map((r) => ({
      Beam: r.notation, Group: r.group ?? '-', 'W x D': `${r.width}x${r.depth}`,
      'Top L/M/R': r.top.join(' | '), 'Bot L/M/R': r.bottom.join(' | '), 'Stirrups L/M/R': `${r.stirrups.join(' | ')} ${r.legs}`,
      Nos: r.count, Review: r.review.length ? 'Review' : '', Beams: beamsOf(r.notation),
    })),
  );
}
