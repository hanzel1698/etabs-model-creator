import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useApp, sectionColor, visibleModel } from '../model/store';
import { asStair, columnOn, columnSpan, levelZ, placeAt, storyElevations } from '../model/types';
import { analyze, flightLevel, flightStory, frame as flightFrame, landingStory, profile } from '../stair/stair';
const SPAN_COLOR = '#ff9e3b';
import { addBeams, addColumns, gridIntersections } from '../model/ops';
import { commitBeams } from '../plan/tools';
import { pointInPoly } from '../model/geom';
import { describeJointLoad, shortFrameLoad } from '../model/loads';
import { makeLoadFilter } from '../model/loadFilter';
import { activePattern } from '../ui/LoadDialogs';
import SectionSlider from './SectionSlider';
const S = 0.001; // mm → m in the scene
const OPEN = 1e9; // clip-plane constant that clips nothing
const LOAD_COLOR = '#ff9f43'; // --load, as in the plan
const SNAP_PX = 14; // how close the cursor must be to a joint to draw from it
const jointAt = (j) => new THREE.Vector3(j.x * S, j.z * S, -j.y * S);
// preset camera directions; Top is nudged off the pole so OrbitControls keeps model +Y up the screen
const VIEWS = [
    ['Top', 0, 1, 1e-4],
    ['Front', 0, 0, 1],
    ['Rear', 0, 0, -1],
    ['Left', -1, 0, 0],
    ['Right', 1, 0, 0],
];
const LABEL_KINDS = [
    { kind: 'column', name: 'Columns' },
    { kind: 'beam', name: 'Beams' },
    { kind: 'slab', name: 'Slabs' },
    { kind: 'load', name: 'Loads' },
];
const LABEL_PX = 14; // label height on screen at the orbit target, as of the last Fit
const labelGeo = new THREE.PlaneGeometry(1, 1);
// a name tag drawn on a canvas, as a plane mesh laid along its member: the text runs along
// `axis`; frames turn only about their own axis to face the camera, slabs (`flat`) lie in their plane,
// and a `null` axis (a joint) faces the camera square on. `shift` moves the tag across its text by that
// many tag heights, so a load tag sits clear of the section tag on the same member.
function label(text, color, at, axis, flat, shift = 0) {
    const px = 40, pad = 12;
    const cv = document.createElement('canvas');
    const c2 = cv.getContext('2d');
    const font = `${px * 0.7}px system-ui, sans-serif`;
    c2.font = font;
    cv.width = Math.ceil(c2.measureText(text).width) + 2 * pad;
    cv.height = px;
    c2.font = font;
    c2.fillStyle = 'rgba(21, 24, 29, 0.78)';
    c2.strokeStyle = color;
    c2.lineWidth = 3;
    c2.beginPath();
    c2.roundRect(1.5, 1.5, cv.width - 3, cv.height - 3, 8);
    c2.fill();
    c2.stroke();
    c2.fillStyle = '#e6ebf2';
    c2.textAlign = 'center';
    c2.textBaseline = 'middle';
    c2.fillText(text, cv.width / 2, cv.height / 2 + 1);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const o = new THREE.Mesh(labelGeo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    o.renderOrder = 10;
    o.position.copy(at);
    o.raycast = () => { }; // labels are never picked
    o.userData = { label: true, aspect: cv.width / cv.height, axis: axis?.normalize() ?? null, flat, at: at.clone(), shift };
    return o;
}
const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _r = new THREE.Vector3(), _up = new THREE.Vector3(), _fw = new THREE.Vector3(), _m = new THREE.Matrix4();
// per frame: face each label toward the camera without leaving its member's orientation, keep the
// text reading left to right (bottom to top when it runs straight up the screen). Labels are `h`
// tall in the scene, so they grow and shrink with zoom like the members do.
function orientLabels(group, camera, h, clip) {
    if (!group)
        return;
    camera.updateMatrixWorld();
    _r.setFromMatrixColumn(camera.matrixWorld, 0);
    _up.setFromMatrixColumn(camera.matrixWorld, 1);
    _fw.setFromMatrixColumn(camera.matrixWorld, 2).negate();
    for (const o of group.children) {
        if (!o.userData.label)
            continue;
        // hide labels of members cut away by the section planes
        const at = o.userData.at;
        o.visible = o.userData.noClip || clip.every((p) => p.distanceToPoint(at) >= -1e-6);
        if (!o.visible)
            continue;
        _n.subVectors(camera.position, at);
        if (!o.userData.axis)
            _u.copy(_r), _n.copy(_fw).negate();
        else if (o.userData.flat)
            _u.copy(o.userData.axis), _n.set(0, Math.sign(_n.y) || 1, 0);
        else {
            _u.copy(o.userData.axis);
            _n.addScaledVector(_u, -_u.dot(_n));
            if (_n.lengthSq() < 1e-12)
                _n.copy(_fw).negate();
            _n.normalize();
        }
        const ur = _u.dot(_r);
        if (ur < -1e-3 || (Math.abs(ur) <= 1e-3 && _u.dot(_up) < 0))
            _u.negate();
        _v.crossVectors(_n, _u);
        o.quaternion.setFromRotationMatrix(_m.makeBasis(_u, _v, _n));
        o.scale.set(h * o.userData.aspect, h, 1);
        o.position.copy(at).addScaledVector(_v, o.userData.shift * h);
    }
}
// grid lines on the ground at the base level, faint and dashed, named past their bubble ends; never cut, never picked
const gridMat = new THREE.LineDashedMaterial({ color: 0x8a96a6, dashSize: 0.6, gapSize: 0.3, transparent: true, opacity: 0.85, depthWrite: false });
function buildGrids(m) {
    const y = m.baseElevation * S;
    return m.grids.flatMap((g) => {
        const a = new THREE.Vector3(g.x1 * S, y, -g.y1 * S), b = new THREE.Vector3(g.x2 * S, y, -g.y2 * S);
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), gridMat);
        ln.computeLineDistances();
        ln.raycast = () => { };
        const out = [ln];
        const d = b.clone().sub(a).normalize();
        for (const [p, s] of [[a, -1], [b, 1]]) {
            if (g.bubble !== 'both' && (s < 0) !== (g.bubble === 'start'))
                continue;
            const t = label(g.label, '#8899aa', p.clone().addScaledVector(d, s), null, false);
            t.userData.noClip = true;
            t.material.depthTest = true; // members in front hide the tag instead of it covering them
            out.push(t);
        }
        return out;
    });
}
// wireframe draws every member as its centreline (slabs as their outline) instead of solids
function buildWire(m, sel, onlyStory, clip, labels, lf) {
    const g = new THREE.Group();
    const el = storyElevations(m);
    const mats = new Map();
    const mat = (key, color) => {
        if (!mats.has(key))
            mats.set(key, new THREE.LineBasicMaterial({ color: new THREE.Color(color), clippingPlanes: clip }));
        return mats.get(key);
    };
    const selMat = mat('__sel', '#39ff9a');
    const fills = new Map();
    const vis = (story) => !onlyStory || story === onlyStory;
    const colVis = (c) => !onlyStory || columnOn(m, c, onlyStory);
    const line = (pts, m, id, loop = false) => {
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const o = loop ? new THREE.LineLoop(geo, m) : new THREE.Line(geo, m);
        if (loop)
            o.renderOrder = -1; // slab outlines first, so beams on the same edges draw over them
        o.userData.id = id;
        g.add(o);
    };
    // the filtered loads, tagged as in the plan; below the section tag when that's shown too
    const loads = labels.has('load');
    const frameLoads = (ls) => (loads ? (ls ?? []).filter(lf.frame) : []);
    const named = (pattern, text) => (lf.named ? `${pattern} ${text}` : text);
    const frameTag = (ls) => ls.map((l) => named(l.pattern, shortFrameLoad(l))).join(' + ');
    const loadTag = (text, kind, at, axis, flat = false) => g.add(label(text, LOAD_COLOR, at, axis, flat, labels.has(kind) ? -1.15 : 0));
    for (const c of m.columns) {
        const e = columnSpan(el, c);
        if (!e || !colVis(c))
            continue;
        const x = c.x * S, z = -c.y * S;
        line([new THREE.Vector3(x, e.bottom * S, z), new THREE.Vector3(x, e.top * S, z)], sel.has(c.id) ? selMat : mat('c' + c.section, sectionColor(c.section)), c.id);
        const mid = new THREE.Vector3(x, (e.bottom + e.top) * 0.5 * S, z);
        if (labels.has('column'))
            g.add(label(c.section, sectionColor(c.section), mid, new THREE.Vector3(0, 1, 0), false));
        // column line loads (basement wall earth pressure) are labelled at their diagram ends (buildLoadPlots)
        const cl = frameLoads(c.loads).filter((l) => l.kind !== 'dist');
        if (cl.length)
            loadTag(frameTag(cl), 'column', mid, new THREE.Vector3(0, 1, 0));
    }
    for (const b of m.beams) {
        const z = levelZ(el, b);
        if (z === null || !vis(b.story))
            continue;
        const y = z * S;
        line([new THREE.Vector3(b.x1 * S, y, -b.y1 * S), new THREE.Vector3(b.x2 * S, y, -b.y2 * S)], sel.has(b.id) ? selMat : mat('b' + b.section, sectionColor(b.section)), b.id);
        const mid = new THREE.Vector3(((b.x1 + b.x2) / 2) * S, y, (-(b.y1 + b.y2) / 2) * S), ax = new THREE.Vector3(b.x2 - b.x1, 0, -(b.y2 - b.y1));
        if (labels.has('beam'))
            g.add(label(b.section, sectionColor(b.section), mid, ax.clone(), false));
        // beam loads are tagged one by one over their own diagrams (buildLoadPlots)
    }
    for (const sl of m.slabs) {
        const z = levelZ(el, sl);
        if (z === null || !vis(sl.story) || !sl.pts.length)
            continue;
        const y = z * S;
        const color = sel.has(sl.id) ? '#39ff9a' : sectionColor(sl.section);
        line(sl.pts.map((p) => new THREE.Vector3(p.x * S, y, -p.y * S)), sel.has(sl.id) ? selMat : mat('s' + sl.section, color), sl.id, true);
        // translucent plane at the story level; no depth write so lines behind it stay visible
        const key = (sel.has(sl.id) ? '__sel' : sl.section) + ' fill';
        if (!fills.has(key))
            fills.set(key, new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: clip }));
        const geo = new THREE.ShapeGeometry(new THREE.Shape(sl.pts.map((p) => new THREE.Vector2(p.x * S, p.y * S))));
        geo.rotateX(-Math.PI / 2);
        const plane = new THREE.Mesh(geo, fills.get(key));
        plane.position.y = y;
        plane.userData.id = sl.id;
        g.add(plane);
        const sll = loads ? (sl.loads ?? []).filter(lf.slab) : [];
        if (labels.has('slab') || sll.length) {
            const cx = sl.pts.reduce((a, p) => a + p.x, 0) / sl.pts.length, cy = sl.pts.reduce((a, p) => a + p.y, 0) / sl.pts.length;
            // text runs along the slab's longest edge
            let ax = new THREE.Vector3(1, 0, 0), best = 0;
            sl.pts.forEach((p, i) => {
                const q = sl.pts[(i + 1) % sl.pts.length], len = Math.hypot(q.x - p.x, q.y - p.y);
                if (len > best)
                    (best = len), (ax = new THREE.Vector3(q.x - p.x, 0, -(q.y - p.y)));
            });
            const at = new THREE.Vector3(cx * S, y, -cy * S);
            if (labels.has('slab'))
                g.add(label(sl.section, sectionColor(sl.section), at, ax.clone(), true));
            if (sll.length)
                loadTag(`${sll.map((l) => named(l.pattern, String(Math.round(l.value * 1000) / 1000))).join(' + ')} kN/m²`, 'slab', at, ax, true);
        }
    }
    for (const j of loads ? m.jointLoads : []) {
        const z = levelZ(el, j);
        if (z === null || !lf.joint(j) || !vis(j.story))
            continue;
        g.add(label(named(j.pattern, `↓ ${describeJointLoad(j.f)}`), LOAD_COLOR, new THREE.Vector3(j.x * S, z * S, -j.y * S), null, false));
    }
    if (loads)
        g.add(...buildLoadPlots(m, lf, vis, colVis, clip, (l, at, ax) => g.add(label(named(l.pattern, shortFrameLoad(l)), LOAD_COLOR, at, ax, false)), (l, v, at) => g.add(label(named(l.pattern, String(Math.round(v * 100) / 100)), LOAD_COLOR, at, null, false))));
    const ghost = (key, color) => {
        if (!fills.has(key))
            fills.set(key, new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: clip }));
        return fills.get(key);
    };
    stairMeshes(m, sel, vis, ghost, ghost('__selStair', '#39ff9a')).forEach((x) => g.add(x));
    // design spans: centreline over the slab pieces they cover, ticked at each end, so where a span stops reads against the beams
    const st = asStair(m);
    for (const sp of st.spans) {
        const A = vis(sp.story) ? analyze(st, sp) : null;
        if (!A?.segs.length)
            continue;
        const L = A.L * 1000, u = [(sp.x2 - sp.x1) / L, (sp.y2 - sp.y1) / L], at = (d) => [sp.x1 + u[0] * d, sp.y1 + u[1] * d], pts = [];
        for (const s of A.segs)
            for (const d of [s.a * 1000, s.b * 1000]) {
                const [x, y] = at(d);
                pts.push(new THREE.Vector3(x * S, ('n' in s.it ? flightLevel(s.it, x, y) : s.it.z) * S, -y * S));
            }
        // each end at its supporting beam's level (else the slab's)
        const P = (d, z, off = 0) => {
            const [x, y] = at(d);
            return new THREE.Vector3((x + u[1] * off) * S, z * S, -(y - u[0] * off) * S);
        };
        const z0 = A.sup[0].bz ?? pts[0].y / S, z1 = A.sup[1].bz ?? pts[pts.length - 1].y / S;
        pts.unshift(P(0, z0));
        pts.push(P(L, z1));
        if (!mats.has('__span'))
            mats.set('__span', new THREE.LineBasicMaterial({ color: new THREE.Color(SPAN_COLOR), clippingPlanes: clip, depthTest: false, transparent: true }));
        const mt = sel.has(sp.id) ? selMat : mats.get('__span'), h = sp.width / 2, n0 = g.children.length;
        line(pts, mt, sp.id);
        line([P(0, z0, -h), P(0, z0, h)], mt, sp.id);
        line([P(L, z1, -h), P(L, z1, h)], mt, sp.id);
        g.children.slice(n0).forEach((o) => (o.renderOrder = 10)); // over the translucent flights and landings they run through
        const mid = pts[Math.floor(pts.length / 2)];
        g.add(label(sp.name, SPAN_COLOR, mid.clone().add(new THREE.Vector3(0, 0.15, 0)), new THREE.Vector3(u[0], 0, -u[1]), false));
    }
    return g;
}
const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
// scene direction a positive load along `dir` acts in (Gravity: down); `ax` are the element's local axes 1, 2, 3
function loadDir(dir, ax) {
    switch (dir) {
        case 'Gravity':
        case 'PGravity':
            return new THREE.Vector3(0, -1, 0);
        case 'X':
        case 'PX':
            return new THREE.Vector3(1, 0, 0);
        case 'Y':
        case 'PY':
            return new THREE.Vector3(0, 0, -1);
        case 'Z':
        case 'PZ':
            return UP.clone();
        default:
            return ax[+dir - 1].clone();
    }
}
// ETABS default local axes of a frame from `a` to `b`: 1 along it; 2 up for a beam, or global X turned by
// `angle` (deg) for a column; 3 = 1 × 2. The scene's axis swap is a rotation, so the cross product holds.
function frameAxes(a, b, angle) {
    const l1 = b.clone().sub(a).normalize();
    const r = ((angle ?? 0) * Math.PI) / 180;
    const l2 = angle === null ? UP.clone() : new THREE.Vector3(Math.cos(r), 0, -Math.sin(r));
    return [l1, l2, l1.clone().cross(l2)];
}
// Load diagrams of the filtered loads: arrows onto the loaded members and joints, and each distributed
// load's plot filled between the member and its arrow tails, so where it acts and how it varies reads at a
// glance. Each kind (frame distributed, frame point, slab, joint force, joint moment) is scaled on its own,
// its largest value drawn `H` long. Moments are arrows with a double head (right-hand rule).
/** `beamTag`: called with each beam load and the top middle of its diagram, to label it there.
 *  `colTag`: called with each value at the ends of a column's line load diagrams (once per point), to label it there. */
