import { memo, useEffect, useMemo } from 'react';
import { useApp, sectionColor, colorKey, bySinkLevel, type ColorBy } from '../model/store';
import { MIN_SINK, ZONE_COLOR, ZONE_KINDS, labelAt, zoneName, type Zone } from '../bath/zones';
import { columnOn, levelTag, type BathZone, type Beam, type Column, type FrameLoad, type FrameSection, type Grid, type Model, type Slab, type StairRegion, type Wall } from '../model/types';
import { angleDeg, fmt, polyArea } from '../model/geom';
import { gridDimensions } from '../model/ops';
import { describeJointLoad, shortFrameLoad } from '../model/loads';
import { columnOutline } from './snap';
import { WALL_DEFAULTS } from '../walls/readWalls';
import { readableAngle, textTransform } from './viewport';
import { useUnderlay, sheetFor, ensurePageRendered } from '../underlay/store';

const NS = { vectorEffect: 'non-scaling-stroke' } as const;

// ---------------- underlay ----------------

export const UnderlayLayer = memo(function UnderlayLayer({ story, viewRot }: { story: string; viewRot: number }) {
  const u = useUnderlay();
  const invert = useApp((s) => s.invertPdf);
  const sheet = u.kind === 'pdf' ? sheetFor(story) : null;
  useEffect(() => {
    if (sheet) ensurePageRendered(sheet.page);
  }, [sheet?.page, u.pdfBytes]);

  if (u.kind === 'dxf' && u.dxf) {
    // The DXF linework itself is drawn on a canvas (UnderlayCanvas): large architectural DXFs have
    // ~100k segments, which freezes the browser as SVG. Only the light region overlays stay in SVG.
    // the cropped view names the story in a fixed screen banner (PlanView), not in world space
    if (!u.setupMode) return null;
    return (
      <g className="underlay">
        <g>
          {
            u.regions.map((r) => (
              <g key={r.id}>
                <rect x={r.rect.minX} y={r.rect.minY} width={r.rect.maxX - r.rect.minX} height={r.rect.maxY - r.rect.minY} fill="rgba(80,160,255,.06)" stroke="#4aa3ff" strokeDasharray="6 4" style={NS} />
                <text transform={textTransform(r.rect.minX, r.rect.maxY, viewRot)} dy="1.2em" fontSize={Math.max(300, (r.rect.maxX - r.rect.minX) / 40)} fill="#4aa3ff">
                  {r.stories.join(', ')}
                </text>
                <circle cx={r.ref.x} cy={r.ref.y} r={Math.max(150, (r.rect.maxX - r.rect.minX) / 150)} fill="none" stroke="#ff5a5a" style={NS} />
              </g>
            ))}
        </g>
      </g>
    );
  }
  if (sheet) {
    const r = u.rendered[sheet.page];
    if (!r) return null;
    const s = sheet.s;
    return (
      <g opacity={u.opacity} transform={`matrix(${s} 0 0 ${-s} ${-s * sheet.ref.x} ${s * (r.hPt - sheet.ref.y)})`}>
        <image href={r.url} x={0} y={0} width={r.wPt} height={r.hPt} preserveAspectRatio="none" style={{ filter: invert ? 'invert(1) hue-rotate(180deg)' : undefined }} />
      </g>
    );
  }
  return null;
});

// ---------------- grids ----------------

/** Grid c/c dimension chains (sizes scale with the bubble so they zoom with the plan). */
export const GridDimLayer = memo(function GridDimLayer({ grids, viewRot, bubble }: { grids: Grid[]; viewRot: number; bubble: number }) {
  const dims = useMemo(() => gridDimensions(grids, bubble), [grids, bubble]);
  const h = bubble * 0.32,
    t = bubble * 0.15;
  return (
    <g className="grid-dims nosel">
      {dims.map((d, i) => {
        const angle = d.vertical ? 90 : 0;
        const mx = (d.a.x + d.b.x) / 2,
          my = (d.a.y + d.b.y) / 2;
        return (
          <g key={i}>
            <line x1={d.a.x} y1={d.a.y} x2={d.b.x} y2={d.b.y} stroke="var(--dim)" strokeWidth={1} style={NS} />
            {d.ticks.map((p, j) => (
              <line key={j} x1={p.x - t} y1={p.y - t} x2={p.x + t} y2={p.y + t} stroke="var(--dim)" strokeWidth={1.5} style={NS} />
            ))}
            <text transform={textTransform(mx, my, viewRot, readableAngle(angle, viewRot))} dy={-h * 0.35} fontSize={h} textAnchor="middle" fill="var(--dim)">
              {fmt(d.value)}
            </text>
          </g>
        );
      })}
    </g>
  );
});

