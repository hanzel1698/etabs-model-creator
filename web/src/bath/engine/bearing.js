/**
 * The end-bearing half of the catch check.
 *
 * `checks.ts` asks whether a beam catches the slabs BESIDE it. This file asks
 * the other question: is the beam itself caught at its two ENDS, over its whole
 * depth, by whatever it lands on.
 *
 * Same down-positive level space as everywhere else. A beam occupies the depth
 * range [topLevel, soffitLevel], and each end has to have material spanning that
 * whole range:
 *
 *   - A COLUMN catches everything. It runs floor to floor, so whatever depth the
 *     beam has and wherever it is cast, the column is there — it is modelled as
 *     an unbounded range rather than being special-cased downstream.
 *
 *   - A BEAM catches only its own [topLevel, soffitLevel]. A 600 deep beam
 *     landing on the side of a 400 deep one has 200 of its depth hanging past
 *     the support's soffit with nothing under it, and a beam landing on one cast
 *     300 lower has its top 300 above where the support's material starts.
 *
 *   - An UPSTAND over a beam raises that beam's top where it sits, exactly as it
 *     does in `checks.ts`, so a nib is what lets a shallow beam catch a deeper
 *     one framing into it. Only the stretch of nib actually under the incoming
 *     beam's end counts, which is why the upstand's t-range is tested against
 *     that end point rather than merely against the beam it belongs to.
 *
 * Several supports at one end are UNIONED rather than judged one at a time: a
 * beam landing where two others cross is caught if between them they cover its
 * depth, and quoting each separately would report a failure against each even
 * though nothing is actually left hanging. What comes out is the list of level
 * ranges nothing reaches — usually one, at the top or at the soffit.
 *
 * Supports are found from the beam's CENTRELINE end point. That is deliberate:
 * the question here is depth, not breadth, and the centreline is the line the
 * span is measured along and the point every anchor already resolves to. A beam
 * clipping the corner of its support in plan is a different (breadth) problem
 * that this check does not claim to answer.
 */
