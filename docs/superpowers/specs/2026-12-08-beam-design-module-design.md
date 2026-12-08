# Beam Design module in ETABS Model Creator — design

## Context
ETABS Model Creator (EMC, `E:\Created Programs\ETABS Model Creator`, React/TS + Python ETABS bridge) will eventually replace Framing Plan Generator (FPG, this repo, Python/Qt). The core value of FPG is its rebar selection rules (`framing/rebar.py` 1,125 lines + `framing/detailing.py` 1,053 lines + checks in `framing/checking.py`). This first step brings those rules into EMC as a Beam Design module, built like the STAIR module, with a **bottom panel** that shows the selected beams' rebar instead of FPG's detailing line view.

## Decisions (yours)
- EMC replaces FPG over time → the rules move into EMC for good.
- **Approach A: port the rules to TypeScript** (like `bath/engine` was ported). Bridge only reads ETABS design data.
- Panel shows **only the selected beams** (each still designed as part of its beam line).
- Cells are **editable with re-check**: overrides saved in the model; Accept re-runs the line checks.

## Approaches considered
- **A. TS port (picked)** — one home for the rules, works without the bridge once data is fetched, vitest parity against FPG. Largest upfront job.
- B. Run Python rules in the bridge — cheapest now, but every edit/re-check needs the bridge and future schedules/drawings would depend on Python.
- C. B now, A later — pays for the migration twice.

## Goals / non-goals
- Goals: identical bars to FPG for the same input (proved by parity fixtures); fetch required As from ETABS; bottom panel with L/M/R × Top/Bot/Stirrup per selected beam, Ast req vs prov, overrides, warnings.
- Non-goals (v1): notation/marks merging (`auto_merge_pass`), Excel schedule, framing-plan PDF/DXF, custom notations. Later steps toward retiring FPG.
- Anti-goal: a port that "mostly" matches — any bar difference vs FPG on the fixtures is a failure.

## Design