export const GridLayer = memo(function GridLayer({ grids, sel, viewRot, showLabels, bubble }: { grids: Grid[]; sel: Set<string>; viewRot: number; showLabels: boolean; bubble: number }) {
  const r = bubble / 2;
  return (
    <g className="grids">
      {grids.map((g) => {
        const s = sel.has(g.id);
        const ends: [number, number, number, number][] = [];
        const dx = g.x2 - g.x1,
          dy = g.y2 - g.y1,
          L = Math.hypot(dx, dy) || 1;
        const ux = dx / L,
          uy = dy / L;
        if (g.bubble !== 'start') ends.push([g.x2 + ux * r, g.y2 + uy * r, g.x2, g.y2]);
        if (g.bubble !== 'end') ends.push([g.x1 - ux * r, g.y1 - uy * r, g.x1, g.y1]);
        return (
          <g key={g.id} className={s ? 'sel' : undefined}>
            <line x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke={s ? 'var(--sel)' : 'var(--grid)'} strokeDasharray="14 5 3 5" strokeWidth={1} style={NS} />
            {showLabels &&
              ends.map(([cx, cy], i) => (
                <g key={i}>
                  <circle cx={cx} cy={cy} r={r} fill="var(--bg)" stroke={s ? 'var(--sel)' : 'var(--grid)'} strokeWidth={1.2} style={NS} />
                  <text transform={textTransform(cx, cy, viewRot)} fontSize={r * 0.95} textAnchor="middle" dominantBaseline="central" fill="var(--gridText)" className="nosel">
                    {g.label}
                  </text>
                </g>
              ))}
          </g>
        );
      })}
    </g>
  );
});

// ---------------- stair boxes ----------------

/** Stair regions as dashed boxes named at their top-left corner (`active` drawn alone, while designing it). */
export const StairBoxLayer = memo(function StairBoxLayer({ stairs, viewRot, size }: { stairs: StairRegion[]; viewRot: number; size: number }) {
  return (
    <g className="stair-boxes">
      {stairs.map((s) => (
        <g key={s.id}>
          <rect x={s.x1} y={s.y1} width={s.x2 - s.x1} height={s.y2 - s.y1} fill="rgba(255,160,60,.06)" stroke="#ffa03c" strokeWidth={1.5} strokeDasharray="8 5" style={NS} />
          <text transform={textTransform(s.x1, s.y2, viewRot)} dx={size * 0.2} dy={size * 0.8} fontSize={size * 0.6} fill="#ffa03c" fontWeight={700} className="nosel">
            {s.name}
          </text>
        </g>
      ))}
    </g>
  );
});

/** Bathroom zones shaded in their kind's colour (bathrooms under wash/toilet areas), named at their top-left corner with their minimum sink. */
export const BathZoneLayer = memo(function BathZoneLayer({ zones, viewRot, size }: { zones: Zone[]; viewRot: number; size: number }) {
  const col = ZONE_COLOR;
  const sorted = [...zones].sort((a, b) => ZONE_KINDS.indexOf(a.kind) - ZONE_KINDS.indexOf(b.kind));
  return (
    <g className="bath-zones">
      {sorted.map((z) => (
        <g key={z.id}>
          {z.polys.map((pts, i) => <polygon key={i} points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill={col[z.kind]} fillOpacity={z.kind === 'room' ? 0.15 : 0.3} stroke={col[z.kind]} strokeWidth={z.kind === 'room' ? 2 : 1.5} strokeDasharray={z.kind === 'room' ? undefined : '6 4'} style={NS} />)}
          <text transform={textTransform(labelAt(z).x, labelAt(z).y, viewRot)} dx={size * 0.15} dy={z.kind === 'room' ? -size * 0.2 : size * 0.55} fontSize={size * 0.4} fill={col[z.kind]} fontWeight={700} className="nosel">
            {zoneName(z)}{MIN_SINK[z.kind] ? ` ≥${MIN_SINK[z.kind]}` : ''}
          </text>
        </g>
      ))}
    </g>
  );
});

