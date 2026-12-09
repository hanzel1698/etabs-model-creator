# Beam Design Module Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Beam Design mode in ETABS Model Creator (EMC) that designs beam rebar with Framing Plan Generator's (FPG) rules, ported to TypeScript, and shows the selected beams' rebar in an editable bottom panel.

**Architecture:** FPG exports parity fixtures (inputs + outputs of its engine). EMC gets a pure-TS engine in `web/src/beam/engine/` that must reproduce those fixtures exactly, an adapter from the EMC model to the engine's input, a bridge route that reads required steel from ETABS keyed by GUID, a `beamDesign` block in the model, a store mode like stair, and a bottom drawer like `LogPanel`.

**Tech Stack:** React 18 + TypeScript + zustand + vitest (EMC `web/`); Python 3 + comtypes (EMC `bridge/`, FPG); pytest (FPG).

**Spec:** `docs/superpowers/specs/2026-12-08-beam-design-module-design.md` (EMC repo).

**Repos:** FPG = `E:\Created Programs\Framing Plan Generator` (branch `parity-fixtures`). EMC = `E:\Created Programs\ETABS Model Creator` (branch `beam-design`). Both start on clean `main`.

## Global Constraints

- No new npm or pip dependencies.
- `web/src/beam/engine/*` imports nothing from React, the store or the DOM (pure functions; like `bath/engine`).
- The engine reproduces FPG at commit `277c94e` — the **code**, not the README: Rule 12 allows 100% overdesign (`HARMONIZE_MAX_OVERDESIGN_RATIO = 2.0`); Rule 8 counts the outer layer (T1) only.
- Any bar difference against the fixtures is a failure. No tolerance on strings; areas compare with `toBeCloseTo(x, 6)`.
- Engine data shape = FPG's: results keyed by frame name with `Type, Xi, Yi, Zi, Xj, Yj, Zj, Width, Depth, Shape, Angle, TopArea_i|mid|j, BotArea_*, ShearArea_*` in → `TopRebar_*, BotRebar_*, TopRebarArea_*, BotRebarArea_*, Stirrup_*, ShearArea_*_prov, MaxAllowedDia*, AnchorageReviewFlag, AnchorageReviewNotes` out. Coordinates in **m**, Width/Depth in **mm**, areas in **mm²** (shear mm²/m).
- ETABS table names, exact: `Concrete Beam Flexure Envelope - IS 456`, `Concrete Beam Shear Envelope - IS 456` (plain hyphen).
- Out of scope (v1): notation/marks merging (`auto_merge_pass`), custom notations, Excel, framing-plan PDF/DXF.
- Beam design mode makes the building model read-only, the same way stair mode does (`commit` guard, `web/src/model/store.ts:271`).
- Settings live in the model (`Model.beamDesign.settings`), never a user-home file.

## Review Focus

1. **Selected beam has no ETABS demand** (never pushed, not designed, or fetched before it existed) → its card says "No design data — fetch from ETABS" and other cards still render. Test in Task 6 and Task 9.
2. **Geometry changed after fetch** (beam moved, section changed, column deleted) → panel shows the stale banner; designed values still computed from current geometry. Test in Task 7.
3. **Override no longer valid** (bar excluded later, or re-fetch makes it under-designed) → the override stays, is shown marked, and Accept reports the rule failure instead of dropping it. Test in Task 8.
4. **Selection mixes beams from several stories and non-beams** → only beams get cards, each designed within its own story's chains. Test in Task 6.
5. **Bridge rows whose GUID is not in the app model** (ETABS-only beams) → ignored and counted in the fetch warning; never written into `demand`. Test in Task 5.

---

### Task 1: FPG parity fixture export

**Files:**
- Create: `tools/export_parity_fixtures.py` (FPG)
- Create: `test_parity_fixtures.py` (FPG)
- Output: `golden/parity_fixtures.json` (FPG)

