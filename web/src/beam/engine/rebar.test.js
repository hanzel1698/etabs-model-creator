import { describe, expect, it } from 'vitest';
import parity from './fixtures/parity.json';
import oracle from './fixtures/rebar_oracle.json';
import { DEFAULT_REBAR_OPTIONS, RebarCombo, STIRRUP_OPTIONS, beamCardRebarChoices, beamOrientation, cellChoices, choicesForField, choosePreferredMiddleOption, countTotalBars, getAllowedMiddleOptions, getAllowedMiddleOptionsBilateral, getBaseDia, getColumnDimParallelToBeam, getLayer1BarCount, getLayerDias, getMaxBarDiaInComb, getProvAst, getStirrupArea, getStirrupDia, getStirrupLegs, getStirrupSpacing, isFourBarOption, isT1MixedDia, meetsRule8, pyRound, rebarSortKey, selectLongitudinalRebar, selectLongitudinalRebarConstrained, selectStirrup, selectStirrupConstrained, selectStirrupConstrainedV2, } from './rebar';
/*
 * rebar_oracle.json is FPG framing/rebar.py run over an input grid against the
 * parity catalogue (generator script: see task-2 report). Exact equality, floats
 * included: the TS evaluates the same arithmetic in the same order.
 */
describe('catalogue matches FPG', () => {
    it('rebar options, default exclusions included', () => {
        expect(DEFAULT_REBAR_OPTIONS).toEqual(parity.rebar_options);
    });
    it('the shared default cannot be reordered or edited', () => {
        expect(Object.isFrozen(DEFAULT_REBAR_OPTIONS) && DEFAULT_REBAR_OPTIONS.every(Object.isFrozen)).toBe(true);
    });
    it('stirrup options', () => {
        expect(STIRRUP_OPTIONS).toEqual(parity.stirrup_options);
    });
});
// test_rebar_combo.py
describe('RebarCombo.parse', () => {
    it.each([
        ['3#16(T1)+2#12(T2)', [16], [12], 5, 16, 16],
        ['2#16+1#12', [16, 12], [], 3, 16, 16],
        // a marker covers the unmarked groups before it -- the Settings grid writes this form
        ['3#16+2#12(T1)+2#20(T2)', [16, 12], [20], 7, 16, 20],
        ['2#20 + 1#16 (T1)+2#16 (T2)', [20, 16], [16], 5, 20, 20],
        ['4#25(T1)+2#25+2#20(T2)', [25], [25, 20], 8, 25, 25],
        ['3#16 (Insufficient!)', [16], [], 3, 16, 16],
        ['None', [], [], 0, 0, 0],
        ['', [], [], 0, 0, 0],
        [null, [], [], 0, 0, 0],
    ])('%s', (text, l1, l2, bars, base, top) => {
        const c = RebarCombo.parse(text);
        expect([c.layerDias(1), c.layerDias(2)]).toEqual([new Set(l1), new Set(l2)]);
        expect(getLayerDias(text)).toEqual([new Set(l1), new Set(l2)]);
        expect([c.totalBars, c.baseDia, c.maxDia]).toEqual([bars, base, top]);
    });
    it('layer 1 counts and area', () => {
        const c = RebarCombo.parse('3#16+2#12(B1)+2#20(B2)');
        expect(c.layerBarCounts(1)).toEqual(new Map([[16, 3], [12, 2]]));
        expect(getLayer1BarCount('3#16+2#12(B1)+2#20(B2)')).toBe(5);
        expect(c.area).toBeCloseTo(3 * Math.PI * 64 + 2 * Math.PI * 36 + 2 * Math.PI * 100, 9);
    });
    it('an unreadable stirrup scores zero, not 670', () => {
        expect(getStirrupArea('stirrups TBD')).toBe(0);
        expect(getStirrupArea(' (Insufficient!)')).toBe(0);
    });
    it('a four-leg stirrup is computed, not given the 2L area', () => {
        expect(getStirrupArea('#8@150 4L')).toBeCloseTo((4 * Math.PI * 16 * 1000) / 150, 9);
    });
});
// test_engine_logic.py: provided steel area
describe('provided areas', () => {
    it('a tabled combination reads its area off the table', () => {
        expect(getProvAst('3#16')).toBe(DEFAULT_REBAR_OPTIONS.find((o) => o.comb === '3#16').ast);
    });
    it('a layout the table has never seen is still scored', () => {
        expect(DEFAULT_REBAR_OPTIONS.some((o) => o.comb === '3#16+2#25')).toBe(false);
        expect(getProvAst('3#16+2#25')).toBeCloseTo((3 * Math.PI * 16 ** 2) / 4 + (2 * Math.PI * 25 ** 2) / 4, 9);
    });
    it('the insufficient tag does not change the area', () => {
        expect(getProvAst('3#16 (Insufficient!)')).toBe(getProvAst('3#16'));
    });
    it.each(['', null, 'None', 'TBD', '-'])('a field naming no bars provides no steel: %s', (comb) => {
        expect(getProvAst(comb)).toBe(0);
    });
    it('stirrup legs matter; no legs reads as 2L; untabled spacing is computed', () => {
        expect(getStirrupArea('#8@150 3L')).toBeGreaterThan(getStirrupArea('#8@150 2L'));
        expect(getStirrupArea('#8@150')).toBe(getStirrupArea('#8@150 2L'));
        expect(getStirrupArea('#8@175 2L')).toBeCloseTo((2 * ((Math.PI * 8 ** 2) / 4) * 1000) / 175, 9);
    });
});
// test_engine_logic.py: test_rule_8_counts_the_outer_layer_only
it('Rule 8 counts the outer layer only', () => {
    expect(meetsRule8('3#16')).toBe(true);
    expect(meetsRule8('2#20+1#16')).toBe(true);
    expect(meetsRule8('3#20(T1)+3#16(T2)')).toBe(true);
    expect(meetsRule8('2#20')).toBe(false);
    expect(meetsRule8('4#20')).toBe(false);
    expect(meetsRule8('3#16+2#12(T1)+2#20(T2)')).toBe(false); // 5 bars in T1
});
// test_project_state.py: test_replacing_the_table_is_seen_by_the_selection_engine
it('the selector reads the catalogue it is given', () => {
    const cat = [
        { comb: '3#25', ast: 1473.0, type: 'top', excluded_top: false, excluded_bottom: false, excluded: false },
    ];
    expect(selectLongitudinalRebar(500.0, true, 0, 999, cat)).toEqual(['3#25', 1473.0]);
});
// test_engine_logic.py: what a beam card offers in its dropdowns
describe('beam card choices', () => {
    const opt = (comb, ast, type = 'both', flags = {}) => ({
        comb, ast, type, excluded_top: false, excluded_bottom: false, excluded: false, ...flags,
    });
    it('ordered lightest first', () => {
        const c = beamCardRebarChoices([opt('3#20', 942), opt('3#12', 339), opt('3#16', 603)], []);
        expect(c.topSupport).toEqual(['3#12', '3#16', '3#20']);
        expect(c.topMid).toEqual(c.topSupport);
        expect(c.bottom).toEqual(c.topSupport);
    });
    it('a layered option only reaches the face it is layered for', () => {
        const c = beamCardRebarChoices([opt('3#16(T1)+2#12(T2)', 829, 'top'), opt('3#16(B1)+2#12(B2)', 829, 'bot')], []);
        expect(c.topSupport).toEqual(['3#16(T1)+2#12(T2)']);
        expect(c.topMid).toEqual(['3#16(T1)+2#12(T2)']);
        expect(c.bottom).toEqual(['3#16(B1)+2#12(B2)']);
    });
    it('an imported layout with no type is still kept to its face', () => {
        const c = beamCardRebarChoices([opt('3#16(B1)+2#12(B2)', 829, 'both')], []);
        expect(c.topSupport).toEqual([]);
        expect(c.topMid).toEqual([]);
        expect(c.bottom).toEqual(['3#16(B1)+2#12(B2)']);
    });
    it('an exclusion hides the option from the face it names', () => {
        const c = beamCardRebarChoices([opt('3#25', 1472, 'both', { excluded_top: true }), opt('3#20', 942, 'both', { excluded_bottom: true }),
            opt('3#16', 603, 'both', { excluded: true }), opt('3#12', 339)], []);
        expect(c.topSupport).toEqual(['3#12', '3#20']);
        expect(c.topMid).toEqual(['3#12', '3#20']);
        expect(c.bottom).toEqual(['3#12', '3#25']);
    });
    it('a stirrup choice carries its leg count', () => {
        const c = beamCardRebarChoices([], [
            { spacing: '#8@150', legs: '2L', area: 670 },
            { spacing: '#8@150', legs: '3L', area: 1005 },
        ]);
        expect(c.stirrups).toEqual(['#8@150 2L', '#8@150 3L']);
    });
    it('every offered choice scores an area', () => {
        const c = beamCardRebarChoices();
        for (const comb of [...c.topSupport, ...c.topMid, ...c.bottom])
            expect(getProvAst(comb)).toBeGreaterThan(0);
        for (const s of c.stirrups)
            expect(getStirrupArea(s)).toBeGreaterThan(0);
    });
    it('a two-bar layout is offered in a span and nowhere else', () => {
        const c = beamCardRebarChoices([opt('2#25', 981, 'mid'), opt('3#25', 1472, 'both')], []);
        expect(c.topSupport).toEqual(['3#25']);
        expect(c.topMid).toEqual(['2#25', '3#25']);
        expect(c.bottom).toEqual(['3#25']);
    });
    it('each field gets the list its station allows', () => {
        const c = beamCardRebarChoices();
        expect(choicesForField(c, 'TopRebar_i')).toBe(c.topSupport);
        expect(choicesForField(c, 'TopRebar_j')).toBe(c.topSupport);
        expect(choicesForField(c, 'TopRebar_mid')).toBe(c.topMid);
        for (const st of ['i', 'mid', 'j']) {
            expect(choicesForField(c, `BotRebar_${st}`)).toBe(c.bottom);
            expect(choicesForField(c, `Stirrup_${st}`)).toBe(c.stirrups);
        }
    });
    it.each(Object.entries(oracle.choices))('cellChoices(%s) matches FPG', (field, want) => {
        expect(cellChoices(field)).toEqual(want);
    });
});
it('a built option sorts by the engine key', () => {
    expect(rebarSortKey({ comb: '3#16(T1)+2#12(T2)', ast: 829, type: 'top' })).toEqual([829, 1, 1, 5]);
    expect(rebarSortKey({ comb: '2#16+1#12', ast: 515, type: 'both' })).toEqual([515, 0, 1, 3]);
});
describe('pyRound is Python round()', () => {
    it.each([
        [0.125, 2, 0.12], [0.375, 2, 0.38], [2.5, 0, 2], [3.5, 0, 4], [-2.5, 0, -2],
        [1.005, 2, 1.0], [2.675, 2, 2.67], [1.3333333, 2, 1.33], [-0.002, 2, -0],
    ])('round(%s, %s) = %s', (x, n, want) => {
        expect(Object.is(pyRound(x, n), want)).toBe(true);
    });
});
describe('oracle parity with FPG rebar.py', () => {
    it.each(oracle.combo)('combo $s', (o) => {
        expect(getProvAst(o.s)).toBe(o.prov);
        expect(getBaseDia(o.s)).toBe(o.base);
        expect(countTotalBars(o.s)).toBe(o.bars);
        const [l1, l2] = getLayerDias(o.s);
        expect([...l1].sort((a, b) => a - b)).toEqual(o.l1);
        expect([...l2].sort((a, b) => a - b)).toEqual(o.l2);
        expect(getLayer1BarCount(o.s)).toBe(o.l1n);
        expect(meetsRule8(o.s)).toBe(o.r8);
        expect(isT1MixedDia(o.s)).toBe(o.mixed);
        expect(isFourBarOption(o.s)).toBe(o.four);
        expect(getMaxBarDiaInComb(o.s)).toBe(o.maxd);
        expect(RebarCombo.parse(o.s).area).toBe(o.area);
    });
    it.each(oracle.stirrup)('stirrup $s', (o) => {
        expect(getStirrupArea(o.s)).toBe(o.area);
        expect(getStirrupDia(o.s)).toBe(o.dia);
        expect(getStirrupLegs(o.s)).toBe(o.legs);
        expect(getStirrupSpacing(o.s)).toBe(o.sp);
    });
    it('selectLongitudinalRebar', () => {
        for (const { a, r } of oracle.long) {
            const [q, t, md, mx] = a;
            expect([a, selectLongitudinalRebar(q, t, md, mx)]).toEqual([a, r]);
        }
    });
    it('selectLongitudinalRebarConstrained', () => {
        for (const { a, r } of oracle.longc) {
            const [q, t, td, md, mx] = a;
            expect([a, selectLongitudinalRebarConstrained(q, t, td, md, mx)]).toEqual([a, r]);
        }
    });
    it('selectStirrup / constrained / v2', () => {
        for (const { a, r } of oracle.stir) {
            const [q, md, a75] = a;
            expect([a, selectStirrup(q, md, a75)]).toEqual([a, r]);
        }
        for (const { a, r } of oracle.stirc) {
            const [q, d, md, a75] = a;
            expect([a, selectStirrupConstrained(q, d, md, a75)]).toEqual([a, r]);
        }
        for (const { a, r } of oracle.stirc2) {
            const [q, d, l, md, a75] = a;
            expect([a, selectStirrupConstrainedV2(q, d, l, md, a75)]).toEqual([a, r]);
        }
    });
    it('getAllowedMiddleOptions', () => {
        for (const { s, r } of oracle.mid)
            expect([s, getAllowedMiddleOptions(s)]).toEqual([s, r]);
    });
    it('getAllowedMiddleOptionsBilateral', () => {
        for (const { l, r, out } of oracle.bi)
            expect([l, r, getAllowedMiddleOptionsBilateral(l, r)]).toEqual([l, r, out]);
    });
    it('choosePreferredMiddleOption (and its in-place sort of candidates)', () => {
        for (const p of oracle.pref) {
            const allowed = getAllowedMiddleOptionsBilateral(p.l, p.r).map((x) => x.replace(/ /g, ''));
            const cands = DEFAULT_REBAR_OPTIONS.filter((o) => allowed.includes(o.comb.replace(/ /g, '')));
            const best = choosePreferredMiddleOption(p.l, p.r, cands, p.n3, p.ma);
            expect([p.l, p.r, p.n3, p.ma, best?.comb ?? null, cands.map((o) => o.comb)])
                .toEqual([p.l, p.r, p.n3, p.ma, p.best, p.after]);
        }
    });
    it.each(oracle.orient)('beamOrientation($dx, $dy)', ({ dx, dy, r }) => {
        expect(beamOrientation(dx, dy)).toBe(r);
    });
    it('getColumnDimParallelToBeam', () => {
        for (const { c, o, r } of oracle.coldim) {
            expect([c, o, getColumnDimParallelToBeam(c, o)]).toEqual([c, o, r]);
        }
    });
});