// ---------------- slabs / beams / columns ----------------

const keyColor = (k: string | null, def: string) => (k === null ? def : sectionColor(k));
/** How strongly slabs are tinted under View by sink level. */
const SINK_FILL = 0.35;
/** A sink colour as a slab tinted with it shows on the plan, so a beam band at that level matches the slab. */
const asSlabTint = (c: string) => `color-mix(in srgb, ${c} ${SINK_FILL * 100}%, var(--bg))`;

/** Key of the colours in use: one swatch per section / pattern set / load value among `items`. */
export function ColorLegend({ items, colorBy, patterns, short = 0, zones = false }: { items: Parameters<typeof colorKey>[0][]; colorBy: ColorBy; patterns: string[]; short?: number; zones?: boolean }) {
  const keys = useMemo(() => [...new Set(items.map((x) => colorKey(x, colorBy, patterns)).filter((k): k is string => k !== null))].sort(colorBy === 'sink' ? bySinkLevel : undefined), [items, colorBy, patterns]);
  if (colorBy === 'none' || (colorBy === 'zone' && !zones)) return null;
  if (colorBy === 'zone')
    return (
      <div className="color-legend nosel" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
        {ZONE_KINDS.map((k) => (
          <div key={k}>
            <span className="swatch" style={{ background: ZONE_COLOR[k] }} />
            {k === 'room' ? 'Bathroom' : k === 'wash' ? `Wash / urinal (≥${MIN_SINK.wash} sink)` : `Toilet (≥${MIN_SINK.wc} sink)`}
          </div>
        ))}
      </div>
    );
  return (
    <div className="color-legend nosel" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      {keys.length ? keys.map((k) => (
        <div key={k}>
          <span className="swatch" style={{ background: sectionColor(k) }} />
          {k}
        </div>
      )) : <div className="muted">{colorBy === 'section' || colorBy === 'sink' ? 'Nothing shown' : colorBy === 'pattern' ? 'No loads assigned' : `No ${patterns.join(', ')} loads`}</div>}
      {colorBy === 'sink' && short > 0 && (
        <div title="Beams with no sink cutting across a wash/urinal (≥150) or toilet (≥300) zone, and slabs inside one sunk less than it needs">
          <span className="swatch" style={{ background: 'none', outline: '2px solid var(--danger)', outlineOffset: -2 }} />
          Below min sink ({short})
        </div>
      )}
    </div>
  );
}

export const SlabLayer = memo(function SlabLayer({ slabs, sel, ghost, colorBy, patterns = [], short }: { slabs: Slab[]; sel: Set<string>; ghost?: boolean; colorBy: ColorBy; patterns?: string[]; short?: Map<string, number> }) {
  return (
    <g className="slabs" opacity={ghost ? 0.25 : 1}>
      {slabs.map((s) => {
        const picked = sel.has(s.id);
        const k = picked ? null : colorKey(s, colorBy, patterns);
        const c = k === null ? null : sectionColor(k);
        const low = colorBy === 'sink' && short?.has(s.id);
        return (
          <polygon
            key={s.id}
            points={s.pts.map((p) => `${p.x},${p.y}`).join(' ')}
            fill={picked ? 'var(--selFill)' : c ?? 'var(--slab)'}
            fillOpacity={c ? (colorBy === 'sink' ? SINK_FILL : 0.18) : undefined}
            stroke={picked ? 'var(--sel)' : low ? 'var(--danger)' : c ?? 'var(--slabEdge)'}
            strokeOpacity={c && !low ? 0.7 : undefined}
            strokeWidth={low ? 3 : 1}
            strokeDasharray={low ? '8 4' : undefined}
            style={NS}
          />
        );
      })}
    </g>
  );
});

