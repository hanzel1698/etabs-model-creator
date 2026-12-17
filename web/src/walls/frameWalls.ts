import { columnOn, type Model, type Pt } from '../model/types';
import { columnLines } from './readWalls';

export const FRAME_DEFAULTS = { spanLimit: 6000, gamma: 21, beamDepth: 450 };
export const WALL_PATTERN = 'WALL LOAD';

const CLUSTER = 50; // same cluster tolerance columnLines uses

/** Segments joining neighbouring columns on each X line and Y line of a story, between column centres. */
export function columnBeamSegs(m: Model, story: string): [Pt, Pt][] {
  const cols = m.columns.filter((c) => columnOn(m, c, story));
  const out: [Pt, Pt][] = [];
  for (const dir of ['x', 'y'] as const) {
    const [al, ac] = dir === 'x' ? (['x', 'y'] as const) : (['y', 'x'] as const);
    for (const l of columnLines(cols.map((c) => ({ c: c[ac], s: c[al] })))) {
      const on = cols.filter((c) => Math.abs(c[ac] - l.c) <= CLUSTER).sort((p, q) => p[al] - q[al]);
      for (let i = 0; i + 1 < on.length; i++) out.push([{ x: on[i].x, y: on[i].y }, { x: on[i + 1].x, y: on[i + 1].y }]);
    }
  }
  return out;
}