import { beamSoffitLevel, beamTopLevel, beamWidth, gridPoint, isDegenerate, resolveBeams, } from './grid';
import { columnSize, cross, dot, len, normalize, sub } from './planGeom';
/** Millimetres. Ends land on resolved anchors, so this only absorbs float noise. */
const EPS = 1e-6;
export function checkBearing(model, resolved = resolveBeams(model)) {
    // Degenerate beams have no direction and so no two ends to speak of; they are
    // dropped as supports too, since a zero-length band catches nothing.
    const bands = model.beams.flatMap((beam) => {
        const ends = resolved.get(beam.id);
        if (!ends || isDegenerate(ends))
            return [];
        return [{ beam, ends, width: beamWidth(model, beam) }];
    });
    return bands.map((band) => {
        const topLevel = beamTopLevel(band.beam);
        const soffitLevel = beamSoffitLevel(model, band.beam);
        const label = beamLabel(model, band.beam);
        const dir = normalize(sub(band.ends.end, band.ends.start));
        const ends = [
            endBearing(model, bands, band, 'start', band.ends.start, dir, topLevel, soffitLevel),
            endBearing(model, bands, band, 'end', band.ends.end, { x: -dir.x, y: -dir.y }, topLevel, soffitLevel),
        ];
        // A cantilever's tip pointing out of the building is a projection, not a missing support. Beams
        // at the tip that reach no column at either end (edge beams strung between tips) hang off the
        // cantilever, so they carry nothing; a beam that does reach a column is a real support and keeps the flag.
        ends.forEach((e, i) => {
            const other = ends[1 - i];
            if (e.pass || !other.supports.length)
                return;
            const hanging = (s) => {
                const b = bands.find((x) => x.beam.id === s.id);
                return !!b && ![b.ends.start, b.ends.end].some((p) => supportsAt(model, bands, s.id, p).some((x) => x.kind === 'column'));
            };
            if (!e.supports.every(hanging))
                return;
            const skip = new Set([band.beam.id, ...e.supports.map((s) => s.id)]);
            if (rayHitsFraming(model, bands, skip, e.at, { x: -e.inward.x, y: -e.inward.y }))
                return;
            Object.assign(e, { pass: true, gaps: [], note: '', projection: true });
        });
        return {
            beamId: band.beam.id,
            label,
            topLevel,
            soffitLevel,
            ends,
            pass: ends.every((e) => e.pass),
            warnings: ends.filter((e) => !e.pass).map((e) => sentence(label, e)),
        };
    });
}
function endBearing(model, bands, self, which, at, inward, topLevel, soffitLevel) {
    const supports = supportsAt(model, bands, self.beam.id, at);
    const gaps = uncovered(topLevel, soffitLevel, supports.map((s) => [s.top, s.soffit]));
    const pass = gaps.length === 0;
    const note = pass
        ? ''
        : supports.length === 0
            ? 'nothing catches this end'
            : gaps.map((gap) => describeGap(gap, topLevel, soffitLevel)).join(', ');
    return { which, at, inward, supports, gaps, pass, note };
}
/** Everything whose plan footprint covers `at`, other than the beam itself. */
function supportsAt(model, bands, selfId, at) {
    const out = [];
    for (const column of model.columns) {
        const type = model.columnTypes.find((t) => t.id === column.typeId);
        if (!type)
            continue;
        const centre = gridPoint(model.grid, column.gx, column.gy);
        if (!centre)
            continue;
        const { w, d } = columnSize(type, column);
        if (Math.abs(at.x - centre.x) > w / 2 + EPS)
            continue;
        if (Math.abs(at.y - centre.y) > d / 2 + EPS)
            continue;
        out.push({
            kind: 'column',
            id: column.id,
            label: type.label,
            top: -Infinity,
            soffit: Infinity,
        });
    }
    for (const band of bands) {
        if (band.beam.id === selfId)
            continue;
        if (!withinBand(band, at))
            continue;
        const nib = upstandAt(model, band, at);
        out.push({
            kind: 'beam',
            id: band.beam.id,
            label: beamLabel(model, band.beam),
            // The nib is material sitting on this support's top, so it is what the
            // incoming beam actually lands on — exactly the substitution checks.ts
            // makes for the slab beside a beam.
            top: beamTopLevel(band.beam) - (nib?.depth ?? 0),
            soffit: beamSoffitLevel(model, band.beam),
            ...(nib ? { upstandLabel: nib.label } : {}),
        });
    }
    return out;
}
/** Does the ray from `from` along unit `dir` meet any column or other beam in plan? */
function rayHitsFraming(model, bands, skip, from, dir) {
    // Slab test in the rectangle's own frame: centre c, unit axis u, half sizes hu (along u) and hv.
    const hits = (c, u, hu, hv) => {
        const o = sub(from, c);
        let lo = 0, hi = Infinity;
        for (const [p, d, h] of [
            [dot(o, u), dot(dir, u), hu],
            [cross(u, o), cross(u, dir), hv],
        ]) {
            if (Math.abs(d) < EPS) {
                if (Math.abs(p) > h + EPS)
                    return false;
                continue;
            }
            const t1 = (-h - p) / d, t2 = (h - p) / d;
            lo = Math.max(lo, Math.min(t1, t2));
            hi = Math.min(hi, Math.max(t1, t2));
        }
        return lo <= hi;
    };
    for (const column of model.columns) {
        const type = model.columnTypes.find((t) => t.id === column.typeId);
        const centre = type && gridPoint(model.grid, column.gx, column.gy);
        if (!type || !centre)
            continue;
        const { w, d } = columnSize(type, column);
        if (hits(centre, { x: 1, y: 0 }, w / 2, d / 2))
            return true;
    }
    return bands.some((b) => {
        if (skip.has(b.beam.id))
            return false;
        const along = sub(b.ends.end, b.ends.start);
        const mid = { x: (b.ends.start.x + b.ends.end.x) / 2, y: (b.ends.start.y + b.ends.end.y) / 2 };
        return hits(mid, normalize(along), len(along) / 2, b.width / 2);
    });
}
/** Is `at` inside this beam's rectangle in plan — along it and across its breadth? */
function withinBand(band, at) {
    const along = sub(band.ends.end, band.ends.start);
    const length = len(along);
    if (length < EPS)
        return false;
    const dir = normalize(along);
    const offset = sub(at, band.ends.start);
    const t = dot(dir, offset);
    if (t < -EPS || t > length + EPS)
        return false;
    return Math.abs(cross(dir, offset)) <= band.width / 2 + EPS;
}
/** The deepest upstand on this beam covering `at`, if any. */
function upstandAt(model, band, at) {
    const along = sub(band.ends.end, band.ends.start);
    const length = len(along);
    if (length < EPS)
        return null;
    const t = dot(normalize(along), sub(at, band.ends.start)) / length;
    return deepestUpstandAt(model, band.beam.id, t);
}
/**
 * The deepest upstand on `beamId` covering the parameter `t`, if any.
 *
 * `t` is measured against the beam's own resolved centreline, the same
 * parametrisation `Upstand.t0`/`t1` and the `onBeam` anchor use, so a beam hung
 * off a point on this one is tested against the nib at exactly the fraction it
 * was anchored at. Deepest wins where nibs overlap: they are cast together, so
 * what the incoming member lands on is the top of the tallest.
 *
 * Shared with the slab-side check, which asks the same question of a stretch of
 * beam rather than of a single point.
 */