/** Plan outline of a beam `w` mm wide about its line. */
function beamBand(b: { x1: number; y1: number; x2: number; y2: number }, w: number): string {
  const L = Math.hypot(b.x2 - b.x1, b.y2 - b.y1) || 1,
    nx = (-(b.y2 - b.y1) / L) * (w / 2),
    ny = ((b.x2 - b.x1) / L) * (w / 2);
  return `${b.x1 + nx},${b.y1 + ny} ${b.x2 + nx},${b.y2 + ny} ${b.x2 - nx},${b.y2 - ny} ${b.x1 - nx},${b.y1 - ny}`;
}

export const BeamLayer = memo(function BeamLayer({ beams, secs, sel, ghost, colorBy, patterns = [], short }: { beams: Beam[]; secs?: Map<string, FrameSection>; sel: Set<string>; ghost?: boolean; colorBy: ColorBy; patterns?: string[]; short?: Map<string, number> }) {
  // View by sink level: beams drawn at their section width (zooming like columns), tinted exactly like slabs at their level
  if (colorBy === 'sink' && !ghost)
    return (
      <g className="beams">
        {beams.map((b) => (
          <polygon
            key={b.id}
            points={beamBand(b, secs?.get(b.section)?.t2 || 230)}
            fill={sel.has(b.id) ? 'var(--sel)' : asSlabTint(keyColor(colorKey(b, colorBy, patterns), 'var(--beam)'))}
            stroke={sel.has(b.id) ? 'var(--sel)' : short?.has(b.id) ? 'var(--danger)' : 'var(--bg)'}
            strokeWidth={short?.has(b.id) ? 2.5 : 1}
            style={NS}
          />
        ))}
      </g>
    );
  return (
    <g className="beams" opacity={ghost ? 0.3 : 1}>
      {beams.map((b) => (
        <line
          key={b.id}
          x1={b.x1}
          y1={b.y1}
          x2={b.x2}
          y2={b.y2}
          stroke={sel.has(b.id) ? 'var(--sel)' : ghost ? 'var(--ghost)' : keyColor(colorKey(b, colorBy, patterns), 'var(--beam)')}
          strokeWidth={sel.has(b.id) ? 3.5 : 2.2}
          strokeLinecap="round"
          style={NS}
        />
      ))}
    </g>
  );
});

/** Walls read from the drawing: hatched bands at their thickness; amber where the cleanup moved them far or left them as drawn. */
export const WallLayer = memo(function WallLayer({ walls }: { walls: Wall[] }) {
  if (!walls.length) return null;
  return (
    <g className="walls">
      <defs>
        <pattern id="wallHatch" patternUnits="userSpaceOnUse" width={60} height={60} patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={60} stroke="var(--wall)" strokeWidth={10} />
        </pattern>
      </defs>
      {walls.map((w) => {
        const review = (w.moved ?? 0) > WALL_DEFAULTS.reviewMm || !!w.unplaced;
        return <polygon key={w.id} className={review ? 'wall review' : 'wall'} points={beamBand(w, w.t)} fill="url(#wallHatch)" stroke={review ? 'var(--warn)' : 'var(--wall)'} strokeWidth={review ? 2 : 1} style={NS} />;
      })}
    </g>
  );
});