**Interfaces:**
- Produces: `parity_fixtures.json` = `{"rebar_options": [...REBAR_OPTIONS], "stirrup_options": [...STIRRUP_OPTIONS], "cases": {name: {"settings": {"enforce_20d_rule", "min_diff_longitudinal", "min_diff_stirrups", "excluded": [names]}, "frames": [frame dicts], "results_in": {name: input dict}, "chains": {chain_name: [frame names]}, "results_out": {beam name: {OUT_FIELDS}}, "checks": {chain_name: [[label, [warnings]]]}}}}`.
- `OUT_FIELDS` = `REBAR_FIELDS` from `test_golden_floor.py:28` + `ShearArea_i_prov, ShearArea_mid_prov, ShearArea_j_prov, MaxAllowedDia_i, MaxAllowedDia_j, AnchorageReviewNotes`.

- [ ] **Step 1: Write the failing test** `test_parity_fixtures_are_current`: imports `tools.export_parity_fixtures.build()`, json round-trips it, asserts equal to `golden/parity_fixtures.json`; `UPDATE_GOLDEN=1` rewrites it (same pattern as `test_golden_floor.py:123-133`). Second test `test_parity_cases_cover`: asserts case names include `20d_on`, `20d_off`, `20d_on_lowered_beam`, `checks_after_override`, and each listed in step 3.
- [ ] **Step 2: Run** `python -m pytest test_parity_fixtures.py -q` → FAIL (module missing).
- [ ] **Step 3: Implement `build() -> dict`** in `tools/export_parity_fixtures.py`.
  - Reuse `synthetic_floor()` from `test_golden_floor.py` for the three golden cases (same `excluded=("21",)` for the lowered one).
  - Add small hand-built cases lifted from `test_engine_logic.py` fixtures that hit: Rule 8 (3L stirrups), Rule 12 harmonize, Rule 13 bottom DP across 3+ spans, 20d relaxation with `AnchorageReviewFlag`, a circular column, a secondary beam with no columns. Name them `rule8_3l`, `rule12_harmonize`, `rule13_continuity`, `relax_20d`, `circular_column`, `secondary_only`.
  - Per case: deep-copy inputs, `group_collinear_beams(frames)`, `apply_rebar_mapping(results, excluded, chains, min_diff_l, min_diff_s, enforce_20d)`, then `check_beam_line` on every chain via a minimal `AppState` (`custom_beam_notations={}`).
  - Case `checks_after_override`: take `20d_on`, after mapping set one beam's `TopRebar_mid` to a combo that breaks Rule 9 and one `Stirrup_i` to `#8@150 2L`, then run checks — this fixes re-check parity for edited cells.
  - Neutralise `~/.etabs_rebar_exclusions.json`: build catalogues with `load_rebar_options()` while `rebar_exclusions_path` is patched to a non-existent path; dump that list.
  - Chains dump frame **names** only. Sets → sorted lists.
- [ ] **Step 4: Run** `UPDATE_GOLDEN=1 python -m pytest test_parity_fixtures.py -q` then `python -m pytest -q` → all green (≈1,100 tests).
- [ ] **Step 5: Commit** (FPG, branch `parity-fixtures`): `git add tools/export_parity_fixtures.py test_parity_fixtures.py golden/parity_fixtures.json && git commit -m "Export rebar-engine parity fixtures for the ETABS Model Creator port"`.

### Task 2: Rebar catalogue, parsing and selectors (`rebar.ts`)

**Files:**
- Create: `web/src/beam/engine/rebar.ts`, `web/src/beam/engine/rebar.test.ts`
- Copy: FPG `golden/parity_fixtures.json` → `web/src/beam/engine/fixtures/parity.json`

**Interfaces:**
- Produces:
  - `type RebarOption = { comb: string; ast: number; type: 'mid'|'both'|string; excluded?: boolean; excluded_top?: boolean; excluded_bottom?: boolean }`; `type StirrupOption` = FPG's `STIRRUP_OPTIONS` entry shape.
  - `DEFAULT_REBAR_OPTIONS: RebarOption[]`, `STIRRUP_OPTIONS: StirrupOption[]`.
  - `class RebarCombo { static parse(s: string): RebarCombo }` mirroring FPG `RebarCombo` (rebar.py:229).
  - `getProvAst(comb: string): number`, `getStirrupArea(s: string): number`, `getBaseDia`, `countTotalBars`, `getLayerDias`, `getLayer1BarCount`, `meetsRule8`, `isT1MixedDia`, `isFourBarOption`, `getMaxBarDiaInComb`, `beamOrientation(dx, dy, tol = 0.15)`, `getColumnDimParallelToBeam(col, orient)`, `getStirrupDia|Legs|Spacing`.
  - `selectLongitudinalRebar(req, isTop = true, minDiff = 0, maxDia = 999, cat = DEFAULT_REBAR_OPTIONS): string` and `selectLongitudinalRebarConstrained(req, isTop, targetDia, minDiff, maxDia, cat)`; `selectStirrup(req, minDiff = 0, allow75 = true)`, `selectStirrupConstrained`, `selectStirrupConstrainedV2`; `getAllowedMiddleOptions(support, cat)`, `getAllowedMiddleOptionsBilateral(l, r, cat)`, `choosePreferredMiddleOption(l, r, candidates, needs3 = false, midArea = 0)`; `cellChoices(field: string, cat): string[]` ← `beam_card_rebar_choices` + `choices_for_field` (rebar.py:625/679).
  - Every function that reads FPG's global `REBAR_OPTIONS` takes `cat` as its last parameter, defaulting to `DEFAULT_REBAR_OPTIONS`.

