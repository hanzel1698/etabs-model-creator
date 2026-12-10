# Implementation Plan: Beam Design menu + Framing Plan & Beam Schedule

## Overview
EMC already has FPG's rebar engine (`beam/engine/rebar.ts`, `detailing.ts`, `chains.ts`, `checking.ts`), and parity fixtures cover it. This plan adds:
1. **A top-level Beam Design menu.** The `Beam design` toggle moves there from the **ETABS** menu.
2. **Beam Design → Generate Framing Plan & Beam Schedule.** One dialog that:
   - lets you pick stories
   - sets the notation prefix and merge thresholds
   - shows the beam schedule table
   - exports the **framing plan PDF** and the **beam schedule Excel**
3. **Custom notations**, ported from FPG. These are user-named beam definitions, assigned to beams, that override the automatic naming and rebar.

## Decisions (your answers, 2026-12-09)
- **One dialog**, not a submenu. **No DXF.** Outputs are the PDF and the Excel file only.
- **Excel uses `exceljs`.** It writes styled `.xlsx` files with the same sheets as FPG.
- **Manual merges (`merge.py`) are not ported.** EMC's per-beam overrides already cover them.
- **Custom notations are ported.**
- **Stories are picked in the dialog.** A checklist, with all stories ticked by default.

## What gets ported (FPG source → EMC target)
| FPG | EMC target |
|---|---|
| `framing/notations.py`: `auto_merge_pass`, `notation_display_sort_key`, `compute_notation_anchorage_flags` | `beam/engine/notations.ts` |
| `framing/viewmodel.py`: `renumber_notations_sequentially`, `build_schedule_rows` | `beam/engine/notations.ts`, `beam/schedule.ts` |
| `framing/util.py`: `analyze_beam_similarity` | `beam/engine/notations.ts` |
| `framing/notations.py`: the custom part (`make_blank_custom_definition`, `custom_definition_from_results`, `assign_custom_notation_to_beam`, `custom_definition_design_key`, `_apply_custom_notation_overrides`, `count_beams_using_custom`) | `beam/engine/notations.ts` + `beam/custom.ts` |
| `framing_view_custom_beams.py` (Custom Beams manager) | `ui/CustomBeamsDialog.tsx` |
| `framing/drawing.py`: `generate_framing_plan_pdf` | `beam/framingPlan.ts` (on top of `export/sheets.ts` and `export/pdf.ts`) |
| `framing/excel.py`: schedule, schedule-for-checking, rebar checking and legend sheets | `beam/scheduleExport.ts` |

## Architecture decisions
- **The menu is data only, in `MenuBar.tsx`.** The new `Beam Design` menu goes after `ETABS` and has:
  - `Beam design` (the checked toggle, moved from ETABS)
  - `Custom beams…`
  - `Generate Framing Plan & Beam Schedule…`
- **Automatic notations are derived, not stored.** On every run, names come from the design results, then `autoMergePass`, then renumbering. This means:
  - The `.emc.json` schema does not change for them.
  - Names can't go stale when demand or overrides change.
- **Custom notations are stored**, because they are what you entered. They go in new **optional** fields on `BeamDesign`, so older files still load (CLAUDE.md):
  - `customDefs?: Record<name, CustomDef>`, where `CustomDef` = W, D, and the 9 rebar/stirrup fields
  - `customAssign?: Record<beamId, name>`
- **Custom notations follow FPG's rules:**
  - The first beam assigned stamps its section onto the definition.
  - A beam with a different W×D (more than 0.5 mm off) is refused.
  - An assigned beam carries the definition's rebar, so all beams under one name are identical.
  - Custom beams are left out of auto deduplication and sort after the auto names.
  - Renumbering skips custom names.
- **Dialog settings are stored as optional `BeamDesignSettings` fields:** `notationPrefix`, `mergeThrBot`, `mergeThrStirrup`, `framingStories`.
- **Parity comes first,** the same way the rebar engine was ported:
  - A new `tools/export_notation_oracle.py` in FPG runs `auto_merge_pass` + renumbering on the existing fixtures, with and without custom assignments, and writes `notation_oracle.json`.
  - The TypeScript port has to match it name for name.
  - This is the riskiest part: about 850 lines whose naming depends on dict order. It goes first.
- **The PDF reuses EMC's sheet engine** (`layout`, `paginate`, `placeBeamLabels`, `freeSpot`, jsPDF). The FPG logic to port on top:
  - Beams more than 0.3 m below the main level go on a second "stepped" page; `lowered` beams stay on the main page.
  - Each beam gets a notation label.
  - Each sheet gets a title block.
  - Each selected story produces one page set in a single PDF.
- **Units:** EMC values stay in mm. Convert only at the oracle boundary.

## Task list

### Phase 1: Menu
- [x] **Task 1: Add the Beam Design menu and move the toggle into it** (XS)
  - Files: `web/src/ui/MenuBar.tsx`
  - Acceptance:
    - The ETABS menu holds only `ETABS link…`.
    - The Beam Design menu has the `Beam design` toggle, with the same checked and disabled behaviour.
    - `Custom beams…` and `Generate Framing Plan & Beam Schedule…` are there but disabled until their tasks land.
  - Verify: `npm --prefix web run test`; in the app, the menus look right and the toggle still enters and leaves design mode.
  - Deps: none