function buildLoadPlots(m, lf, vis, colVis, clip, beamTag, colTag) {
    const el = storyElevations(m);
    const P = (x, y, z) => new THREE.Vector3(x * S, z * S, -y * S);
    const frames = [];
    const box = new THREE.Box3();
    for (const c of m.columns) {
        const e = columnSpan(el, c);
        if (!e || !colVis(c))
            continue;
        const a = P(c.x, c.y, e.bottom), b = P(c.x, c.y, e.top);
        box.expandByPoint(a).expandByPoint(b);
        const ls = (c.loads ?? []).filter(lf.frame);
        if (ls.length)
            frames.push({ a, b, ax: frameAxes(a, b, c.angle), ls });
    }
    for (const bm of m.beams) {
        const z = levelZ(el, bm);
        if (z === null || !vis(bm.story))
            continue;
        const a = P(bm.x1, bm.y1, z), b = P(bm.x2, bm.y2, z);
        box.expandByPoint(a).expandByPoint(b);
        const ls = (bm.loads ?? []).filter(lf.frame);
        if (ls.length)
            frames.push({ a, b, ax: frameAxes(a, b, null), ls, beam: true });
    }
    const slabs = m.slabs.flatMap((sl) => {
        const z = levelZ(el, sl);
        if (z === null || !vis(sl.story) || sl.pts.length < 3)
            return [];
        sl.pts.forEach((p) => box.expandByPoint(P(p.x, p.y, z)));
        const ls = (sl.loads ?? []).filter(lf.slab);
        return ls.length ? [{ sl, z, ls }] : [];
    });
    const joints = m.jointLoads.flatMap((j) => {
        const z = levelZ(el, j);
        return z !== null && lf.joint(j) && vis(j.story) ? [{ p: P(j.x, j.y, z), f: j.f }] : [];
    });
    if (box.isEmpty())
        return [];
    const H = THREE.MathUtils.clamp(box.getSize(new THREE.Vector3()).length() * 0.06, 0.25, 2.5);
    const scale = (vs) => {
        const mx = Math.max(0, ...vs.map(Math.abs));
        return mx > 0 ? H / mx : 0;
    };
    const kDist = scale(frames.flatMap((f) => f.ls.filter((l) => l.kind === 'dist').flatMap((l) => [l.v1, l.v2])));
    const kPoint = scale(frames.flatMap((f) => f.ls.filter((l) => l.kind === 'point').map((l) => l.v1)));
    const kSlab = scale(slabs.flatMap((s) => s.ls.map((l) => l.value))) * 0.5; // lower than the frame plots, so they stay readable over a loaded slab
    const kJf = scale(joints.flatMap((j) => j.f.slice(0, 3)));
    const kJm = scale(joints.flatMap((j) => j.f.slice(3)));
    const segs = [], tris = [], slabTris = [], heads = [];
    const seg = (p, q) => segs.push(p.x, p.y, p.z, q.x, q.y, q.z);
    const tri = (...ps) => ps.forEach((p) => tris.push(p.x, p.y, p.z));
    const arrow = (tip, tail, moment) => {
        const v = tip.clone().sub(tail), len = v.length();
        if (len < 1e-6)
            return;
        v.divideScalar(len);
        const hl = Math.min(len * 0.4, H * 0.16);
        seg(tail, tip);
        _q.setFromUnitVectors(UP, v);
        for (let i = 0; i < (moment ? 2 : 1); i++) {
            const cone = new THREE.ConeGeometry(hl * 0.35, hl, 8);
            cone.translate(0, -hl / 2, 0); // tip at the origin
            cone.applyQuaternion(_q);
            cone.translate(tip.x - v.x * hl * 0.8 * i, tip.y - v.y * hl * 0.8 * i, tip.z - v.z * hl * 0.8 * i);
            heads.push(cone);
        }
    };
    for (const { a, b, ax, ls, beam } of frames) {
        const tag = (l, at) => beam && beamTag?.(l, at, b.clone().sub(a));
        const ends = new Set(); // a column's segments meet at shared ends: label each point once
        const Lm = a.distanceTo(b); // m
        const at = (t) => a.clone().lerp(b, t);
        const frac = (l, d) => THREE.MathUtils.clamp(l.rel ? d : (d * S) / (Lm || 1), 0, 1);
        for (const l of ls) {
            const d = loadDir(l.dir, ax), moment = l.force === 'M';
            if (l.kind === 'point') {
                const tip = at(frac(l, l.d1));
                const tl = tip.clone().addScaledVector(d, -l.v1 * kPoint);
                arrow(tip, tl, moment);
                tag(l, tl);
                continue;
            }
            const t1 = frac(l, l.d1), t2 = frac(l, l.d2);
            if (t2 <= t1)
                continue;
            const tail = (t) => at(t).addScaledVector(d, -(l.v1 + ((l.v2 - l.v1) * (t - t1)) / (t2 - t1)) * kDist);
            const p1 = at(t1), p2 = at(t2), q1 = tail(t1), q2 = tail(t2);
            tri(p1, p2, q2);
            tri(p1, q2, q1);
            seg(q1, q2);
            tag(l, q1.clone().lerp(q2, 0.5));
            if (!beam)
                for (const [q, v] of [[q1, l.v1], [q2, l.v2]]) {
                    const k = [q.x, q.y, q.z].map((c) => c.toFixed(3)).join('|');
                    if (!ends.has(k))
                        ends.add(k), colTag?.(l, v, q);
                }
            const n = Math.min(16, Math.max(2, Math.ceil(((t2 - t1) * Lm) / (H * 0.9)) + 1));
            for (let i = 0; i < n; i++) {
                const t = t1 + ((t2 - t1) * i) / (n - 1);
                arrow(at(t), tail(t), moment);
            }
        }
    }
    // slabs: the outline lifted off the slab by the load, filled, with arrows on a grid inside the outline
    const slabAx = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), UP];
    for (const { sl, z, ls } of slabs) {
        const xs = sl.pts.map((p) => p.x), ys = sl.pts.map((p) => p.y);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const step = Math.max(x1 - x0, y1 - y0) / 5;
        const grid = [];
        for (let x = x0 + step / 2; x < x1; x += step)
            for (let y = y0 + step / 2; y < y1; y += step)
                if (pointInPoly({ x, y }, sl.pts))
                    grid.push({ x, y });
        const shape = new THREE.ShapeGeometry(new THREE.Shape(sl.pts.map((p) => new THREE.Vector2(p.x * S, p.y * S)))).toNonIndexed();
        shape.rotateX(-Math.PI / 2);
        const pos = shape.attributes.position;
        for (const l of ls) {
            const off = loadDir(l.dir, slabAx).multiplyScalar(-l.value * kSlab);
            for (let i = 0; i < pos.count; i++)
                slabTris.push(pos.getX(i) + off.x, pos.getY(i) + z * S + off.y, pos.getZ(i) + off.z);
            sl.pts.forEach((p, i) => {
                const q = sl.pts[(i + 1) % sl.pts.length];
                seg(P(p.x, p.y, z).add(off), P(q.x, q.y, z).add(off));
            });
            for (const g of grid) {
                const tip = P(g.x, g.y, z);
                arrow(tip, tip.clone().add(off), false);
            }
        }
        shape.dispose();
    }
    const jointAx = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), UP];
    for (const { p, f } of joints)
        f.forEach((v, i) => {
            if (v)
                arrow(p, p.clone().addScaledVector(jointAx[i % 3], -v * (i < 3 ? kJf : kJm)), i >= 3);
        });
    const out = [];
    const color = new THREE.Color(LOAD_COLOR);
    if (segs.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
        out.push(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, clippingPlanes: clip })));
    }
    [
        [tris, 0.25],
        [slabTris, 0.1],
    ].forEach(([ts, opacity]) => {
        if (!ts.length)
            return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(ts, 3));
        out.push(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: clip })));
    });
    if (heads.length) {
        out.push(new THREE.Mesh(mergeGeometries(heads), new THREE.MeshBasicMaterial({ color, clippingPlanes: clip })));
        heads.forEach((h) => h.dispose());
    }
    for (const o of out)
        o.raycast = () => { }; // load plots are never picked
    return out;
}
function build(m, sel, onlyStory, clip) {
    const g = new THREE.Group();
    const el = storyElevations(m);
    const secs = new Map(m.frameSections.map((s) => [s.name, s]));
    const slabSecs = new Map(m.slabSections.map((s) => [s.name, s]));
    const mats = new Map();
    const mat = (key, color, opacity = 1) => {
        if (!mats.has(key))
            mats.set(key, new THREE.MeshLambertMaterial({ color: new THREE.Color(color), transparent: opacity < 1, opacity, clippingPlanes: clip }));
        return mats.get(key);
    };
    const selMat = mat('__sel', '#39ff9a');
    const vis = (story) => !onlyStory || story === onlyStory;
    const colVis = (c) => !onlyStory || columnOn(m, c, onlyStory);
    for (const c of m.columns) {
        const e = columnSpan(el, c);
        if (!e || !colVis(c))
            continue;
        const s = secs.get(c.section);
        const h = (e.top - e.bottom) * S;
        let geo;
        if (s?.shape === 'Circle')
            geo = new THREE.CylinderGeometry((s.t3 / 2) * S, (s.t3 / 2) * S, h, 20);
        else
            geo = new THREE.BoxGeometry((s?.t3 || 400) * S, h, (s?.t2 || 400) * S);
        const mesh = new THREE.Mesh(geo, sel.has(c.id) ? selMat : mat('c' + c.section, sectionColor(c.section)));
        // three: Y up. model (x, y, z) → three (x, z, -y)
        mesh.position.set(c.x * S, (e.bottom + e.top) * 0.5 * S, -c.y * S);
        mesh.rotation.y = (c.angle * Math.PI) / 180;
        mesh.userData.id = c.id;
        g.add(mesh);
    }
    for (const b of m.beams) {
        const z = levelZ(el, b);
        if (z === null || !vis(b.story))
            continue;
        const s = secs.get(b.section);
        const L = Math.hypot(b.x2 - b.x1, b.y2 - b.y1) * S;
        const d = (s?.t3 || 500) * S, w = (s?.shape === 'Circle' ? s.t3 : s?.t2 || 300) * S;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(L, d, w), sel.has(b.id) ? selMat : mat('b' + b.section, sectionColor(b.section)));
        mesh.position.set(((b.x1 + b.x2) / 2) * S, z * S - d / 2, (-(b.y1 + b.y2) / 2) * S);
        mesh.rotation.y = Math.atan2(b.y2 - b.y1, b.x2 - b.x1);
        mesh.userData.id = b.id;
        g.add(mesh);
    }
    for (const sl of m.slabs) {
        const z = levelZ(el, sl);
        if (z === null || !vis(sl.story))
            continue;
        const t = (slabSecs.get(sl.section)?.thickness || 150) * S;
        const shape = new THREE.Shape(sl.pts.map((p) => new THREE.Vector2(p.x * S, p.y * S)));
        const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
        // shape lies in XY (model plan); rotate so plan Y → -Z and extrude goes down from the story level
        geo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geo, sel.has(sl.id) ? selMat : mat('s' + sl.section, sectionColor(sl.section), 0.45));
        mesh.position.y = z * S - t;
        mesh.userData.id = sl.id;
        g.add(mesh);
    }
    stairMeshes(m, sel, vis, (k, c) => mat(k, c), selMat).forEach((x) => g.add(x));
    return g;
}
/** Flights (stepped profile extruded across the width) and landings (slabs) as solids. */
function stairMeshes(model, sel, vis, mat, selMat) {
    const out = [];
    const m = asStair(model); // flights and landings only exist inside a stair
    const V = (x, y) => new THREE.Vector3(x, 0, -y);
    for (const f of m.flights) {
        if (!vis(flightStory(m, f)))
            continue;
        const F = flightFrame(f);
        const geo = new THREE.ExtrudeGeometry(new THREE.Shape(profile(f).map(([s, z]) => new THREE.Vector2(s * S, z * S))), { depth: F.w * S, bevelEnabled: false });
        const place = new THREE.Matrix4().makeBasis(V(...F.u), new THREE.Vector3(0, 1, 0), V(...F.v)).setPosition(F.O[0] * S, f.z0 * S, -F.O[1] * S);
        // a mirrored basis (+x, -y flights) would turn the faces inside out: pre-mirror the extrusion depth so the net transform is a rotation
        if (place.determinant() < 0)
            geo.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, -1).setPosition(0, 0, F.w * S));
        geo.applyMatrix4(place);
        const mesh = new THREE.Mesh(geo, sel.has(f.id) ? selMat : mat('__flight', '#7aa2f7'));
        mesh.userData.id = f.id;
        out.push(mesh);
    }
    for (const l of m.landings) {
        if (!vis(landingStory(m, l)))
            continue;
        const geo = new THREE.BoxGeometry(l.w * S, l.t * S, l.h * S);
        geo.translate((l.x + l.w / 2) * S, (l.z - l.t / 2) * S, -(l.y + l.h / 2) * S);
        const mesh = new THREE.Mesh(geo, sel.has(l.id) ? selMat : mat('__landing', '#7cc685'));
        mesh.userData.id = l.id;
        out.push(mesh);
    }
    return out;
}
const stencilMat = (side, op, transparent, plane) => new THREE.MeshBasicMaterial({
    side,
    transparent,
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    clippingPlanes: [plane],
    stencilWrite: true,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilFail: op,
    stencilZFail: op,
    stencilZPass: op,
});
// Solid section faces for members cut by the clip planes (stencil capping, as in three's
// webgl_clipping_stencil example). Per plane and per material: the members' back faces add 1 to the
// stencil and their front faces subtract 1, both clipped by that plane only, so the stencil is non-zero
// exactly where the cut opened a member; a big plane lying on the cut then fills those pixels in the
// member's colour. Members are merged per material to keep it to three draws per material and plane.
// Plane groups are shown/positioned by syncCaps as the cuts move.
function buildCaps(g, clip) {
    const caps = new THREE.Group();
    const byMat = new Map();
    for (const o of g.children) {
        if (!(o instanceof THREE.Mesh) || o.userData.label)
            continue; // grid name tags are no solids
        o.updateMatrix();
        const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        for (const k of Object.keys(geo.attributes))
            if (k !== 'position')
                geo.deleteAttribute(k);
        geo.clearGroups();
        geo.applyMatrix4(o.matrix);
        const m = o.material;
        if (!byMat.has(m))
            byMat.set(m, []);
        byMat.get(m).push(geo);
    }
    const merged = [...byMat].map(([m, geos]) => {
        const geo = mergeGeometries(geos);
        geos.forEach((x) => x.dispose());
        return [m, geo];
    });
    const box = new THREE.Box3().setFromObject(g);
    if (box.isEmpty())
        return caps;
    caps.userData.center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length() * 2 + 1;
    let order = 1;
    clip.forEach((plane, i) => {
        const pg = new THREE.Group();
        pg.userData.plane = i;
        const others = clip.filter((p) => p !== plane);
        for (const [m, geo] of merged) {
            const back = new THREE.Mesh(geo, stencilMat(THREE.BackSide, THREE.IncrementWrapStencilOp, m.transparent, plane));
            const front = new THREE.Mesh(geo, stencilMat(THREE.FrontSide, THREE.DecrementWrapStencilOp, m.transparent, plane));
            const cap = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshLambertMaterial({
                color: m.color.clone(),
                transparent: m.transparent,
                opacity: m.opacity,
                side: THREE.DoubleSide,
                clippingPlanes: others,
                stencilWrite: true,
                stencilRef: 0,
                stencilFunc: THREE.NotEqualStencilFunc,
                stencilFail: THREE.ReplaceStencilOp,
                stencilZFail: THREE.ReplaceStencilOp,
                stencilZPass: THREE.ReplaceStencilOp,
            }));
            cap.onAfterRender = (r) => r.clearStencil();
            cap.userData.cap = true;
            back.renderOrder = front.renderOrder = order;
            cap.renderOrder = order + 1;
            order += 2;
            pg.add(back, front, cap);
        }
        caps.add(pg);
    });
    return caps;
}
// show the cap groups of the active planes and lay each cap on its plane, centred on the model
function syncCaps(caps, clip) {
    const ctr = caps?.userData.center;
    if (!caps || !ctr)
        return;
    for (const pg of caps.children) {
        const plane = clip[pg.userData.plane];
        pg.visible = plane.constant !== OPEN;
        for (const o of pg.children) {
            if (!o.userData.cap)
                continue;
            plane.projectPoint(ctr, o.position);
            o.lookAt(o.position.clone().sub(plane.normal));
        }
    }
}
// one section range over a sorted list of marks (mm); the full range means no cut
function useCut(marks) {
    const [cut, setCut] = useState(null);
    const min = marks[0]?.at ?? 0, max = marks[marks.length - 1]?.at ?? 0;
    const lo = cut ? Math.max(min, Math.min(cut.lo, max)) : min;
    const hi = cut ? Math.min(max, Math.max(cut.hi, lo)) : max;
    return { marks, min, max, lo, hi, set: (l, h) => setCut(l <= min && h >= max ? null : { lo: l, hi: h }) };
}
const gridMarks = (m, dir) => m.grids
    .filter((g) => g.dir === dir)
    .map((g) => ({ name: g.label, at: dir === 'X' ? g.x1 : g.y1 }))
    .sort((a, b) => a.at - b.at);