- [ ] **Step 1: Write failing tests:** `catalogue matches FPG` (`DEFAULT_REBAR_OPTIONS` deep-equals `parity.rebar_options` minus exclusion keys; `STIRRUP_OPTIONS` equals `parity.stirrup_options`); port `test_rebar_combo.py` cases as `it.each`; port the selector unit cases from `test_engine_logic.py` (search for `select_longitudinal_rebar`, `select_stirrup`, `get_allowed_middle_options`, `choose_preferred_middle_option`, `meets_rule_8`) with their exact inputs and expected strings.
- [ ] **Step 2: Run** `npm --prefix web test -- beam/engine/rebar` → FAIL.
- [ ] **Step 3: Implement** by porting `framing/rebar.py:221-1125` function by function, same order, same names in camelCase. Python `round()` is banker's rounding — use a `pyRound` helper wherever FPG calls `round`. Sort keys must reproduce Python's stable tuple sort (`rebar_sort_key`, rebar.py:393). Skip UI-only helpers (`column_sketch`, `regen_*`, custom-form parsing).
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** (EMC, branch `beam-design`): `git add web/src/beam && git commit -m "Beam design: port the rebar catalogue and selectors from Framing Plan Generator"`.

### Task 3: Beam lines (`chains.ts`)

**Files:** Create `web/src/beam/engine/chains.ts`, `web/src/beam/engine/chains.test.ts`.

**Interfaces:**
- Consumes: `Frame` type (below).
- Produces: `type Frame = { Name: string; Label?: string; Type: 'Beam'|'Column'; Xi: number; Yi: number; Zi: number; Xj: number; Yj: number; Zj: number; Angle?: number; Story_i?: number; Story_j?: number }`; `groupCollinearBeams(frames: Frame[]): Record<string, Frame[]>` (chain names exactly as FPG `_generate_chain_name`, insertion order preserved).

