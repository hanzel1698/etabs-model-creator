import DxfParser from 'dxf-parser';
import type { Pt } from '../model/types';

export interface DxfLayer {
  name: string;
  d: string; // SVG path data in scaled drawing coordinates (mm)
  visible: boolean;
}

export interface DxfText {
  x: number;
  y: number;
  h: number;
  rot: number;
  /** lines split on \n */
  text: string;
  layer: string;
  /** anchor at (x, y) as a fraction of the line width (0 left, 0.5 centre, 1 right) */
  ha: number;
  /** anchor as a fraction of the block height (0 top, 0.5 middle, 1 bottom / baseline) */
  va: number;
}

/** AutoCAD's default MTEXT line spacing, as a multiple of the text height. */
export const DXF_LINE = 5 / 3;
/** Offset of line i's baseline below the anchor (text-local, y down) for `n` lines of height h. */
export const lineDy = (t: { h: number; va: number }, n: number, i: number) => t.h - t.va * (t.h + (n - 1) * t.h * DXF_LINE) + i * t.h * DXF_LINE;

export interface DxfData {
  layers: DxfLayer[];
  texts: DxfText[];
  segs: [Pt, Pt][]; // for snapping/measuring
  /** straight segments on S-WALL-* layers (wall centrelines), in scaled drawing coordinates */
  walls: { layer: string; a: Pt; b: Pt }[];
  /** arc segments on S-WALL-* layers, which are not read as walls */
  wallArcs: number;
  points: Pt[]; // endpoints, centres
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  /** extents ignoring the outer 1% of vertices (stray objects far from the drawing) - used for fitting */
  fitBox: { minX: number; minY: number; maxX: number; maxY: number };
  insUnits: number;
}

// $INSUNITS → mm
const UNIT_MM: Record<number, number> = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 0: 1 };
export const unitScaleFromInsunits = (u: number) => UNIT_MM[u] ?? 1;

type M = [number, number, number, number, number, number]; // a b c d e f  (x' = a x + c y + e)
const I: M = [1, 0, 0, 1, 0, 0];
const mulM = (p: M, q: M): M => [
  p[0] * q[0] + p[2] * q[1],
  p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3],
  p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4],
  p[1] * q[4] + p[3] * q[5] + p[5],
];
const ap = (m: M, x: number, y: number): Pt => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

function arcPts(cx: number, cy: number, r: number, a0: number, a1: number): { x: number; y: number }[] {
  while (a1 <= a0) a1 += Math.PI * 2;
  const n = Math.max(4, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 48));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

/** Points of a polyline with bulges, arcs expanded. */
function bulgePts(vs: any[], closed: boolean): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const n = vs.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = vs[i],
      b = vs[(i + 1) % n];
    out.push({ x: a.x, y: a.y });
    const bulge = a.bulge || 0;
    if (Math.abs(bulge) > 1e-9) {
      const theta = 4 * Math.atan(bulge);
      const c = Math.hypot(b.x - a.x, b.y - a.y);
      const r = c / (2 * Math.sin(theta / 2));
      const mx = (a.x + b.x) / 2,
        my = (a.y + b.y) / 2;
      const h = r * Math.cos(theta / 2);
      const nx = -(b.y - a.y) / c,
        ny = (b.x - a.x) / c;
      const cx = mx + nx * h,
        cy = my + ny * h;
      const a0 = Math.atan2(a.y - cy, a.x - cx);
      const steps = Math.max(2, Math.ceil((Math.abs(theta) / (Math.PI * 2)) * 48));
      for (let k = 1; k < steps; k++) {
        const t = a0 + (theta * k) / steps;
        out.push({ x: cx + Math.abs(r) * Math.cos(t), y: cy + Math.abs(r) * Math.sin(t) });
      }
    }
  }
  if (!closed && n) out.push({ x: vs[n - 1].x, y: vs[n - 1].y });
  else if (closed && n) out.push({ x: vs[0].x, y: vs[0].y });
  return out;
}

