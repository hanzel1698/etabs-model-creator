# Handoff: Framing Plan & Beam Schedule port (FPG → EMC)

Paste the section **"Prompt for Claude on the PC"** into a Claude Code session opened in the
`etabs-model-creator` folder on the PC. The rest of this file is the background it refers to.

---

## Prompt for Claude on the PC

> I worked on this repo in a Claude Code cloud session. All of that work is pushed to GitHub on the
> branch **`framing-plan-kogdap`** (head `71635cc`). This PC is still on the older branch
> **`framing-plan`**, so the app shows **Beam Design → Generate Framing Plan & Beam Schedule…** greyed out
> (on that branch it is a placeholder with `disabled: true` in `web/src/ui/MenuBar.tsx`).
>
> Please sync this PC to `framing-plan-kogdap`:
>
> 1. Run `git status`. If there are uncommitted changes, **stop and show them to me**. Don't discard,
>    stash or commit anything without asking. The only files that are safe to throw away are build
>    output: `.vite/vitest/results.json` and `web/tsconfig.tsbuildinfo` (restore those with
>    `git checkout -- <file>`).
> 2. `git fetch origin`
> 3. Check that the local `framing-plan` branch has nothing that `origin/framing-plan-kogdap` lacks:
>    `git log --oneline origin/framing-plan-kogdap..framing-plan`. The only expected commit is
>    `7b04664 Add framing-plan naming and story settings to beam design`. Its code changes (in
>    `web/src/beam/schedule.ts` and `web/src/model/types.ts`) are already in `framing-plan-kogdap`,
>    folded into commit `9792d83`. Confirm that with
>    `git diff 7b04664 origin/framing-plan-kogdap -- web/src/beam/schedule.ts web/src/model/types.ts`:
>    the only differences should be later additions, not missing lines. If anything else shows up,
>    tell me before going on.
> 4. `git checkout framing-plan-kogdap` (it tracks `origin/framing-plan-kogdap`), then `git pull`.
> 5. `cd web && npm install`. This is required: the Excel export added the `exceljs` dependency.
> 6. `npm --prefix web run test` should pass about 707 tests. `npm --prefix web run build` should be
>    clean. (Use `tsc --noEmit` for a typecheck. Don't run `tsc -b`: it writes `.js` files next to the
>    sources.)
> 7. Tell me to restart the app (`start.bat` or `launch.pyw`; both run `npm run dev`, so no build step
>    is needed). Then check that **Beam Design → Generate Framing Plan & Beam Schedule…** opens.
>
> Don't merge into `main` or delete any branch unless I ask. Read `tasks/framing-plan.md` for the plan
> and its status.

---

## What was done (background)

Goal: port FPG's (`hanzel1698/framing-plan-generator`) framing plan and beam schedule generation
into EMC, under a new **Beam Design** menu. The plan, with every task ticked, is in
`tasks/framing-plan.md`.

| Commit | What |
|---|---|
| `0cbb6d8` | **Beam Design** menu after ETABS; the Beam design toggle moved there; placeholders for the other items |
| `f2a1b06` | FPG notation oracle fixture (`web/src/beam/engine/fixtures/notation_oracle.json`; the script is `tools/export_notation_oracle.py` in FPG) |
| `75b2929` | Port of FPG `auto_merge_pass`, resync and renumber → `web/src/beam/engine/notations.ts`; name-for-name parity with FPG |
| `020daed` | Beam cards show depth/elevation; a beam's *sink* means "cast lower" (FPG excluded beams) |
| `af38e0f` | `scheduleRows()` in `web/src/beam/schedule.ts`: similarity groups, FPG notation order, 20d review flags |
| `a6f20bd`, `5fcccf9` | Script that prints a project's schedule; **Checkpoint A**: SASCI Sulthan Bathery GF matches FPG v3 (73 beams, 20 notations) |
| `0488453`, `0af772e` | **Custom notations** (`customDefs`, `customAssign`; optional fields, so old `.emc.json` files still load), `beam/custom.ts`, **Beam Design → Custom beams…** dialog, assigning in Beam design mode |
| `a2e9614` | **Checkpoint B**: custom notations survive undo, redo, save and reload |
| `9792d83` (+ `ea1a67f` cleanup) | **Generate Framing Plan & Beam Schedule** dialog (`web/src/ui/FramingPlanDialog.tsx`): story checklist (all ticked by default), notation prefix (default B), bottom-steel merge threshold (200 mm²), stirrup merge threshold (10 mm²/m), all saved in the model as optional settings; live schedule table |
| `4d3980f` | **Export PDF** (`web/src/beam/framingPlan.ts`): per story, a framing plan sheet (grids with bubbles, columns, beams, bold notation, grey beam number, red `*` for 20d anchorage review). Beams more than 300 mm below the commonest level get a second "STEPPED DOWN BEAMS" sheet at the same extents; sunk beams stay on the main sheet. Drawn by the existing plan-sheet engine (A2, two A3 sheets per page). File: `<project> - <story> - Framing Plan.pdf` |
| `71635cc` | **Export Excel** (`web/src/beam/scheduleExport.ts`, `exceljs`, loaded only on export): one workbook per story, `<project> - <story> - Beam Schedule.xlsx`, with the sheets Beam Schedule, Beam Schedule for checking, Rebar Checking and Legend. Styling copied from FPG's `excel.py` |

### Known differences from FPG (deliberate, for now)
- **PDF:** no grid-to-grid dimension lines; no empty "no stepped down beams" page; no `_v<n>` version
  (the generation date and time stand in for it).
- **Excel:** FPG's per-beam-line detailing sheets are not included. In Rebar Checking, *Unique No* and
  *Beam Label* both show EMC's beam name.
- FPG's manual merges (`merge.py`) are not ported; EMC's per-beam overrides cover them.

### Still open
- **Checkpoint C:** compare EMC's PDF and Excel with FPG's on SASCI, then sign off.
- **After sign-off:** merge `framing-plan-kogdap` into `main`. `main` has one extra commit
  (`1b77ab2`, stair task lists only), so the merge should be clean. The old `framing-plan` branch
  can then be deleted.
