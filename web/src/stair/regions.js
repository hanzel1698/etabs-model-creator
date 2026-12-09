import { toast, useApp } from '../model/store';
import { defaultStairParams, uid } from '../model/types';
import { rangeFor, rangesOf } from './ranges';
import { stairContext } from './context';
import { renumber, spanKey } from './stair';
import { applyStairLoads, hasStairLoads } from './push';
/** First free name STAIR-01, STAIR-02, … */
export function nextStairName(m) {
    for (let i = 1;; i++) {
        const n = `STAIR-${String(i).padStart(2, '0')}`;
        if (!m.stairs.some((s) => s.name === n))
            return n;
    }
}
const askName = (m, initial, self) => {
    const n = prompt('Stair name', initial)?.trim();
    if (!n)
        return null;
    if (m.stairs.some((s) => s.name === n && s.id !== self))
        return toast(`A stair named ${n} already exists.`), null;
    return n;
};
/** Box corners a, b → a new stair region, named by the user. */
export function addStair(a, b) {
    const st = useApp.getState();
    if (Math.abs(b.x - a.x) < 500 || Math.abs(b.y - a.y) < 500)
        return toast('A stair box needs to be at least 500 mm each way.');
    const name = askName(st.model, nextStairName(st.model));
    if (!name)
        return;
    const r = { id: uid(), name, x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y), flights: [], landings: [], spans: [], params: defaultStairParams() };
    st.commit((m) => ({ ...m, stairs: [...m.stairs, r] }));
    toast(`${name} added. Open it from Stairs in the left panel to design it.`);
}
export function renameStair(id) {
    const st = useApp.getState();
    const r = st.model.stairs.find((s) => s.id === id);
    const name = r && askName(st.model, r.name, id);
    if (name && name !== r.name)
        st.commit((m) => ({ ...m, stairs: m.stairs.map((s) => (s.id === id ? { ...s, name } : s)) }));
}
export function deleteStair(id) {
    const st = useApp.getState();
    const r = st.model.stairs.find((s) => s.id === id);
    if (!r || !confirm(`Delete ${r.name} and everything drawn in it?`))
        return;
    const loads = hasStairLoads(st.model, id) && confirm(`${r.name} applied loads onto the app's beams. Remove those loads too? (Cancel keeps them as ordinary loads.)`);
    if (st.activeStair === id)
        st.exitStair();
    st.commit((m) => {
        const out = { ...m, stairs: m.stairs.filter((s) => s.id !== id) };
        return loads ? applyStairLoads(out, id, [], '', '') : out;
    });
}
/**
 * Edit the open stair: `fn` gets the building cut to its box (beams clipped, as drawn) with the stair's flights,
 * landings, spans and parameters, and returns it changed; only those stair parts are kept. Flights, landings and
 * spans are renumbered bottom-up (F1, L1, S1 …) as in the stair program.
 */
export function commitStair(fn) {
    const id = useApp.getState().activeStair;
    if (!id)
        return;
    useApp.getState().commit((m) => {
        const r = m.stairs.find((x) => x.id === id);
        if (!r)
            return m;
        const rg = rangeFor(m, r, useApp.getState().activeRange);
        const prev = stairContext(m, r, true, rg);
        let next = fn(prev);
        if (next.flights === prev.flights && next.landings === prev.landings && next.spans === prev.spans && next.stair === prev.stair)
            return m;
        // the context shows one range's storey: put the edited parts back among the stair's other ones
        const merge = (all, was, now) => (now === was ? all : [...all.filter((x) => !was.some((w) => w.id === x.id)), ...now]);
        next = { ...next, flights: merge(r.flights, prev.flights, next.flights), landings: merge(r.landings, prev.landings, next.landings), spans: merge(r.spans, prev.spans, next.spans) };
        if (next.landings !== r.landings)
            next = { ...next, landings: renumber(next.landings, 'L', (l) => [l.z, l.x, l.y]) };
        if (next.flights !== r.flights)
            next = { ...next, flights: renumber(next.flights, 'F', (f) => [f.z0, f.x, f.y]) };
        const n = next;
        next = { ...n, spans: renumber(n.spans, 'S', (sp) => spanKey(n, sp)) };
        // default thicknesses belong to the range; params.t / tl stay the fallback, so other ranges don't follow this one
        const rangeT = rg && next.stair !== prev.stair ? { ...r.rangeT, [rg.id]: { t: next.stair.t, tl: next.stair.tl } } : r.rangeT;
        const params = rg ? { ...next.stair, t: r.params.t, tl: r.params.tl } : next.stair;
        const out = { ...r, flights: next.flights, landings: next.landings, spans: next.spans, params, ...(rangeT ? { rangeT } : {}) };
        return { ...m, stairs: m.stairs.map((x) => (x.id === id ? out : x)) };
    });
}
/** Delete the selected flights, landings and spans of the open stair; building elements in `ids` are left alone (read-only here). */
export function deleteStairIds(ids) {
    const gone = new Set(ids);
    let hit = false;
    const keep = (xs) => {
        const out = xs.filter((x) => !gone.has(x.id));
        if (out.length !== xs.length)
            hit = true;
        return out.length === xs.length ? xs : out;
    };
    commitStair((m) => ({ ...m, flights: keep(m.flights), landings: keep(m.landings), spans: keep(m.spans) }));
    if (!hit)
        toast('Only flights, landings and spans can be deleted here; the building is read-only inside a stair.');
}
/** Replace the open stair's typical ranges ([] = all stories same); keeps the designed range when it still exists. */
export function setTypicals(typicals) {
    const st = useApp.getState();
    const id = st.activeStair;
    if (!id)
        return;
    st.commit((m) => ({ ...m, stairs: m.stairs.map((s) => (s.id === id ? { ...s, typicals } : s)) }));
    const r = useApp.getState().model.stairs.find((s) => s.id === id);
    const rgs = rangesOf(st.model, r);
    if (!rgs.some((x) => x.id === st.activeRange) && rgs[0])
        st.setActiveRange(rgs[0].id);
}