### Phase 2: Notation engine (parity)
- [x] **Task 2: FPG notation oracle** (S)
  - Files: `FPG/tools/export_notation_oracle.py`, `web/src/beam/engine/fixtures/notation_oracle.json`
  - Acceptance:
    - For every parity fixture, the oracle writes `beam_names`, `unique_designs` and `group_map`.
    - It includes cases with a merge under the thresholds, a custom prefix, custom notations assigned (with one section-mismatch refusal), and renumbering after a custom assignment.
  - Verify: running the script again regenerates identical JSON.
  - Deps: none
- [x] **Task 3: Port `autoMergePass` and renumbering, auto names only** (M)
  - Files: `web/src/beam/engine/notations.ts`, `notations.test.ts`
  - Acceptance: with no custom assignments, `beamNames` and `uniqueDesigns` match the oracle for every fixture, including the prefix and threshold cases.
  - Verify: tests pass
  - Deps: 2
- [x] **Task 4: Schedule rows, similarity groups and anchorage flags** (S)
  - Files: `notations.ts`, `web/src/beam/schedule.ts` (+ test)
  - Acceptance:
    - `scheduleRows(model, stories)` returns one row per notation: notation, group, W, D, top/bottom/stirrup at left/mid/right, legs, count, review flag.
    - Rows are in FPG order, with custom notations last.
    - Groups match the oracle.
  - Verify: tests pass
  - Deps: 3

### Checkpoint A
- [x] Tests pass and notation parity is green.
- [x] You check the names against FPG on a real project. (2026-12-09, SASCI Sulthan Bathery GF vs FPG v3: all 73 beams and 20 notations identical once EMC matches ETABS; see the closing report)

### Phase 3: Custom notations
- [x] **Task 5: Custom notation data and engine** (M)
  - Files: `model/types.ts`, `beam/custom.ts` (+ test), `notations.ts`, `beam/design.ts`
  - Acceptance:
    - Assign, clear, define, rename and delete work as pure functions, and each one goes through undo.
    - The section gate refuses a mismatched beam.
    - Assigned beams show the definition's rebar in the beam cards.
    - Oracle cases with custom notations match.
    - An old `.emc.json` loads.
  - Verify: tests pass
  - Deps: 3
- [x] **Task 6: Custom Beams manager and assigning in design mode** (M)
  - Files: `ui/CustomBeamsDialog.tsx`, `MenuBar.tsx`, the dialog registry, `ui/BeamDesignPanel.tsx`
  - Acceptance:
    - You can list, create, edit, seed from a selected beam, rename and delete definitions.
    - Before a delete or rename, it warns with the number of beams using the definition.
    - In Beam design mode, you can assign the selected beams to a custom notation or release them, and a refusal shows its reason.
  - Verify: tests pass; check in the app.
  - Deps: 5

### Checkpoint B
- [x] Tests pass. Custom notations survive save, reload and undo.

### Phase 4: Generate dialog and outputs
- [x] **Task 7: Generate Framing Plan & Beam Schedule dialog** (M)
  - Files: `ui/FramingPlanDialog.tsx`, `MenuBar.tsx`, the dialog registry, `model/types.ts` (optional settings)
  - Acceptance:
    - The dialog has a story checklist (all ticked by default), the prefix and the two merge thresholds.
    - The schedule table updates live as you change them.
    - It has Export PDF and Export Excel buttons.
    - The settings persist in the model.
  - Verify: tests pass; check in the app on a project that has demand.
  - Deps: 4 (and 5, so custom rows appear)
- [x] **Task 8: Framing plan PDF** (M–L; split it if it grows past 5 files)
  - Files: `web/src/beam/framingPlan.ts` (+ test), `export/pdf.ts` (reused), `FramingPlanDialog.tsx`
  - Acceptance:
    - For each selected story, the sheets show columns, grids with bubbles, and beams with notation labels.
    - Stepped beams go on a second page.
    - Labels don't overlap.
    - Each sheet has a title block with model, story and version.
  - Verify: a unit test on the page split and the label set; compare by eye against FPG's PDF for the same model.
  - Deps: 7
- [x] **Task 9: Beam schedule Excel with exceljs** (M)
  - Files: `web/package.json`, `web/src/beam/scheduleExport.ts` (+ test), `FramingPlanDialog.tsx`
  - Acceptance:
    - The `.xlsx` has the sheets Beam Schedule, Beam Schedule for Checking, Rebar Checking and Legend.
    - Columns and styling follow FPG.
    - Each selected story is covered.
  - Verify: a test reads the workbook back with exceljs; open it in Excel and compare with FPG's output.
  - Deps: 7

### Checkpoint C (complete)
- [x] All tests pass, and `npm --prefix web run build` is clean.
- [x] On one real model, EMC's PDF and Excel agree with FPG's. (2026-12-10, SASCI Sulthan Bathery GF vs FPG v4: schedules identical; the one differing beam, B454/B66, came from EMC's older ETABS fetch)
- [x] You sign off.

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| `auto_merge_pass` depends on Python dict order and float rounding | High | Oracle parity first (tasks 2–3); reuse `pyRound`, `sortByKey` and `pyFmt*` |
| Custom notation is wound through `auto_merge_pass` (excluded from deduplication, reapplied afterwards) | Med | Port the auto path first, then the custom branch against the oracle's custom cases |
| FPG keys beams by ETABS name, EMC by its own beam id | Med | Key `customAssign` on the EMC id; show the ETABS label only in the outputs |
| matplotlib label placement doesn't map one-to-one onto jsPDF | Med | Match the content and readability, not the pixels; reuse EMC's label placer |
| `exceljs` adds size to the bundle | Low | Load it with a dynamic `import()` only when you export |
