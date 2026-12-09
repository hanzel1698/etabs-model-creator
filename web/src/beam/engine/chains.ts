// Port of FPG framing/etabs_api.py group_collinear_beams / _generate_chain_name /
// beam_chain_sort_key. Python semantics kept: Map keeps insertion order (a repeated
// chain name overwrites in place), sorts are stable, round() is banker's.
import { pyRound } from './rebar';

export type Frame = {
  Name: string;
  Label?: string;
  Type: 'Beam' | 'Column';
  Xi: number;
  Yi: number;
  Zi: number;
  Xj: number;
  Yj: number;
  Zj: number;
  Angle?: number;
  Story_i?: number;
  Story_j?: number;
};

/** Python f"{x:.2f}": exact binary value, ties to even (toFixed breaks ties upward). */
export function pyFmt2(x: number): string {
  const r = pyRound(Math.abs(x), 2).toFixed(2);
  return x < 0 || Object.is(x, -0) ? `-${r}` : r;
}

const SNAP_TOL = 0.15;
type Key = ['X' | 'Y', number] | ['I', number, number];

function chainName(key: Key, chain: Frame[], idx: number): string {
  const desc = `${chain[0].Label ?? chain[0].Name} to ${chain[chain.length - 1].Label ?? chain[chain.length - 1].Name}`;
  const spans = chain.length;
  const suffix = idx > 1 ? ` Line ${idx}` : '';
  if (key[0] === 'X') {
    const y = chain.reduce((s, b) => s + (b.Yi + b.Yj) / 2.0, 0) / spans;
    return `Grid Y=${pyFmt2(y)}m (Horizontal) [${spans} Spans: ${desc}]${suffix}`;
  }
  if (key[0] === 'Y') {
    const x = chain.reduce((s, b) => s + (b.Xi + b.Xj) / 2.0, 0) / spans;
    return `Grid X=${pyFmt2(x)}m (Vertical) [${spans} Spans: ${desc}]${suffix}`;
  }
  return `Skewed Slope=${pyFmt2(key[1])} (Inclined) [${spans} Spans: ${desc}]${suffix}`;
}

function sortKey(name: string): [number, number, number, string] {
  const lineIdx = Number(/Line (\d+)$/.exec(name)?.[1] ?? 1);
  if (name.includes('(Horizontal)')) {
    const m = /Grid Y=(-?\d+\.?\d*)m/.exec(name);
    return [0, m ? -parseFloat(m[1]) : 0, lineIdx, name];
  }
  if (name.includes('(Vertical)')) {
    const m = /Grid X=(-?\d+\.?\d*)m/.exec(name);
    return [1, m ? parseFloat(m[1]) : 0, lineIdx, name];
  }
  return [2, 0, lineIdx, name];
}

const cmpKeys = (a: ReturnType<typeof sortKey>, b: ReturnType<typeof sortKey>): number => {
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
};

export function groupCollinearBeams(frames: Frame[]): Record<string, Frame[]> {
  const beams = frames.filter((f) => f.Type === 'Beam');

  // Mode of rounded Z's; Counter.most_common keeps the first-seen on ties.
  const counts = new Map<number, number>();
  for (const z of [...beams.map((b) => pyRound(b.Zi, 2)), ...beams.map((b) => pyRound(b.Zj, 2))])
    counts.set(z, (counts.get(z) ?? 0) + 1);
  let mainZ = 0.0;
  let best = 0;
  for (const [z, n] of counts)
    if (n > best) {
      best = n;
      mainZ = z;
    }

  const clusters = new Map<string, { key: Key; beams: Frame[] }>();
  for (const b of beams) {
    const dx = b.Xj - b.Xi;
    const dy = b.Yj - b.Yi;
    let key: Key;
    if (Math.abs(dy) <= SNAP_TOL) key = ['X', pyRound((b.Yi + b.Yj) / 2.0 / SNAP_TOL) * SNAP_TOL];
    else if (Math.abs(dx) <= SNAP_TOL) key = ['Y', pyRound((b.Xi + b.Xj) / 2.0 / SNAP_TOL) * SNAP_TOL];
    else {
      const m = dy / dx;
      key = ['I', pyRound(m, 2), pyRound((b.Yi - m * b.Xi) / SNAP_TOL) * SNAP_TOL];
    }
    const id = key.join('|');
    const c = clusters.get(id);
    if (c) c.beams.push(b);
    else clusters.set(id, { key, beams: [b] });
  }

  const chains = new Map<string, Frame[]>();
  for (const { key, beams: cb } of clusters.values()) {
    const sorted = [...cb].sort(
      key[0] === 'Y'
        ? (a, b) => Math.min(a.Yi, a.Yj) - Math.min(b.Yi, b.Yj)
        : (a, b) => Math.min(a.Xi, a.Xj) - Math.min(b.Xi, b.Xj),
    );

    // Sloped / off-datum beams stand alone; the floor's dominant Z is the datum.
    const flat: Frame[] = [];
    for (const b of sorted) {
      if (Math.abs(b.Zi - b.Zj) > 0.3 || Math.abs(b.Zi - mainZ) > 0.3 || Math.abs(b.Zj - mainZ) > 0.3)
        chains.set(`Standalone Beam ${b.Label ?? b.Name} (Elevation Z: ${pyFmt2(b.Zi)}m to ${pyFmt2(b.Zj)}m)`, [b]);
      else flat.push(b);
    }

    let cur: Frame[] = [];
    let idx = 1;
    for (const b of flat) {
      if (cur.length) {
        const l = cur[cur.length - 1];
        const d = (px: number, py: number, qx: number, qy: number) => ((px - qx) ** 2 + (py - qy) ** 2) ** 0.5;
        const minD = Math.min(
          d(l.Xi, l.Yi, b.Xi, b.Yi), d(l.Xi, l.Yi, b.Xj, b.Yj),
          d(l.Xj, l.Yj, b.Xi, b.Yi), d(l.Xj, l.Yj, b.Xj, b.Yj),
        );
        if (minD <= 0.6 && Math.abs(l.Zi - b.Zi) <= 0.3) {
          cur.push(b);
          continue;
        }
        chains.set(chainName(key, cur, idx++), [...cur]);
      }
      cur = [b];
    }
    if (cur.length) chains.set(chainName(key, cur, idx), [...cur]);
  }

  const sorted = [...chains.entries()]
    .map((e) => [sortKey(e[0]), e] as const)
    .sort((a, b) => cmpKeys(a[0], b[0]));
  return Object.fromEntries(sorted.map(([, e]) => e));
}