- [ ] **Step 1: Failing test** `chains match FPG for every case`: for each case, `Object.fromEntries(Object.entries(groupCollinearBeams(c.frames)).map(([k, v]) => [k, v.map(f => f.Name)]))` equals `c.chains`, including key order (`Object.keys` equal).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** port of `framing/etabs_api.py:823-950` (tolerances 0.15 / 0.6 / 0.3 m; stepped and sloped beams standalone; Python float formatting in names via a `pyFmt2` helper for `:.2f`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `"Beam design: port beam-line grouping"`.

### Task 4: Detailing and re-check (`detailing.ts`, `checking.ts`)

**Files:** Create `web/src/beam/engine/detailing.ts`, `checking.ts`, `detailing.test.ts`, `checking.test.ts`.

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces:
  - `type Results = Record<string, Record<string, any>>`.
  - `applyRebarMapping(results: Results, opts: { excluded?: Set<string>; chains?: Record<string, Frame[]>; minDiffLongitudinal?: number; minDiffStirrups?: number; enforce20d?: boolean; cat?: RebarOption[] }): void` — mutates `results` in place, FPG pass order (detailing.py:59).
  - `beamLineElements(chain: Frame[], floorColumns: Frame[]): Frame[]`.
  - `checkBeamLine(s: { chains: Record<string, Frame[]>; results: Results; frames: Frame[]; excluded: Set<string> }, lineName: string): [string, string[]][]` — FPG `check_beam_line` without the custom-notation branch; warning strings byte-identical.

- [ ] **Step 1: Failing tests:** `detailing matches FPG` — for each case, deep-copy `results_in`, rebuild chains with `groupCollinearBeams`, run `applyRebarMapping` with the case settings, then for every beam in `results_out` compare every `OUT_FIELDS` key (strings `toBe`, numbers `toBeCloseTo(x, 6)`, notes `toEqual`). `checks match FPG` — same, plus for `checks_after_override` apply the two edits named in Task 1 before checking; each chain's result equals `c.checks[chain]`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** by porting `framing/detailing.py` (all private passes as module functions, same names camelCased) and `framing/checking.py:7-396`. Drop `print`s. Python `set` iteration order matters where FPG iterates a set — check each and sort where FPG's result is order-independent; where it is not, mirror insertion order with `Set`.
- [ ] **Step 4: Run** `npm --prefix web test -- beam/engine` → PASS (all cases).
- [ ] **Step 5: Commit** `"Beam design: port coordinated detailing and line checks; parity with FPG fixtures"`.

### Task 5: Bridge route for design demand

**Files:**
- Modify: `bridge/bridge.py` (new `do_beam_design`, route in `do_GET` at :1373)
- Create: `bridge/test_beam_design.py`
- Modify: `web/src/etabs/bridgeClient.ts` (`bridge.beamDesign`)

**Interfaces:**
- Produces:
  - Python `demand_from_tables(flex_rows: list[dict], shear_rows: list[dict], name_to_guid: dict[str, str]) -> tuple[dict[str, dict], list[str]]` — pure; envelope per beam at i / mid / j exactly as FPG `get_concrete_design_results` picks stations; returns `({guid: {TopArea_i…ShearArea_j}}, warnings)`.
  - `GET /beam-design?guids=a,b,…` → `{ demand: Record<guid, Demand>, warnings: string[], designRan: boolean }`. Sets units with `SetPresentUnits(6)`, runs `DesignConcrete.StartDesign()` only when `GetSummaryResultsBeam` shows no results (FPG etabs_grid_query.py:197-215), reads both tables via `read_table` (:150), falls back to `GetSummaryResultsBeam` per beam (FPG :610). GUIDs not in the app's list are skipped and counted: warning `"N ETABS beams are not in this model and were skipped"`.
  - TS `type Demand = { TopArea_i: number; TopArea_mid: number; TopArea_j: number; BotArea_i: number; BotArea_mid: number; BotArea_j: number; ShearArea_i: number; ShearArea_mid: number; ShearArea_j: number }`; `bridge.beamDesign(guids: string[]) => Promise<{ demand: Record<string, Demand>; warnings: string[]; designRan: boolean }>` (POST body `{guids}` if the list makes the URL too long — use POST `/beam-design`).

- [ ] **Step 1: Failing tests** (`python -m unittest bridge/test_beam_design.py`): `test_envelope_stations` (rows for one beam at stations 0, 1.5, 3.0 → i/mid/j picked like FPG); `test_unknown_guid_skipped` (row for a name missing from `name_to_guid` → not in demand, warning text exact); `test_missing_shear_warns` (flexure only → shear zeros + a warning).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `demand_from_tables` by lifting the table-parsing part of FPG `get_concrete_design_results` (etabs_grid_query.py:191-~400 the envelope pick, units mm² as FPG produces). `do_beam_design(body)` wires COM → `demand_from_tables`; name→GUID via `FrameObj.GetGUID` like `guid_map` (:899). Add the POST route.
- [ ] **Step 4: Run** unit tests → PASS. Live check is in Task 10.
- [ ] **Step 5: Commit** `"Bridge: read concrete beam design demand from ETABS, keyed by GUID"`.

### Task 6: Model → engine adapter and designed rebar

**Files:** Create `web/src/beam/design.ts`, `web/src/beam/design.test.ts`. Modify `web/src/model/types.ts`.

**Interfaces:**
- Consumes: engine (Tasks 2–4), `Demand` (Task 5), `Model`, `Beam`, `Column`, `FrameSection`, `storyElevations` (existing).
- Produces:
  - In `types.ts`: `interface BeamDesignSettings { enforce20d: boolean; minDiffLongitudinal: number; minDiffStirrups: number; excludedCombs: Record<string, { top?: boolean; bottom?: boolean }> }`; `interface BeamDesign { settings: BeamDesignSettings; demand: Record<string, Demand>; overrides: Record<string, Partial<Record<RebarField, string>>>; lowered: string[]; fetchedAt?: string; geomHash?: string; warnings?: string[] }`; `Model.beamDesign?: BeamDesign`; `type RebarField = 'TopRebar_i'|'TopRebar_mid'|'TopRebar_j'|'BotRebar_i'|'BotRebar_mid'|'BotRebar_j'|'Stirrup_i'|'Stirrup_mid'|'Stirrup_j'`. `DEFAULT_BEAM_DESIGN_SETTINGS = { enforce20d: true, minDiffLongitudinal: 0, minDiffStirrups: 0, excludedCombs: {} }`.
  - In `design.ts`: `storyInput(model: Model, story: string): { frames: Frame[]; results: Results }` (beams + columns of that story; `Name` = element id; Z = story elevation + `dz`, in m; results carry section `Width`=t2, `Depth`=t3 (mm), `Shape`, `Angle`, plus beam `demand`); `designStory(model: Model, story: string): StoryDesign` where `StoryDesign = { results: Results; chains: Record<string, Frame[]>; chainOf: Record<string, string>; noData: Set<string> }` — runs `applyRebarMapping` on designed values, then applies `overrides` (and recomputes provided areas for overridden cells); `designFor(model, beamIds: string[]): Map<string, StoryDesign>` (one design per story touched); `geomHash(model): string` over beams, columns and frame sections.
  - Beams without `demand` get zero demand marked in `noData`; they do not stop the rest of the line.

- [ ] **Step 1: Failing tests:** `storyInput converts units` (beam at story elev 3200 mm, dz -600 → Zi = 2.6); `designStory reproduces a parity case` (build a tiny `Model` equivalent to `rule13_continuity`, compare rebar to fixture); `beam without demand is in noData and others still designed` (Review Focus 1); `designFor splits by story and ignores non-beams` (selection = 2 beams on 1F, 1 on 2F, 1 column → 2 story designs, 3 beams; Review Focus 4); `override wins and provided area follows` (override `TopRebar_mid: '3#20'` → `TopRebarArea_mid` = 942.0 approx).
- [ ] **Step 2: Run** `npm --prefix web test -- beam/design` → FAIL.
- [ ] **Step 3: Implement.** Use `cat` from settings exclusions (copy of `DEFAULT_REBAR_OPTIONS` with `excluded_*` set). `lowered` is FPG's `excluded_lower_depth_beams`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `"Beam design: adapt the model to the engine and design per story"`.

### Task 7: Store mode, persistence, staleness

**Files:** Modify `web/src/model/store.ts`, `web/src/model/persist.ts` (or wherever `upgradeZones` lives: load-time defaults). Create `web/src/beam/store.test.ts`.

**Interfaces:**
- Produces on the store: `beamDesignOpen: boolean`, `enterBeamDesign(): void` (exits stair/checking, `tool: 'select'`), `exitBeamDesign(): void`, `setBeamDesign(fn: (b: BeamDesign) => BeamDesign): void` (commits with `{ main: true }` so it passes the read-only guard), `isBeamDesignStale(model): boolean` (exported helper: `!!b.geomHash && b.geomHash !== geomHash(model)`).
- `commit` guard: while `beamDesignOpen`, any change to keys other than `beamDesign` is refused with toast `'The building model is read-only in beam design. Use “Back to model” to edit it.'`
- Loading a model without `beamDesign` leaves it undefined; readers use `model.beamDesign ?? emptyBeamDesign()`.

- [ ] **Step 1: Failing tests:** `enter/exit toggles mode and clears selection`; `geometry edits refused in beam design mode`; `setBeamDesign stores overrides and survives save→load` (round-trip through the persist serialiser); `stale after moving a beam` (Review Focus 2: set `geomHash`, move a beam with mode off, `isBeamDesignStale` true).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** alongside the stair slice (`store.ts:186-191, 428-445`).
- [ ] **Step 4: Run** → PASS; `npm --prefix web test` all green.
- [ ] **Step 5: Commit** `"Beam design: store mode, saved design data, stale detection"`.

### Task 8: Overrides and Accept re-check

**Files:** Create `web/src/beam/edits.ts`, `web/src/beam/edits.test.ts`.

**Interfaces:**
- Consumes: `designStory`, `checkBeamLine`, `cellChoices`.
- Produces: `setOverride(b: BeamDesign, beamId: string, field: RebarField, value: string | null): BeamDesign` (null = reset to designed); `recheck(model: Model, beamIds: string[]): Record<string, string[]>` — runs `checkBeamLine` over every chain containing those beams and returns warnings per beam id; `choicesFor(field: RebarField, settings): string[]`.

- [ ] **Step 1: Failing tests:** `reset removes the override key`; `recheck flags a broken Rule 9` (override top-mid with a different base dia → warning starting `• [Rule 9]`); `override of an excluded bar is kept and flagged` (Review Focus 3: exclude `3#25` after overriding to it → override still present, `choicesFor` still includes current value, recheck reports it); `clean line returns no warnings`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `"Beam design: overrides and line re-check"`.

### Task 9: Bottom panel, menu and mode strip

**Files:**
- Create: `web/src/ui/BeamDesignPanel.tsx`, `web/src/ui/BeamDesignPanel.test.tsx` only if the repo already tests components (otherwise logic stays covered by Tasks 6–8 and this task is verified live).
- Modify: `web/src/App.tsx` (render `<BeamDesignPanel/>` next to `<LogPanel/>` at :198; mode strip like stair at :184), `web/src/ui/MenuBar.tsx` (item "Beam design" with `checked: beamDesignOpen`, disabled in stair), `web/src/styles.css` (`.beam-panel` based on `.log-panel` at :1187, user-resizable height via a top drag handle, default 38%).

**Interfaces:**
- Consumes: store (Task 7), `designFor` (Task 6), `setOverride`, `recheck`, `choicesFor` (Task 8), `bridge.beamDesign` (Task 5).
- Behaviour:
  - Header: **Fetch from ETABS** (calls `bridge.beamDesign(all beam ids)`, then `setBeamDesign` with demand, `fetchedAt`, `geomHash`, warnings; toast count), **Settings** (20d checkbox, min-diff inputs, bar exclusion checkboxes top/bottom), **Accept** (runs `recheck` for selected beams, shows warnings), **✕** (exitBeamDesign). Stale banner when `isBeamDesignStale`.
  - Body: one card per selected beam (`useApp(s => s.selection)` ∩ beams), ordered as selected. Card: name, section, story, chain name; 3×3 grid rows Top/Bot/Stirrup × L/M/R, each a `<select>` from `choicesFor`; under each, `req / prov` mm² (shear: mm²/m); overridden cells styled `.overridden` with a ↺ reset; "Cast lower" checkbox toggling `lowered`; anchorage flag and notes; warnings list from last Accept.
  - Empty selection: hint "Select beams on the plan". Beam with no demand: "No design data — fetch from ETABS" (Review Focus 1).
  - Key handling copied from `LogPanel` (stop propagation so plan shortcuts don't fire while typing).

- [ ] **Step 1:** Implement the panel and wiring.
- [ ] **Step 2: Run** `npm --prefix web test` and `npx --prefix web tsc --noEmit -p web` → green.
- [ ] **Step 3: Verify in the browser** (`.claude/launch.json`, port 15173) with a saved model that has `beamDesign.demand` (load a test model or inject via fetch): enter mode, select 2 beams → 2 cards; change a cell → marked; Accept → warnings; ✕ → back to model; save/reload keeps overrides.
- [ ] **Step 4: Commit** `"Beam design: bottom panel, menu item and mode strip"`.

### Task 10: Live check against FPG

- [ ] **Step 1:** ETABS open on a designed model that EMC imported/pushed. Start bridge (`python bridge/bridge.py`) and EMC. Enter Beam design → Fetch.
- [ ] **Step 2:** Run FPG on the same model/floor. For the GF trigger beams (see ETABS live-verification memory) and one full beam line, compare every L/M/R top/bottom/stirrup string. Expected: identical. Any difference → reproduce as a new fixture case in Task 1's script, fix the port.
- [ ] **Step 3:** `python -m pytest -q` (FPG) and `npm --prefix web test` (EMC) green; push both branches and open PRs only when you ask.
