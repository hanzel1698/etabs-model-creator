# Frame from walls (project B of 2)

## Intent
Project A put clean, typed walls for each story into `model.walls`. This project turns them into framing and loads in one command, so the engineer no longer draws secondary beams, slab panels and wall line loads by hand, floor by floor. The engineer checks the result through a report and undo, then deletes open bays (shafts, voids) by hand.

## Goals
- Primary beams from column to column on every ticked story.
- A beam under every placed wall, extended along the wall's line to the next beam or column, so no wall beam is left unsupported.
- Slabs in every closed beam bay on stories that have slabs. A panel whose **long side** exceeds a limit (default 6000 mm) is halved by a beam across the middle of its long side, spanning its short direction.
- The new beams auto-sized with the existing Auto rules.
- Wall line loads on the beams under the walls, from each wall's thickness and height type.

## Non-goals
- IS 875 slab loads (dead/live on slabs): a later, separate project.
- Detecting openings. Open bays get slabs and are deleted by hand. An `S-OPENING` drawing layer was considered and deferred.
- Skewed (non-X/Y) column lines and walls. These are skipped and listed.
- Removing beams or slabs a previous run made when the walls change. Only the loads are replaced on a re-run.

## Anti-goals
- A wall's load counted twice. Where walls overlap, only the heavier one is used.
- A wall beam left floating with nothing at an end, without the report saying so.
- Hand-drawn beams, slabs or loads changed without the engineer asking. The run only adds beams and slabs, splits slabs, and replaces loads it made itself.

## Decisions (user)
- A beam under a wall with a free end **extends along the wall's line to the next beam or column**. The wall load covers only the wall's own length.
- The long-panel limit is compared with the panel's **long side**. Over the limit, the panel is split once into two halves by a beam spanning the short direction.
- Slabs are created automatically in the closed beam bays. Open bays are deleted by hand for now.
- Approach A: one command, "Frame from walls…", in Quick build. It runs all steps on the ticked stories, shows a report, and one undo takes the whole run back.
- IS 875 slab loads come later, with their own plan.
- Wall loads go in the `WALL LOAD` pattern, read from ETABS. The app never creates it.
- A slab is only split when a new beam runs through its inside, not along its edge. This applies to Frame from walls and to the "Split slabs at new beams" setting (`slabsUnderBeams`).
- Column beams join every pair of neighbouring columns on a line, with no gap rule. Ones longer than the panel limit are listed for deleting by hand (confirmed).
- Wall loads already entered by hand: the run still adds its own, and the report lists those beams so duplicates can be deleted.

## Approaches considered
- **A. One command (picked).** Fewest clicks, and the steps always run in the right order. Undo plus a report covers checking.
- B. Four Quick build buttons, one per step. More control, but the order matters (loads before beams land nowhere).
- C. A, plus a preview layer to accept or reject before committing. Safest to read, but it is a new kind of plan layer and roughly doubles the UI work. Undo gives most of it.

## Design

### Which beams carry a wall
A wall on story S stands on story S's beams (at story S's level, `dz` absent or 0). Its "full" height runs up to the next story's level, as in the existing wall calculator (`WallCalculator`, `beamAboveZ` in `web/src/ui/LoadDialogs.tsx`). Beams on reference planes (`dz ≠ 0`) are ignored throughout.

### The dialog
Quick build → **Frame from walls…** opens a dialog with:
- Stories: the active story plus the ticked "also" stories (as other Quick build buttons use), shown as a list.
- "Has slabs" tick per story. The default is every story except the bottom story when `model.foundation` is set (the ground floor with plinth beams).
- Long-panel limit, mm (6000). Wall unit weight, kN/m³ (21). Wall loads always go in the load pattern **`WALL LOAD`**, read from ETABS with the existing read (`web/src/etabs/mapping.ts`). If the model has no `WALL LOAD` pattern, Run is disabled with a note: define `WALL LOAD` in ETABS and read the model again. Toilet partition height (`model.wallToiletH`, 2100, the same field the Read walls dialog edits).
- The beam section is the active beam section, used as the base for auto-sizing. The slab section is the active slab section.
- A **Run** button. After the run, the same dialog shows the report.

Settings are stored in a new optional `model.frameWalls?: { spanLimit: number; gamma: number; noSlab: string[] }`, so older `.emc.json` files still load.

### Steps, in order
Steps 1–3 run on every ticked story first, then step 4 on everything added, then step 5 on every ticked story. That way each "full" wall height sees the beams above it already in place and sized. Stories with "has slabs" unticked get no slabs and no halving beams, and their existing slabs are left alone.
1. **Column beams.** Group the story's columns (`columnOn`) into X and Y lines with the same clustering `readWalls.ts` uses (`columnLines`, 50 mm). Within each line, sort the columns along it and join consecutive ones. Add them with `addBeams` (it skips beams that already exist).
2. **Wall beams.** For each wall on the story that is not `unplaced`:
   - Take the stretch of its line the wall covers. Subtract any parts already covered by a collinear beam on the story (parallel, within 1 mm across).
   - Each uncovered piece gets a beam. An end of the piece that does not touch a collinear beam is **extended** along the line to the nearest *stopper* at or beyond it. A stopper is a perpendicular beam crossing the line, a column on the line, or another wall's perpendicular line (so T-junctions of wall beams hold each other up). The nearest one wins.
   - If there is no stopper in that direction, the beam ends at the wall end and is reported as a **free end**.
   - The new beam is split at every column it passes over. It is not split at crossing beams, because auto-sizing already counts a beam that runs through a point as support.
   - Add with `addBeams`.