### 1. Engine port — `web/src/beam/engine/` (pure TS, no React)
- `rebar.ts` ← `framing/rebar.py` (catalogue `REBAR_OPTIONS`/`STIRRUP_OPTIONS`, `RebarCombo.parse`, select/constrained selectors, middle-option helpers, `meets_rule_8`).
- `detailing.ts` ← `framing/detailing.py` (`applyRebarMapping` with the same pass order: init top → coordinate top → harmonize L1 → init bottom → bottom continuity DP → stirrups → 20d audit).
- `chains.ts` ← `group_collinear_beams` + `_generate_chain_name` (`framing/etabs_api.py:823/930`), tolerances unchanged (0.15 m / 0.6 m / 0.3 m).
- `checking.ts` ← `beam_line_elements` + `check_beam_line` (`framing/checking.py:49/83`) for re-check after edits.
- Keep the Python data shape (results dict keyed by frame name with `TopArea_i…`, `TopRebar_i…`) inside the engine so the port is line-for-line checkable; an adapter maps EMC `Beam`/`Column`/`FrameSection`/`Story` (mm, absolute elevations) into it (m, kN-m units as FPG uses).
- Bar exclusions (FPG's `~/.etabs_rebar_exclusions.json`) and `min_diff_longitudinal`, `min_diff_stirrups`, `enforce_20d_rule` become per-model beam-design settings.
- Rules follow the **code**, not the README, where they disagree (Rule 12 = 100% overdesign allowed; Rule 8 counts T1 only — per your 2026-12-04 decision).

### 2. Parity fixtures (the safety net)
- New script in FPG: `tools/export_parity_fixtures.py` — builds the synthetic floor from `test_golden_floor.py` (3 cases: 20d on/off/lowered beam) plus a set of `test_engine_logic.py`-style edge cases, runs `group_collinear_beams` + `apply_rebar_mapping` directly, and writes **inputs + outputs** to JSON (`REBAR_FIELDS` list from `test_golden_floor.py:28`, plus `ShearArea_*_prov`, `AnchorageReviewNotes`, chains, check warnings).
- Copied into EMC `web/src/beam/engine/fixtures/`; `detailing.test.ts` asserts exact equality. Port rule-level unit tests from `test_engine_logic.py` / `test_rebar_combo.py` as needed for debugging.
- Re-run the export whenever FPG rules change while both apps live.

### 3. Bridge route — `bridge/bridge.py`
- `GET /beam-design?story=…` (or all): ensures design has run, reads "Concrete Beam Flexure Envelope – IS 456" and "Concrete Beam Shear Envelope – IS 456" via existing `read_table` (:150), with `DesignConcrete.GetSummaryResultsBeam` fallback — logic lifted from FPG `etabs_grid_query.py:get_concrete_design_results` (:191/:610).
- Returns rows keyed by **GUID** (map unique name → GUID with `FrameObj.GetGUID`, same as the `guid_map` at :899) with TopArea/BotArea/ShearArea at i/mid/j, plus warnings (missing data, design not run).
- Client call in `web/src/etabs/bridgeClient.ts`.

### 4. Model + store
- `Model.beamDesign?: { settings, demand: Record<beamId, {TopArea_i…ShearArea_j}>, overrides: Record<beamId, Partial<rebar fields>>, fetchedAt, geomHash }` in `model/types.ts`; persisted with the model (`model/persist.ts` migration default).
- Store slice like stair (`model/store.ts:186-191, 428-445`): `beamDesignOpen`, `enterBeamDesign`, `exitBeamDesign`. Designed rebar is a **derived selector** (chains + engine over demand, then overrides applied) — memoised, never stored.
- Stale detection: if beams/sections/columns changed since fetch (`geomHash`), the panel says "Design data out of date — fetch again" (my call).

### 5. UI
- Menu: "Beam design" item in `ui/MenuBar.tsx` toggles the mode; status strip "Beam design … Back to model" like stair (`App.tsx:184`). Building stays editable? **My call: read-only while the mode is on**, same as stair (`commit` guard, `store.ts:271`), so fetched demand stays valid.
- `ui/BeamDesignPanel.tsx`: bottom drawer in `.main` following `LogPanel` (`ui/LogPanel.tsx`, `.log-panel` css at `styles.css:1187`), resizable height, shown while the mode is on.
  - Header: Fetch from ETABS, settings (20d rule, bar exclusions), Accept, ✕.
  - One card per **selected beam** (`useApp(s => s.selection)` filtered to beams): name, section, chain name, a 3×3 grid (Top/Bot/Stirrup × L/M/R) of `<select>`s from the engine's allowed options, Ast req / prov under each, anchorage flag; overridden cells marked, with "reset to designed".
  - Accept → `checking.ts` over the affected lines → warnings listed per card; failures stay visible.
- Plan: selected beams highlight as today; optional small `BeamDesignLayer` tint for beams with warnings/no data (my call, cheap).

## Order of work
1. FPG: parity export script + fixtures.
2. EMC: engine port (rebar → chains → detailing → checking) until fixtures pass.
3. Bridge route + client.
4. Model/store slice + persistence.
5. Bottom panel + menu/mode + overrides + re-check.

## Calls I made (check these)
- Engine keeps FPG's internal data shape behind an adapter (for verifiable porting).
- Beam design mode makes the building read-only, like stair.
- Settings/exclusions are per-model, not a user-home file.
- Stale-data warning via geometry hash.

## Verification
- `python tools/export_parity_fixtures.py` in FPG; `python -m pytest -q` still green there.
- `npm --prefix web test` in EMC: fixture parity tests pass exactly; existing ~35 suites green; `npx tsc` clean.
- Live: start EMC (`.claude/launch.json`, port 15173) + bridge with ETABS open on a designed model; Fetch, select beams on GF (the known trigger beams from the ETABS live-verification memory), compare panel bars against FPG's detailing view for the same beams; edit a cell, Accept, see warnings; save/reload keeps overrides.