/** Columns; ids in `ends` stop at this floor and draw green with a 45° hatch. */
export const ColumnLayer = memo(function ColumnLayer({ cols, secs, sel, ghost, colorBy, patterns = [], ends }: { cols: Column[]; secs: Map<string, FrameSection>; sel: Set<string>; ghost?: boolean; colorBy: ColorBy; patterns?: string[]; ends?: Set<string> }) {
  return (
    <g className="columns" opacity={ghost ? 0.3 : 1}>
      {ends && ends.size > 0 && (
        <defs>
          <pattern id="colEndHatch" patternUnits="userSpaceOnUse" width={80} height={80} patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={80} stroke="var(--colEdge)" strokeWidth={12} />
          </pattern>
        </defs>
      )}
      {cols.map((c) => {
        const sec = secs.get(c.section);
        const s = sel.has(c.id);
        const end = !s && !ghost && !!ends?.has(c.id);
        const fill = s ? 'var(--sel)' : ghost ? 'var(--ghost)' : end ? 'var(--colEnd)' : keyColor(colorKey(c, colorBy, patterns), 'var(--col)');
        const shape = (f: string, op: number, edge: boolean) =>
          sec?.shape === 'Circle' ? (
            <circle cx={c.x} cy={c.y} r={sec.t3 / 2} fill={f} fillOpacity={op} stroke={edge ? 'var(--colEdge)' : 'none'} style={NS} />
          ) : (
            <polygon points={columnOutline(c, sec).map((p) => `${p.x},${p.y}`).join(' ')} fill={f} fillOpacity={op} stroke={edge ? 'var(--colEdge)' : 'none'} strokeWidth={1} style={NS} />
          );
        return (
          <g key={c.id}>
            {shape(fill, 0.85, true)}
            {end && shape('url(#colEndHatch)', 1, false)}
          </g>
        );
      })}
    </g>
  );
});

// ---------------- labels ----------------