export function parseDxf(text: string, scale: number): DxfData {
  const parser = new DxfParser();
  const dxf: any = parser.parseSync(text);
  const insUnits = dxf?.header?.$INSUNITS ?? 0;
  const byLayer = new Map<string, string[]>();
  const texts: DxfText[] = [];
  const segs: [Pt, Pt][] = [];
  const walls: DxfData['walls'] = [];
  let wallArcs = 0;
  const points: Pt[] = [];
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const S: M = [scale, 0, 0, scale, 0, 0];

  const emitPoly = (layer: string, m: M, pts: { x: number; y: number }[], closed = false, snapVerts = true) => {
    if (pts.length < 2) return;
    const w = pts.map((p) => ap(m, p.x, p.y));
    if (closed) w.push(w[0]);
    let d = `M${w[0].x.toFixed(1)} ${w[0].y.toFixed(1)}`;
    for (let i = 1; i < w.length; i++) {
      d += `L${w[i].x.toFixed(1)} ${w[i].y.toFixed(1)}`;
      segs.push([w[i - 1], w[i]]);
      if (snapVerts && /^S-WALL-/i.test(layer)) walls.push({ layer, a: w[i - 1], b: w[i] });
    }
    for (const p of w) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (snapVerts) points.push(...w);
    else points.push(w[0], w[w.length - 1]);
    if (!byLayer.has(layer)) byLayer.set(layer, []);
    byLayer.get(layer)!.push(d);
  };

  const pushText = (e: any, layer: string, m: M, p: Pt, rot: number, text: string, ha: number, va: number) => {
    const w = ap(m, p.x, p.y);
    const sc = Math.hypot(m[0], m[1]);
    texts.push({ x: w.x, y: w.y, h: (e.textHeight || e.height || 2.5) * sc, rot: rot + (Math.atan2(m[1], m[0]) * 180) / Math.PI, text, layer, ha, va });
  };

  const walk = (ents: any[], m: M, depth: number, parentLayer?: string) => {
    if (!ents || depth > 8) return;
    for (const e of ents) {
      const layer = e.layer === '0' && parentLayer ? parentLayer : e.layer || '0';
      try {
        switch (e.type) {
          case 'LINE':
            emitPoly(layer, m, e.vertices);
            break;
          case 'LWPOLYLINE':
          case 'POLYLINE': {
            const closed = !!e.shape || !!e.closed;
            const hasBulge = e.vertices?.some((v: any) => v.bulge);
            if (hasBulge && /^S-WALL-/i.test(layer)) {
              // straight pieces of a wall polyline are walls; its arcs are only counted
              const vs = e.vertices,
                n = vs.length;
              for (let i = 0; i < (closed ? n : n - 1); i++) {
                const a = vs[i],
                  b = vs[(i + 1) % n];
                if (Math.abs(a.bulge || 0) > 1e-9) wallArcs++;
                else walls.push({ layer, a: ap(m, a.x, a.y), b: ap(m, b.x, b.y) });
              }
            }
            if (hasBulge) emitPoly(layer, m, bulgePts(e.vertices, closed), false, false);
            else emitPoly(layer, m, e.vertices, closed);
            break;
          }
          case 'CIRCLE': {
            emitPoly(layer, m, arcPts(e.center.x, e.center.y, e.radius, 0, Math.PI * 2), false, false);
            points.push(ap(m, e.center.x, e.center.y));
            break;
          }
          case 'ARC':
            emitPoly(layer, m, arcPts(e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle), false, false);
            points.push(ap(m, e.center.x, e.center.y));
            break;
          case 'TEXT': {
            // non-default justification is placed at the second alignment point (group 11)
            const just = (e.halign || e.valign) && e.halign !== 3 && e.halign !== 5 && e.endPoint;
            const p = just ? e.endPoint : e.startPoint;
            if (!p || !e.text) break;
            const ha = !just ? 0 : e.halign === 4 ? 0.5 : (e.halign || 0) / 2;
            const va = !just || e.valign < 2 ? 1 : e.halign === 4 || e.valign === 2 ? 0.5 : 0;
            pushText(e, layer, m, p, e.rotation || 0, cleanText(e.text), ha, va);
            break;
          }
          case 'MTEXT': {
            const p = e.position;
            if (!p || !e.text) break;
            const att = (e.attachmentPoint || 1) - 1;
            const col = att % 3;
            const dir = e.directionVector;
            const rot = dir && (dir.x || dir.y) ? (Math.atan2(dir.y, dir.x) * 180) / Math.PI : e.rotation || 0;
            // a centred/right paragraph (\pxqc; / qr) sits in the column box of width group 41, not at the attachment point
            const q = /\\p[^;]*q([lcr])/.exec(e.text)?.[1];
            const box = e.width || 0;
            const ha = box && q ? { l: 0, c: 0.5, r: 1 }[q]! : col / 2;
            const shift = (ha - col / 2) * box,
              r = (rot * Math.PI) / 180;
            pushText(e, layer, m, { x: p.x + shift * Math.cos(r), y: p.y + shift * Math.sin(r) }, rot, cleanText(e.text), ha, Math.floor(att / 3) / 2);
            break;
          }
          case 'INSERT': {
            const blk = dxf.blocks?.[e.name];
            if (!blk) break;
            const r = ((e.rotation || 0) * Math.PI) / 180;
            const sx = e.xScale ?? 1,
              sy = e.yScale ?? 1;
            const bp = blk.position || { x: 0, y: 0 };
            const cols = Math.max(1, e.columnCount || 1),
              rows = Math.max(1, e.rowCount || 1);
            for (let ci = 0; ci < cols; ci++)
              for (let ri = 0; ri < rows; ri++) {
                const ox = ci * (e.columnSpacing || 0),
                  oy = ri * (e.rowSpacing || 0);
                // T(pos) * R * S * T(-base)
                const T: M = [1, 0, 0, 1, e.position.x, e.position.y];
                const R: M = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
                const Sc: M = [sx, 0, 0, sy, 0, 0];
                const B: M = [1, 0, 0, 1, -bp.x + ox / sx, -bp.y + oy / sy];
                walk(blk.entities, mulM(m, mulM(T, mulM(R, mulM(Sc, B)))), depth + 1, layer);
              }
            break;
          }
        }
      } catch {
        /* skip malformed entity */
      }
    }
  };
  walk(dxf.entities, S, 0);

  const layers: DxfLayer[] = [...byLayer.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, ds]) => ({ name, d: ds.join(''), visible: true }));
  if (!isFinite(minX)) (minX = 0), (minY = 0), (maxX = 1000), (maxY = 1000);
  return { layers, texts, segs, walls, wallArcs, points, bbox: { minX, minY, maxX, maxY }, fitBox: robustBox(points) ?? { minX, minY, maxX, maxY }, insUnits };
}

/** MTEXT/TEXT string with formatting codes stripped; \P paragraph breaks become \n. */
export function cleanText(s: string): string {
  return String(s)
    .replace(/\\P/g, '\n')
    .replace(/\\S([^;]*);/g, '$1')
    .replace(/\\[ACcFfHhpQTW][^;\\]*;/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/\\~/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .split('\n')
    .map((l) => l.trim())
    .join('\n');
}

function robustBox(pts: Pt[]) {
  if (pts.length < 20) return null;
  const xs = pts.map((p) => p.x).sort((a, b) => a - b),
    ys = pts.map((p) => p.y).sort((a, b) => a - b);
  const q = (a: number[], f: number) => a[Math.floor(f * (a.length - 1))];
  return { minX: q(xs, 0.01), minY: q(ys, 0.01), maxX: q(xs, 0.99), maxY: q(ys, 0.99) };
}

/** $INSUNITS from the header without a full parse. */
export function readInsUnits(text: string): number {
  const m = text.slice(0, 200000).match(/\$INSUNITS\s*\r?\n\s*70\s*\r?\n\s*(\d+)/);
  return m ? +m[1] : 0;
}

export { I };