export function deepestUpstandAt(model, beamId, t) {
    let best = null;
    for (const upstand of model.upstands) {
        if (upstand.beamId !== beamId)
            continue;
        const t0 = Math.min(upstand.t0, upstand.t1);
        const t1 = Math.max(upstand.t0, upstand.t1);
        if (t < t0 - EPS || t > t1 + EPS)
            continue;
        const type = model.upstandTypes.find((u) => u.id === upstand.typeId);
        if (!type)
            continue;
        if (!best || type.depth > best.depth)
            best = { label: type.label, depth: type.depth };
    }
    return best;
}
/**
 * The parts of [from, to] no interval covers. Intervals are clamped to the range
 * and merged, so overlapping supports and unbounded columns both fall out of the
 * same sweep.
 */
export function uncovered(from, to, intervals) {
    const clamped = intervals
        .map(([a, b]) => [Math.max(a, from), Math.min(b, to)])
        .filter(([a, b]) => b - a > EPS)
        .sort((p, q) => p[0] - q[0]);
    const gaps = [];
    let cursor = from;
    for (const [a, b] of clamped) {
        if (a > cursor + EPS)
            gaps.push({ from: cursor, to: a });
        cursor = Math.max(cursor, b);
        if (cursor >= to - EPS)
            break;
    }
    if (cursor < to - EPS)
        gaps.push({ from: cursor, to });
    return gaps;
}
function describeGap(gap, topLevel, soffitLevel) {
    const size = Math.round(gap.to - gap.from);
    if (gap.from <= topLevel + EPS)
        return `top ${size} uncaught`;
    if (gap.to >= soffitLevel - EPS)
        return `soffit ${size} uncaught`;
    return `${size} uncaught`;
}
function sentence(label, end) {
    const where = end.which === 'start' ? 'first end' : 'far end';
    if (end.supports.length === 0) {
        return `${label} has nothing under its ${where} — no column or beam catches it there.`;
    }
    const by = end.supports
        .map((s) => (s.upstandLabel ? `${s.label} + ${s.upstandLabel}` : s.label))
        .join(' and ');
    return `${label} is not fully caught at its ${where}: ${end.note}, against ${by}.`;
}
function beamLabel(model, beam) {
    return model.beamTypes.find((t) => t.id === beam.typeId)?.label ?? beam.id;
}
/** Convenience for the panel headers. */
export function summariseBearing(bearing) {
    return { total: bearing.length, failing: bearing.filter((b) => !b.pass).length };
}