export default function View3D() {
    const host = useRef(null);
    const ctx = useRef(null);
    const model = useApp(visibleModel);
    const selection = useApp((s) => s.selection);
    const activeStory = useApp((s) => s.activeStory);
    const pattern = useApp(activePattern);
    const loadFilter = useApp((s) => s.loadFilter);
    const lf = useMemo(() => makeLoadFilter(loadFilter, pattern), [loadFilter, pattern]);
    const [onlyStory, setOnlyStory] = useState(false);
    const [wire, setWire] = useState(false);
    const [showGrids, setShowGrids] = useState(true);
    const tool = useApp((s) => s.tool);
    const drawTool = tool === 'column' || tool === 'beam';
    // grid crossings at every story level and reference plane: the only points a click in 3D can mean
    const joints = useMemo(() => {
        const el = storyElevations(model);
        const zs = [...new Set([...model.stories.map((s) => el[s.name].top), ...(model.refPlanes ?? []).map((r) => r.z)])].filter((z) => z > model.baseElevation);
        return gridIntersections(model.grids).flatMap((p) => zs.map((z) => ({ x: p.x, y: p.y, z })));
    }, [model.grids, model.stories, model.refPlanes, model.baseElevation]);
    // live drawing state for the canvas listeners, which are set up once
    const draw = useRef({ on: false, joints, start: null, show: (_) => { }, showJoints: () => { } });
    draw.current.joints = joints;
    useEffect(() => {
        draw.current.on = wire && drawTool;
        draw.current.start = null;
        draw.current.show(null);
    }, [wire, tool]);
    useEffect(() => draw.current.showJoints(), [wire, tool, joints]);
    const [labels, setLabels] = useState(new Set());
    // the right panel offers the load filter while loads are shown here
    const showsLoads = wire && labels.has('load');
    useEffect(() => {
        useApp.getState().setLoads3d(showsLoads);
        return () => useApp.getState().setLoads3d(false);
    }, [showsLoads]);
    const [labelScale, setLabelScale] = useState(1); // multiplies the fitted label size
    const toggleLabel = (k) => setLabels((cur) => {
        const n = new Set(cur);
        if (!n.delete(k))
            n.add(k);
        return n;
    });
    const fitted = useRef(false);
    // section cuts: by elevation, by X grids and by Y grids
    const zCut = useCut(useMemo(() => {
        const el = storyElevations(model);
        return [{ name: 'Base', at: model.baseElevation }, ...model.stories.map((s) => ({ name: s.name, at: el[s.name].top }))];
    }, [model.stories, model.baseElevation]));
    const xCut = useCut(useMemo(() => gridMarks(model, 'X'), [model.grids]));
    const yCut = useCut(useMemo(() => gridMarks(model, 'Y'), [model.grids]));
    // a grid cut sitting on a grid line is widened by this much so members on that grid stay whole:
    // half the largest column/beam cross-section in the model
    const gridPad = useMemo(() => {
        const secs = new Map(model.frameSections.map((s) => [s.name, s]));
        let r = 0;
        for (const c of model.columns) {
            const s = secs.get(c.section);
            if (s)
                r = Math.max(r, s.shape === 'Circle' ? s.t3 / 2 : Math.hypot(s.t2, s.t3) / 2);
        }
        for (const b of model.beams) {
            const s = secs.get(b.section);
            if (s)
                r = Math.max(r, (s.shape === 'Circle' ? s.t3 : s.t2) / 2);
        }
        return r + 1;
    }, [model.columns, model.beams, model.frameSections]);
    useEffect(() => {
        const el = host.current;
        const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, preserveDrawingBuffer: true }); // keep the frame for Export current view; // stencil: section caps
        renderer.setPixelRatio(window.devicePixelRatio);
        renderer.setClearColor(0x15181d);
        renderer.localClippingEnabled = true;
        // pairs of (keep >= lo, keep <= hi) planes for elevation, model x and model y (three: x, y up, z = -model y)
        const clip = [
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(0, -1, 0),
            new THREE.Vector3(1, 0, 0),
            new THREE.Vector3(-1, 0, 0),
            new THREE.Vector3(0, 0, -1),
            new THREE.Vector3(0, 0, 1),
        ].map((n) => new THREE.Plane(n, OPEN));
        el.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.1));
        const dl = new THREE.DirectionalLight(0xffffff, 1.4);
        dl.position.set(30, 60, 40);
        scene.add(dl);
        const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
        camera.position.set(40, 30, 40);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.15;
        const grid = new THREE.GridHelper(200, 40, 0x2c3440, 0x22282f);
        scene.add(grid);
        let raf = 0;
        const render = () => {
            if (raf)
                return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                if (controls.update())
                    render();
                const c = ctx.current;
                if (c && !c.labelH)
                    // size the labels in the scene so they're LABEL_PX tall at the orbit target from here
                    c.labelH = (LABEL_PX * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(controls.target)) / Math.max(1, el.clientHeight);
                orientLabels(c?.group ?? null, camera, (c?.labelH ?? 0) * (c?.labelScale ?? 1), clip);
                renderer.render(scene, camera);
            });
        };
        controls.addEventListener('change', render);
        const ro = new ResizeObserver(() => {
            const w = el.clientWidth, h = el.clientHeight;
            renderer.setSize(w, h);
            camera.aspect = w / Math.max(1, h);
            camera.updateProjectionMatrix();
            render();
        });
        ro.observe(el);
        // drawing in wireframe: a marker on the snapped joint and a rubber band from the beam chain's last joint
        const dot = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0x39ff9a, size: 10, sizeAttenuation: false, depthTest: false }));
        const band = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x39ff9a, depthTest: false }));
        dot.renderOrder = band.renderOrder = 999;
        dot.visible = band.visible = false;
        // every joint, faint, so there's something to aim at before any members exist
        const all = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0x8899aa, size: 4, sizeAttenuation: false, transparent: true, opacity: 0.6, clippingPlanes: clip }));
        scene.add(dot, band, all);
        const d = draw.current;
        d.showJoints = () => {
            all.visible = d.on;
            all.geometry.dispose();
            all.geometry = new THREE.BufferGeometry().setFromPoints(d.on ? d.joints.map(jointAt) : []);
            render();
        };
        d.show = (j) => {
            const st = d.start;
            dot.visible = !!j;
            band.visible = !!j && !!st;
            if (j)
                dot.geometry.setFromPoints([jointAt(j)]);
            if (j && st)
                band.geometry.setFromPoints([jointAt(st), jointAt(j)]);
            render();
        };
        // the joint nearest the cursor on screen, inside the section cuts; on the chain's level once a beam is started
        const snapAt = (e) => {
            const r = renderer.domElement.getBoundingClientRect();
            let best = null, bd = SNAP_PX;
            for (const j of d.joints) {
                if (d.start && Math.abs(j.z - d.start.z) > 1)
                    continue;
                const v = jointAt(j);
                if (!clip.every((p) => p.distanceToPoint(v) >= -1e-3))
                    continue;
                v.project(camera);
                if (v.z > 1)
                    continue; // behind the camera
                const dd = Math.hypot(((v.x + 1) / 2) * r.width - (e.clientX - r.left), ((1 - v.y) / 2) * r.height - (e.clientY - r.top));
                if (dd < bd)
                    (bd = dd), (best = j);
            }
            return best;
        };
        const place = (j) => {
            const A = useApp.getState();
            const p = placeAt(A.model, j.z);
            if (!p)
                return;
            const pt = { x: j.x, y: j.y };
            if (A.tool === 'column')
                A.commit((m) => addColumns(m, [pt], [p.story], A.active.column, A.columnAngle, p.dz));
            else {
                const st = d.start;
                if (st && (st.x !== j.x || st.y !== j.y))
                    commitBeams((m) => addBeams(m, [[{ x: st.x, y: st.y }, pt]], [p.story], A.active.beam, p.dz));
                d.start = j;
            }
            d.show(j);
        };
        const endChain = () => {
            d.start = null;
            d.show(null);
        };
        const pm = (e) => d.on && !e.buttons && d.show(snapAt(e));
        // right-click or Esc ends the beam chain
        const cm = (e) => d.on && d.start && (e.preventDefault(), endChain());
        const kd = (e) => e.key === 'Escape' && d.start && endChain();
        renderer.domElement.addEventListener('pointermove', pm);
        renderer.domElement.addEventListener('contextmenu', cm);
        window.addEventListener('keydown', kd);
        // click to select
        const ray = new THREE.Raycaster();
        ray.params.Line.threshold = 0.15; // m: how close a click must be to a wireframe line
        let downAt = { x: 0, y: 0 };
        const pd = (e) => (downAt = { x: e.clientX, y: e.clientY });
        const pu = (e) => {
            if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4 || !ctx.current?.group)
                return;
            if (d.on) {
                const j = e.button === 0 && snapAt(e);
                return void (j && place(j));
            }
            const r = renderer.domElement.getBoundingClientRect();
            ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
            const clip = ctx.current.clip;
            const hits = ray.intersectObjects(ctx.current.group.children).filter((h) => clip.every((p) => p.distanceToPoint(h.point) >= -1e-6));
            // in wireframe a line on the edge of a slab plane wins over the plane (but not one on a floor further back)
            const hit = hits.find((h) => h.object instanceof THREE.Line && h.distance <= hits[0].distance + 0.3) ?? hits[0];
            const st = useApp.getState();
            const id = hit?.object.userData.id;
            if (!id)
                return st.setSelection([]);
            const story = [...st.model.columns, ...st.model.beams, ...st.model.slabs].find((x) => x.id === id)?.story;
            if (story && story !== st.activeStory)
                st.setActiveStory(story);
            st.setSelection(e.ctrlKey ? [...st.selection, id] : [id]);
        };
        renderer.domElement.addEventListener('pointerdown', pd);
        renderer.domElement.addEventListener('pointerup', pu);
        ctx.current = { renderer, scene, camera, controls, group: null, caps: null, clip, labelH: 0, labelScale: 1, render };
        d.showJoints();
        return () => {
            ro.disconnect();
            window.removeEventListener('keydown', kd);
            renderer.dispose();
            el.removeChild(renderer.domElement);
            ctx.current = null;
        };
    }, []);
    useEffect(() => {
        const c = ctx.current;
        if (!c)
            return;
        if (c.group) {
            c.scene.remove(c.group);
            c.group.traverse((o) => {
                if (!o.userData.label)
                    return o.geometry?.dispose();
                // labels share one plane geometry but own their canvas texture and material
                const lm = o.material;
                lm.map?.dispose();
                lm.dispose();
            });
        }
        if (c.caps) {
            c.scene.remove(c.caps);
            c.caps.traverse((o) => {
                if (!(o instanceof THREE.Mesh))
                    return;
                o.geometry.dispose();
                o.material.dispose();
            });
            c.caps = null;
        }
        const story = onlyStory ? activeStory : null;
        c.group = wire ? buildWire(model, new Set(selection), story, c.clip, labels, lf) : build(model, new Set(selection), story, c.clip);
        if (showGrids)
            c.group.add(...buildGrids(model));
        c.scene.add(c.group);
        if (!wire) {
            c.caps = buildCaps(c.group, c.clip);
            syncCaps(c.caps, c.clip);
            c.scene.add(c.caps);
        }
        if (!fitted.current && c.group.children.length) {
            if (!draw.current.on)
                fitView(); // don't jump the camera away from where you're drawing
            fitted.current = true;
        }
        c.render();
    }, [model, selection, onlyStory, activeStory, wire, labels, lf, showGrids]);
    useEffect(() => {
        const c = ctx.current;
        if (!c)
            return;
        // tiny slack so faces lying exactly on a cut level aren't shaved off
        const eps = 0.5;
        [zCut, xCut, yCut].forEach((k, i) => {
            const slack = (v) => (i > 0 && k.marks.some((m) => Math.abs(m.at - v) < 1e-6) ? gridPad : eps);
            c.clip[2 * i].constant = k.lo > k.min ? -(k.lo - slack(k.lo)) * S : OPEN;
            c.clip[2 * i + 1].constant = k.hi < k.max ? (k.hi + slack(k.hi)) * S : OPEN;
        });
        syncCaps(c.caps, c.clip);
        c.render();
    }, [zCut.lo, zCut.hi, zCut.min, zCut.max, xCut.lo, xCut.hi, xCut.min, xCut.max, yCut.lo, yCut.hi, yCut.min, yCut.max, gridPad]);
    useEffect(() => {
        const c = ctx.current;
        if (!c)
            return;
        c.labelScale = labelScale;
        c.render();
    }, [labelScale]);
    // three.js axes: x = model X, y = up, z = -model Y
    const fitView = (dir = new THREE.Vector3(0.8, 0.6, 0.9)) => {
        const c = ctx.current;
        if (!c?.group)
            return;
        const box = new THREE.Box3().setFromObject(c.group);
        for (const j of draw.current.on ? draw.current.joints : [])
            box.expandByPoint(jointAt(j));
        if (box.isEmpty())
            return;
        const ctr = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3()).length();
        c.controls.target.copy(ctr);
        c.camera.position.copy(ctr).add(dir.clone().normalize().multiplyScalar(size * 1.5));
        c.camera.near = size / 1000;
        c.camera.far = size * 20;
        c.camera.updateProjectionMatrix();
        c.labelH = 0; // re-size the labels for the fitted view
        c.render();
    };
    return (_jsxs("div", { className: "view3d", ref: host, children: [_jsxs("div", { className: "bar", children: [_jsx("button", { onClick: () => fitView(), children: "Fit" }), VIEWS.map(([name, x, y, z]) => (_jsx("button", { title: `${name} view`, onClick: () => fitView(new THREE.Vector3(x, y, z)), children: name }, name))), _jsx("button", { className: onlyStory ? 'on' : '', onClick: () => setOnlyStory(!onlyStory), children: "Active story only" }), _jsx("button", { title: "Clear all section cuts and Active story only", disabled: !onlyStory && ![zCut, xCut, yCut].some((k) => k.lo > k.min || k.hi < k.max), onClick: () => {
                            [zCut, xCut, yCut].forEach((k) => k.set(k.min, k.max));
                            setOnlyStory(false);
                        }, children: "Reset 3D view" }), _jsx("button", { className: wire ? 'on' : '', title: "Show members as centrelines and slabs as translucent planes", onClick: () => setWire(!wire), children: "Wireframe" }), _jsx("button", { className: showGrids ? 'on' : '', title: "Show grid lines and names at the base level", onClick: () => setShowGrids(!showGrids), children: "Grids" }), drawTool && (_jsx("span", { className: "muted", children: !wire ? 'Turn on Wireframe to draw here.' : tool === 'column' ? 'Click a grid crossing at a level: the column goes in the story below it.' : 'Click joints on one level (chained). Right-click/Esc ends the chain.' })), wire && (_jsxs("span", { className: "label-picks", title: "Show section names", children: ["Names:", LABEL_KINDS.map(({ kind, name }) => (_jsx("button", { className: labels.has(kind) ? 'on' : '', title: kind === 'load' ? 'Show loads as arrows and plots; filter them in the right panel' : undefined, onClick: () => toggleLabel(kind), children: name }, kind))), _jsxs("span", { className: "label-size", title: "Name size", children: ["Size", _jsx("input", { type: "range", min: 0.5, max: 1.5, step: 0.05, value: labelScale, onChange: (e) => setLabelScale(+e.target.value) })] })] }))] }), _jsx(SectionSlider, { side: "right", title: "Section by elevation", marks: zCut.marks, lo: zCut.lo, hi: zCut.hi, onChange: zCut.set }), xCut.marks.length > 1 && _jsx(SectionSlider, { side: "bottom", title: "Section along X grids", marks: xCut.marks, lo: xCut.lo, hi: xCut.hi, onChange: xCut.set }), yCut.marks.length > 1 && _jsx(SectionSlider, { side: "left", title: "Section along Y grids", marks: yCut.marks, lo: yCut.lo, hi: yCut.hi, onChange: yCut.set })] }));
}