3. **Slabs** (only on stories with "has slabs" ticked):
   - Split the existing slabs that new beams cross (`splitSlabsByBeams`).
   - Find the closed bays of the story's beams (`planarFaces`, to be exported from `web/src/model/ops.ts`). A bay gets a new slab (`addSlab`, active slab section) unless its inner point is already inside a slab on the story, or it lies inside a stair region (`model.stairs` rectangle).
   - **Long panels:** every slab on the story (new or existing) that is an axis-aligned rectangle with its long side > the limit gets a beam across the middle of the long side, from edge to edge (spanning the short side). The slab is then split by `splitSlabsByBeams`. Rectangles whose halves are still over the limit, and non-rectangular slabs over the limit, are listed and not split.
4. **Auto-size** every beam this run added (`autoSizeBeams` with the active beam section). Beams with no listed section big enough keep the active section and are reported (`noFitNote`).
5. **Wall loads:**
   - Remove every frame load with `src === 'wall'` from the story's beams.
   - For each placed wall, find the height:
     - `toilet` → `wallToiletH`.
     - A number → that height.
     - `full` → up to the soffit of the beam above: (elevation of the lowest beam above along the wall's line, found by `beamAboveZ`, which can be a reference-plane beam such as a lintel) − (that beam's section depth `t3`) − (this story's level). With no beam above, the next story's level − 450 mm (the calculator's default beam depth) is used. On the top story, the story's own height is used (a parapet), as the calculator does.
   - Load = t/1000 × h/1000 × γ kN/m.
   - For each beam on the story collinear with the wall and overlapping it, add a distributed Gravity load over the overlap (absolute distances from the beam's start, `rel: false`) with `src: 'wall'` in the `WALL LOAD` pattern.
   - **Overlaps:** on each beam, the wall loads are combined as an envelope. Over each stretch, keep the largest value, then merge equal neighbours. Walls flagged `overlap` are therefore never counted twice.

Everything runs inside one `commit`, so one undo reverses it.

### Report
Per story: column beams added, wall beams added, slabs added, slabs split, long panels halved, walls loaded. Then lists to look at, each row zooming to the item (like `ReadWallsDialog`):
- walls skipped as `unplaced`
- wall beams with a free end
- long panels not split (non-rectangular, or halves still over the limit)
- beams with no fitting section
- beams that already carried a hand-entered load (no `src`) in `WALL LOAD` before the run. The run still loads them, and the engineer deletes any duplicate wall load (user decision: warn and list)
- column beams longer than the panel limit, which may bridge an open gap (courtyard, U-shaped plan), for the engineer to delete by hand
- a reminder that stale beams from earlier runs are not removed

### Re-running
Beams already there are not duplicated (`addBeams`). Bays already holding a slab are skipped. Wall loads (`src: 'wall'`) are replaced. Hand-drawn loads (no `src`) and stair loads are untouched.

## Constraints
- Lengths in mm, loads in kN/m (CLAUDE.md). New model fields are optional.
- The engine is pure and unit tested. It is new code in `web/src/walls/frameWalls.ts`, called by the dialog.

## Left to the builder / my calls (check these)
- The "has slabs" default excludes only the bottom story, and only when foundation inputs exist. Otherwise every story is ticked.
- The long-panel split applies to all rectangular slabs on the ticked slab stories, including hand-drawn ones.
- New wall beams are split at columns but not at crossing beams.
- Stair regions are the only bays automatically kept open.
- Unit weight 21 kN/m³, matching the calculator.
- Column beams join every pair of neighbouring columns on a line, with no gap rule. Long ones are listed for deleting by hand, like open bays.
- Steps 1–3 run on all stories before sizing and loads. "Full" height is measured to the soffit of `beamAboveZ`'s beam, so a lintel counts.

## Critical files
- new `web/src/walls/frameWalls.ts` (+ `frameWalls.test.ts`): `columnBeams`, `wallBeams`, `slabsInBays`, `halveLongPanels`, `wallLoads`, `frameFromWalls` (orchestrates and returns the model and the report).
- `web/src/walls/readWalls.ts`: export `columnLines`.
- `web/src/model/ops.ts`: export `planarFaces`. Reuse `addBeams`, `addSlab`, `splitSlabsByBeams`.
- `web/src/model/autoBeam.ts`: `autoSizeBeams`, `noFitNote`.
- `web/src/ui/LoadDialogs.tsx`: move `beamAboveZ` (and the 450 default) somewhere the engine can import without UI, e.g. `web/src/walls/frameWalls.ts` or `model/`.
- `web/src/model/types.ts`: optional `frameWalls` field.
- new `web/src/ui/FrameWallsDialog.tsx`. Register it in `web/src/ui/dialogState.ts` and `web/src/ui/Dialogs.tsx`. Add the button in `web/src/ui/LeftPanel.tsx` Quick build, and the log label in `web/src/log/sessionLog.ts`.

## Verification
- Unit tests (`npm --prefix web run test`):
  - column beams on a 3×2 grid of columns, including one column off the grid line
  - a mid-room wall beam extends to the primaries on both sides, and the load covers only the wall
  - a T-junction wall beam stops on the other wall's beam
  - a wall with nothing in one direction is a free end
  - a wall on a column line adds no beam and loads the two primaries on each side of the middle column
  - an 8 × 4 m slab is halved at 4 m with the limit 6000, and a 5 × 4 m slab is left
  - overlapping 200/full and 100/toilet walls give the 200/full load only over the shared stretch
  - re-running gives the same model (no duplicate beams, slabs or loads)
  - the full height subtracts the beam above's depth
- In the app (preview): on a project with walls read on two floors, run Frame from walls. Check the report, the beams and slabs on the plan, and a few wall loads in the frame load dialog. Undo once and confirm everything is gone.
