# Handoff: Framing Plan port signed off (Checkpoint C)

The FPG → EMC framing plan and beam schedule port is finished: every task and checkpoint in
`tasks/framing-plan.md` is ticked.

## Where things are
- **Branch:** `main`, at `b7b23df` ("Merge framing-plan-kogdap…"). It is pushed and level with `origin/main`.
- **Sign-off commit:** `7393596`. It ticks Checkpoint C in `tasks/framing-plan.md`.
- **Old branches:** `framing-plan` and `framing-plan-kogdap` are deleted, here and on GitHub. All their work is in `main`.
  - Old tips, in case one is needed: `7b04664` (`framing-plan`), `7393596` (`framing-plan-kogdap`).
- **Checks on `main`:** all 707 tests pass (`npm --prefix web run test`), and `npm --prefix web run build` is clean.
  - Run `npm install` in `web/` once if `exceljs` is missing.
  - For a typecheck use `npx tsc --noEmit -p web`. Don't use `tsc -b`: it writes `.js` files next to the sources.

## What Checkpoint C compared
EMC's export against FPG's, both for SASCI Sulthan Bathery, story GF:
- **EMC:** `E:\Design Works\SASCI - Sulthan Bathery Shelter\TGD\test\model - GF - Beam Schedule.xlsx` and `... - Framing Plan.pdf`
- **FPG v4:** `E:\Design Works\SASCI - Sulthan Bathery Shelter\ETAB MODEL\SASCI - Sulthan Bathery - GF - Beam Schedule_v4.xlsx` and `..._v4.pdf`

### Results
- **Beam Schedule and Beam Schedule for checking:** identical in every cell.
  - The prefix differs (EMC uses PB, FPG uses 2B); the user chose that.
- **Rebar Checking:** same bars, sections and notations for 72 of the 73 beams.
  - The exception is B454 in FPG, which is B66 in EMC, on grid Y=10.95.
- **Formatting:** fonts, fills, borders, alignment, merges, row heights and column widths all match.
- **PDF:** all 73 beams are labelled with 20 notations, and each notation is on the same number of beams, except that same beam. The layout matches by eye.

### Why the one beam differs: input data, not the port
- The ETABS model was changed and re-saved on 2026-12-10 at 11:31, just before FPG's v4 run.
- EMC's ETABS data dates from 2026-12-09 09:24, and it matches FPG's v3 exactly for that beam.
- **Confirming it:** in EMC, use Beam design → Fetch from ETABS, then export again. B66 should become PB6 with #8@80, and the required-steel rows should then match v4. This hasn't been done yet.

## Known differences from FPG, deliberate
- **PDF:**
  - no grid-to-grid dimension lines
  - no empty "stepped down beams" page
  - printed on A2 holding two A3 sheets, so one story leaves the bottom half blank
- **Excel:**
  - FPG's 40 per-beam-line detailing sheets are left out
  - EMC adds a Legend sheet
  - in Rebar Checking, Unique No and Beam Label both show EMC's beam name
- **Manual merges:** FPG's `merge.py` isn't ported; EMC's per-beam overrides cover it.

## Not checked
- Stories other than GF.
- The PDF was only compared by eye, at low resolution.
- The re-fetch confirmation described above.