export const LabelLayer = memo(function LabelLayer({ m, story, viewRot, ts, cols, beams, slabs, sinks }: { m: Model; story: string; viewRot: number; ts: number; cols: boolean; beams: boolean; slabs: boolean; sinks: boolean }) {
  const h = 160 * ts;
  const secs = useMemo(() => new Map(m.frameSections.map((s) => [s.name, s])), [m.frameSections]);
  // elements on a reference plane name it (or their offset) after the section
  const tag = (x: { story: string; dz?: number }) => (x.dz ? ` @ ${levelTag(m, x)}` : '');
  return (
    <g className="labels nosel" fontSize={h}>
      {beams && m.beams.map((b) => {
        if (b.story !== story) return null;
        const a = readableAngle(angleDeg({ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }), viewRot);
        return (
          <text key={b.id} transform={textTransform((b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, viewRot, a)} dy={-h * (b.dz ? 1.55 : 0.45)} textAnchor="middle" fill="var(--label)">
            {b.section}
            {tag(b)}
          </text>
        );
      })}
      {cols && m.columns.map((c) => {
        if (!columnOn(m, c, story)) return null;
        const sec = secs.get(c.section);
        const off = Math.max(sec?.t3 || 400, sec?.t2 || 400) / 2 + h * 0.3;
        return (
          <text key={c.id} transform={textTransform(c.x + off, c.y - off, viewRot)} dominantBaseline="hanging" fill="var(--labelCol)">
            {c.section}
            {c.story === story && tag(c)}
          </text>
        );
      })}
      {slabs &&
        m.slabs.map((s) => {
          if (s.story !== story) return null;
          const c = centroid(s.pts);
          return (
            // a bathroom sink tag (bath/SectionLayer) shares the centre: the pair straddles it
            <text key={s.id} transform={textTransform(c.x, c.y, viewRot)} dy={sinks && (s.sink || s.duct) ? -h * 0.6 : 0} textAnchor="middle" dominantBaseline="central" fill="var(--labelSlab)">
              {s.section}
              {tag(s)}
            </text>
          );
        })}
    </g>
  );
});

/** Element names (C1, B12, S3) on a story, opposite the section labels: under beams, below-left of columns, under slab centres. */
export const IdLayer = memo(function IdLayer({ m, story, viewRot, ts }: { m: Model; story: string; viewRot: number; ts: number }) {
  const h = 140 * ts;
  return (
    <g className="ids nosel" fontSize={h} fill="var(--label)" fontStyle="italic">
      {m.beams.map((b) => {
        if (b.story !== story || !b.name) return null;
        const a = readableAngle(angleDeg({ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }), viewRot);
        return (
          // an off-level beam (stair landing on a ref plane) often shares its line with a floor beam: next line down, tagged with its level
          <text key={b.id} transform={textTransform((b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, viewRot, a)} dy={h * (b.dz ? 2.3 : 1.1)} textAnchor="middle">
            {b.name}
            {b.dz ? ` @ ${levelTag(m, b)}` : ''}
          </text>
        );
      })}
      {m.columns.map((c) => {
        if (!columnOn(m, c, story) || !c.name) return null;
        return (
          <text key={c.id} transform={textTransform(c.x - 250, c.y + 250, viewRot)} textAnchor="end" fill="var(--labelCol)">
            {c.name}
          </text>
        );
      })}
      {m.slabs.map((s) => {
        if (s.story !== story || !s.name) return null;
        const c = centroid(s.pts);
        return (
          <text key={s.id} transform={textTransform(c.x, c.y, viewRot)} dy={h * 1.3} textAnchor="middle" fill="var(--labelSlab)">
            {s.name}
          </text>
        );
      })}
    </g>
  );
});

// ---------------- loads ----------------

/**
 * Values of the given patterns' loads on a story, in the load colour: under each beam (kN/m; P = point load in kN,
 * with a band over the loaded length when a distributed load covers only part of the beam), beside columns, at slab centroids (kN/m², unit not drawn) and at loaded joints (↓ with components).
 */
export const LoadLayer = memo(function LoadLayer({ m, story, patterns, viewRot, ts }: { m: Model; story: string; patterns: string[]; viewRot: number; ts: number }) {
  const h = 150 * ts;
  const mine = <L extends { pattern: string }>(ls?: L[]) => (ls ?? []).filter((l) => patterns.includes(l.pattern));
  return (
    <g className="loads nosel" fontSize={h} fill="var(--load)">
      {m.beams.map((b) => {
        const ls = mine(b.loads);
        if (b.story !== story || !ls.length) return null;
        const a = readableAngle(angleDeg({ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }), viewRot);
        const L = Math.hypot(b.x2 - b.x1, b.y2 - b.y1) || 1;
        const at = (t: number) => ({ x: b.x1 + (b.x2 - b.x1) * t, y: b.y1 + (b.y2 - b.y1) * t });
        // unit normal, for the ticks that close off a partly loaded length
        const nx = -(b.y2 - b.y1) / L,
          ny = (b.x2 - b.x1) / L;
        // distributed loads over part of the beam: highlighted over that length and labelled at its middle
        const span = (l: FrameLoad) => [Math.max(0, l.rel ? l.d1 : l.d1 / L), Math.min(1, l.rel ? l.d2 : l.d2 / L)];
        const partial = (l: FrameLoad) => {
          const [t1, t2] = span(l);
          return l.kind === 'dist' && t2 > t1 && (t1 > 1e-3 || t2 < 1 - 1e-3);
        };
        const rest = ls.filter((l) => !partial(l));
        const label = (t: number, txt: string, key: string) => {
          const c = at(t);
          return (
            <text key={key} transform={textTransform(c.x, c.y, viewRot, a)} dy={h * 1.05} textAnchor="middle">
              {txt}
            </text>
          );
        };
        return (
          <g key={b.id}>
            {ls.filter(partial).map((l, i) => {
              const [t1, t2] = span(l);
              const p = at(t1),
                q = at(t2),
                k = h * 0.45;
              return (
                <g key={`d${i}`}>
                  <g stroke="var(--loadSpan)">
                    <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} strokeWidth={9} strokeOpacity={0.6} strokeLinecap="butt" style={NS} />
                    {[p, q].map((e, j) => (
                      <line key={j} x1={e.x - nx * k} y1={e.y - ny * k} x2={e.x + nx * k} y2={e.y + ny * k} strokeWidth={1.8} style={NS} />
                    ))}
                  </g>
                  {label((t1 + t2) / 2, shortFrameLoad(l), 't')}
                </g>
              );
            })}
            {rest.length > 0 && label(0.5, rest.map(shortFrameLoad).join(' + '), 'mid')}
            {ls
              .filter((l) => l.kind === 'point')
              .map((l, i) => {
                const { x, y } = at(l.rel ? l.d1 : l.d1 / L);
                return <circle key={i} cx={x} cy={y} r={h * 0.3} />;
              })}
          </g>
        );
      })}
      {m.columns.map((c) => {
        // column line loads are basement wall pressure, drawn in elevation and 3D; not useful in plan
        const ls = mine(c.loads).filter((l) => l.kind !== 'dist');
        if (!ls.length || !columnOn(m, c, story)) return null;
        return (
          <text key={c.id} transform={textTransform(c.x, c.y, viewRot)} dx={-h * 0.6} dy={h * 1.4} textAnchor="end">
            {ls.map(shortFrameLoad).join(' + ')}
          </text>
        );
      })}
      {m.slabs.map((s) => {
        const ls = mine(s.loads);
        if (s.story !== story || !ls.length) return null;
        const c = centroid(s.pts);
        const txt = ls.map((l) => Math.round(l.value * 1000) / 1000).join(' + ');
        return (
          <text key={s.id} transform={textTransform(c.x, c.y, viewRot)} dy={h * 1.3} textAnchor="middle" dominantBaseline="central">
            {txt}
          </text>
        );
      })}
      {m.jointLoads.map((j) =>
        j.story !== story || !patterns.includes(j.pattern) ? null : (
          <text key={j.id} transform={textTransform(j.x, j.y, viewRot)} dx={h * 0.5} dy={-h * 0.5}>
            ↓ {describeJointLoad(j.f)}
          </text>
        ),
      )}
    </g>
  );
});

/** Checking mode: a tint and a ✓ on every ticked-off column, beam and slab (drawn only while the mode is on) */
export const CheckedLayer = memo(function CheckedLayer({ cols, beams, slabs, secs, checked, viewRot, ts }: { cols: Column[]; beams: Beam[]; slabs: Slab[]; secs: Map<string, FrameSection>; checked: Set<string>; viewRot: number; ts: number }) {
  const h = 260 * ts;
  const tick = (id: string, x: number, y: number, dy = 0) => (
    <text key={id + 't'} transform={textTransform(x, y, viewRot)} dy={dy} fontSize={h} textAnchor="middle" dominantBaseline="central" fill="var(--checked)" stroke="var(--bg)" strokeWidth={h * 0.08} paintOrder="stroke" fontWeight={700}>
      ✓
    </text>
  );
  const cs = cols.filter((c) => checked.has(c.id)),
    bs = beams.filter((b) => checked.has(b.id)),
    ss = slabs.filter((s) => checked.has(s.id));
  return (
    <g className="checked nosel" pointerEvents="none">
      {ss.map((s) => <polygon key={s.id} points={s.pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="var(--checked)" fillOpacity={0.18} />)}
      {bs.map((b) => <line key={b.id} x1={b.x1} y1={b.y1} x2={b.x2} y2={b.y2} stroke="var(--checked)" strokeWidth={5} strokeOpacity={0.8} style={NS} />)}
      {cs.map((c) => {
        const sec = secs.get(c.section);
        return sec?.shape === 'Circle' ? (
          <circle key={c.id} cx={c.x} cy={c.y} r={sec.t3 / 2} fill="var(--checked)" />
        ) : (
          <polygon key={c.id} points={columnOutline(c, sec).map((p) => `${p.x},${p.y}`).join(' ')} fill="var(--checked)" />
        );
      })}
      {ss.map((s) => {
        const c = centroid(s.pts);
        return tick(s.id, c.x, c.y, h * 0.9); // below the slab's name label
      })}
      {bs.map((b) => tick(b.id, (b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2))}
      {cs.map((c) => tick(c.id, c.x, c.y))}
    </g>
  );
});

function centroid(pts: { x: number; y: number }[]) {
  const A = polyArea(pts);
  if (Math.abs(A) < 1e-6) return pts[0];
  let cx = 0,
    cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    const f = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * f;
    cy += (a.y + b.y) * f;
  }
  return { x: cx / (6 * A), y: cy / (6 * A) };
}
