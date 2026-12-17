# Frame from walls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Quick build command, "Frame from walls…", that adds column-to-column beams, beams under walls, slabs in closed bays (halving long panels), auto-sizes the new beams and assigns wall line loads in the `WALL LOAD` pattern.

**Architecture:** A pure engine in `web/src/walls/frameWalls.ts` (one function per step plus an orchestrator `frameFromWalls` returning `{ model, report }`), unit tested with vitest. A dialog `FrameWallsDialog.tsx` collects options, runs the engine inside one `commit` (one undo) and shows the report. It reuses `addBeams`, `addSlab`, `splitSlabsByBeams`, `planarFaces` (ops.ts), `columnLines` (readWalls.ts) and `autoSizeBeams` (autoBeam.ts).

**Tech Stack:** TypeScript, React, zustand store (`useApp`), vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-frame-from-walls-design.md`

## Global Constraints

- App values in mm. Loads in kN/m. Run tests with `npm --prefix web run test`.
- New model fields are optional, so older `.emc.json` files still load.
- Wall loads always go in the pattern named exactly `WALL LOAD`, read from ETABS. The app never creates it. If it is missing, Run is disabled.
- Defaults: long-panel limit 6000 mm, unit weight 21 kN/m³, toilet height `model.wallToiletH ?? 2100`, beam depth with no beam above 450 mm.
- Generated loads carry `src: 'wall'`. Only those are ever removed. Hand-drawn (no `src`) and stair loads are untouched.
- Beams on reference planes (`dz` not 0) are ignored throughout. Walls flagged `unplaced` get no beam and no load.
- The run only adds beams and slabs, splits slabs, and replaces `src: 'wall'` loads. It never deletes beams.

## Review Focus

1. **A wall partly on an existing beam and partly off it**: only the uncovered stretch gets a new beam, and the load still covers the wall's whole length across both beams. Test in Task 2 and Task 4.
2. **Re-running after the engineer deleted a slab in an open bay** refills that bay. Expected: the report says so, and unticking "Has slabs" on that story prevents it. Test in Task 5 (the refill is documented, and an unticked story adds none).
3. **A model without the `WALL LOAD` pattern**: the engine refuses (returns `error`) without changing the model, and the dialog disables Run. Test in Task 5.
4. **A story with walls but no columns** (for example a roof slab with parapet walls): no column beams. Wall beams extend to other walls' lines or end free, and are reported. The run must not throw. Test in Task 2.
5. **A wall ending exactly on a column or on a perpendicular beam**: no extension and no free end. Test in Task 2.

---

### Task 1: Column-to-column beams

**Files:**
- Create: `web/src/walls/frameWalls.ts`
- Modify: `web/src/walls/readWalls.ts` (export `columnLines` and its `Line` type)
- Test: `web/src/walls/frameWalls.test.ts`

**Interfaces:**
- Produces: `columnBeamSegs(m: Model, story: string): [Pt, Pt][]`. Consecutive columns (`columnOn`) on each X line and each Y line, grouped with `columnLines` (50 mm cluster). Each segment's points are the column centres, ordered along the line.
- Produces: `FRAME_DEFAULTS = { spanLimit: 6000, gamma: 21, beamDepth: 450 }`, `WALL_PATTERN = 'WALL LOAD'`.

- [ ] **Step 1: Write the failing tests.** Test file helpers: `P(x, y)`, and a model built with `addColumns(emptyModel(), pts, ['Story1'], 'C400x400', 0)`.
  - `columnBeamSegs on a 3×2 column grid gives 7 segments` uses columns at x ∈ {0, 6000, 12000}, y ∈ {0, 5000}. It expects 4 X-direction and 3 Y-direction segments, including `[P(0,0), P(6000,0)]` and `[P(6000,0), P(6000,5000)]` (compare as unordered point pairs).
  - `a column 30 mm off the line still joins it`: move (6000, 0) to (6000, 30). It expects the segment from (0, 0) to (6000, 30) to be present.
  - `a lone column on its own line gives no segment`: add (3000, 2500). The count stays at 7.
- [ ] **Step 2: Run `npm --prefix web run test -- frameWalls`.** Expected: FAIL (module not found).
- [ ] **Step 3: Implement `columnBeamSegs`** in `frameWalls.ts`. Export `columnLines` from readWalls.ts. For each line, collect the columns whose across coordinate lies within 50 mm of `line.c`, sort them along it, and pair neighbours. Use the columns' own x/y, not the line's mean.
- [ ] **Step 4: Run the tests.** Expected: PASS. The existing `readWalls.test.ts` still passes.
- [ ] **Step 5: Commit** `frameWalls.ts`, `frameWalls.test.ts`, `readWalls.ts`: "Frame from walls: column-to-column beam lines".

### Task 2: Beams under walls

**Files:**
- Modify: `web/src/walls/frameWalls.ts`, `web/src/walls/frameWalls.test.ts`

**Interfaces:**
- Consumes: `columnBeamSegs` (Task 1), only in tests to set up primaries through `addBeams`.
- Produces: `wallBeamSegs(m: Model, story: string): { segs: [Pt, Pt][]; freeEnds: Pt[] }`. It reads `m.walls` for the story (not `unplaced`) and `m.beams` on the story with `dz` 0.

Algorithm (not fixed by the tests alone):
1. For each wall (it is square, because unplaced walls are skipped), take its interval [lo, hi] along its line. Subtract the intervals covered by collinear beams (parallel, within 1 mm across).
2. Each remaining piece needs an end treatment at each end. An end that touches a collinear beam stays put. Any other end extends outward to the nearest stopper at or beyond it, along the line. A stopper is one of:
   - a perpendicular story beam whose span covers the line's across coordinate (within 1 mm)
   - a column whose centre is within 50 mm of the line
   - another wall's perpendicular line, over that wall's own extent

   A stopper exactly at the end means no extension. If there is no stopper, the end stays and is pushed to `freeEnds`.
3. Split each resulting segment at every column centre strictly inside it (within 50 mm of the line).
4. Dedupe segments that are identical within 1 mm, because two walls on one line in one bay give one beam.

- [ ] **Step 1: Write the failing tests.** Base: the 3×2 grid with primaries from `columnBeamSegs` added as beams. Walls are added as `m.walls = [{ id, story: 'Story1', x1, y1, x2, y2, t: 200, height: 'full', layer: 'S-WALL-200-FULL' }]`.
  - `a mid-bay wall extends to the primaries on both sides`: wall (3000, 1000)→(3000, 4000). Expects segs `[[P(3000,0), P(3000,5000)]]` and `freeEnds` [].
  - `a T-junction wall stops on the other wall's line`: walls (3000, 0)→(3000, 5000) and (0, 2500)→(3000, 2500), so the second ends on the first. Expects a seg from (0, 2500) to (3000, 2500) with no extension past 3000.
  - `a wall on a column line adds no beam`: wall (0, 0)→(12000, 0). Expects segs [].
  - `a wall partly on a primary only beams the uncovered part`: wall (6000, 0)→(6000, 7000), with the building ending at y=5000 and nothing beyond. Expects one seg (6000, 5000)→(6000, 7000) and `freeEnds` [P(6000, 7000)].
  - `a wall ending on a column is not extended`: no primaries on line y=2500, and a column at (12000, 2500). Wall (6000, 2500)→(12000, 2500). Expects the seg (6000, 2500)→(12000, 2500), with the west end extended only to the primary at x=6000 and no free end.
  - `a seg over a column is split there`: wall (3000, -2000)→(3000, 7000) on a model whose only column is at (3000, 2500), with no beams. Expects two segs meeting at (3000, 2500), and two free ends.
  - `story with walls but no columns or beams does not throw`: one wall, no columns. Expects the wall's own seg and 2 free ends.
  - `unplaced walls get no beam`: a wall with `unplaced: true`. Expects segs [].
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement `wallBeamSegs`** as described above.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit**: "Frame from walls: beams under walls, extended to the next support".

### Task 3: Slabs in bays and halving long panels

**Files:**
- Modify: `web/src/model/ops.ts` (export `planarFaces`), `web/src/walls/frameWalls.ts`, `web/src/walls/frameWalls.test.ts`

**Interfaces:**
- Consumes: `planarFaces(segs, prune)`, `addSlab`, `splitSlabsByBeams`, `addBeams` from ops.ts.
- Produces:
  - `slabsInBays(m: Model, story: string, section: string): { model: Model; added: string[] }`. It adds a slab in each bounded face of the story's `dz` 0 beams, unless the face's inner point is inside an existing story slab or inside a `m.stairs` rectangle (x1..x2, y1..y2). Use the same inner-point approach as ops.ts (`innerPoint`, export it too).
  - `halveLongPanels(m: Model, story: string, limit: number, beamSection: string): { model: Model; beams: string[]; notSplit: string[] }`. For each story slab over the limit on its long side:
    - An axis-aligned rectangle (4 points after simplify) gets a beam across the middle of its long side, edge to edge, and is then split with `splitSlabsByBeams`. If a half is still over the limit, the new halves' ids go in `notSplit`.
    - A non-rectangle's id goes in `notSplit`.

    `beams` lists the new beam ids.
- [ ] **Step 1: Write the failing tests.**
  - `one bay of four beams gets one slab`: a 6000 × 5000 frame of beams. Expects `added.length` 1, with a slab area of 30e6 mm².
  - `a bay that already has a slab is skipped`, and `a bay inside a stair region is skipped` (a `stairs` entry covering it). Both expect `added` [].
  - `8000×4000 slab with limit 6000 is halved`: expects 1 new beam from (4000, 0) to (4000, 4000) and two slabs of 4000 × 4000.
  - `5000×4000 slab is left alone`: expects `beams` [] and `notSplit` [].
  - `14000×4000 slab is halved once and listed`: expects 1 beam and 2 ids in `notSplit`.
  - `an L-shaped slab over the limit is listed, not split`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** both functions. Export `planarFaces` and `innerPoint` from ops.ts.
- [ ] **Step 4: Run** the full suite. Expected: PASS, with ops tests unchanged.
- [ ] **Step 5: Commit**: "Frame from walls: slabs in beam bays, long panels halved".

### Task 4: Wall heights and line loads

**Files:**
- Modify: `web/src/walls/frameWalls.ts`, `web/src/walls/frameWalls.test.ts`, `web/src/ui/LoadDialogs.tsx` (import `beamAboveZ` from frameWalls instead of defining it)

**Interfaces:**
- Produces:
  - `beamAboveZ(m, el, b, z0): number | null`, moved unchanged from LoadDialogs.tsx.
  - `wallHeight(m: Model, w: Wall, toiletH: number): number`, as the spec's step 5 describes:
    - `toilet` → toiletH.
    - A number → that number.
    - `full` → soffit of the `beamAboveZ` beam (that beam's z − its section `t3`) − this story's level. With no beam above, use the next story's level − 450. On the top story with no beam above, use the story's own height − 450.

    Build a temporary `Beam` along the wall at the wall's story to call `beamAboveZ`.
  - `envelope(parts: { d1: number; d2: number; v: number }[]): { d1: number; d2: number; v: number }[]`: the maximum over each stretch, with equal neighbours merged and zero stretches dropped.
  - `wallLoads(m: Model, story: string, gamma: number, toiletH: number): { model: Model; loaded: number; handLoaded: string[] }`. Steps:
    1. Remove `src === 'wall'` loads from the story's beams.
    2. For each placed wall and each collinear, overlapping `dz` 0 beam, collect the part {d1, d2 in mm from the beam's start, v = t/1000 × h/1000 × gamma}.
    3. Per beam, take the `envelope` and push `{ pattern: 'WALL LOAD', kind: 'dist', force: 'F', dir: 'Gravity', rel: false, d1, d2, v1: v, v2: v, src: 'wall' }`.

    `loaded` counts the walls that got a load. `handLoaded` lists the ids of loaded beams that already had a load with no `src` in `WALL LOAD`.
- [ ] **Step 1: Write the failing tests.**
  - `envelope keeps the larger load over the overlap`: [{0, 4000, 5}, {2000, 6000, 3}] gives [{0, 4000, 5}, {4000, 6000, 3}].
  - `full height subtracts the beam above's depth`: two stories of 3000, a B300x500 beam on Story2 over the wall's line. Expects 3000 − 500 = 2500.
  - `full height with no beam above uses 450`: expects 2550.
  - `toilet and custom heights`: expects 2100 and 2400.
  - `a 200 full wall on a 6 m beam gives 0.2×2.5×21 = 10.5 kN/m over its own length only`: wall (1000, 0)→(4000, 0) on beam (0, 0)→(6000, 0). Expects d1 1000, d2 4000, v1 10.5, pattern 'WALL LOAD', src 'wall'.
  - `a wall across a column loads both beams`: wall (0, 0)→(12000, 0) over beams split at x=6000. Expects each beam to get d1 0, d2 6000.
  - `re-running replaces, hand loads stay and are listed`: a beam with a hand load {pattern 'WALL LOAD', no src}. Run twice. Expects exactly one `src: 'wall'` load, the hand load still there, and that beam's id in `handLoaded`.
  - `overlapping 200 full and 100 toilet walls are not added together`: expects the larger value over the shared stretch.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** the functions and move `beamAboveZ`.
- [ ] **Step 4: Run** the full suite. Expected: PASS. `(cd web && npx tsc --noEmit)` is clean.
- [ ] **Step 5: Commit**: "Frame from walls: wall heights and line loads".

### Task 5: Orchestrator, settings field, report

**Files:**
- Modify: `web/src/walls/frameWalls.ts`, `web/src/walls/frameWalls.test.ts`, `web/src/model/types.ts`

**Interfaces:**
- Consumes: everything from Tasks 1–4, plus `autoSizeBeams` from `model/autoBeam.ts`.
- Produces:
  - `model.frameWalls?: { spanLimit: number; gamma: number; noSlab: string[] }` (optional, in types.ts).
  - `FrameOpts = { stories: string[]; slabStories: string[]; spanLimit: number; gamma: number; toiletH: number; beamSection: string; slabSection: string }`.
  - `FrameReport = { perStory: { story: string; columnBeams: number; wallBeams: number; slabsAdded: number; slabsSplit: number; halved: number; wallsLoaded: number }[]; unplaced: Wall[]; freeEnds: { story: string; at: Pt }[]; longPanels: { story: string; slabId: string }[]; noFit: string[]; handLoaded: string[]; longColumnBeams: string[] }`.
  - `frameFromWalls(m: Model, o: FrameOpts): { model: Model; report: FrameReport } | { error: string }`.

Order: if `WALL LOAD` is missing, return `{ error: 'Define the WALL LOAD pattern in ETABS and read the model again.' }`. Otherwise:
1. For each story: column beams, then wall beams. On slab stories, `splitSlabsByBeams` the story's slabs crossed by the new beams, then `slabsInBays`, then `halveLongPanels`.
2. `autoSizeBeams` on all new beam ids.
3. `wallLoads` per story.

`noFit` comes from sizes with `fits: false`. `longColumnBeams` lists new column beams longer than `spanLimit`.
- [ ] **Step 1: Write the failing tests.**
  - `missing WALL LOAD returns error and no model`.
  - `two-story run frames, slabs, sizes and loads`: the 3×2 grid on two stories, a wall on each, and only Story2 in `slabStories`. Expects:
    - perStory counts: Story1 slabsAdded 0, Story2 slabsAdded > 0
    - every new beam's section is a listed one
    - the Story1 wall's load uses the Story2 beam above's depth
  - `running twice changes nothing the second time`: compare beams count, slabs count and loads. Ids of existing items are stable.
  - `a deleted open-bay slab is refilled on re-run, but not when the story is unticked for slabs`.
  - `long column beam is listed`: columns 9000 apart with limit 6000.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** `frameFromWalls` and add the optional field to types.ts.
- [ ] **Step 4: Run** the full suite. Expected: PASS.
- [ ] **Step 5: Commit**: "Frame from walls: one run over the ticked stories with a report".

### Task 6: Dialog and Quick build button

**Files:**
- Create: `web/src/ui/FrameWallsDialog.tsx`
- Modify: `web/src/ui/dialogState.ts` (`| { kind: 'frameWalls' }`), `web/src/ui/Dialogs.tsx` (case), `web/src/ui/LeftPanel.tsx` (Quick build button "Frame from walls…" with the title "Column beams, beams under walls, slabs in bays and wall loads on the ticked stories"), `web/src/log/sessionLog.ts` (label `frameWalls: 'Frame from walls'`)

**Interfaces:**
- Consumes: `frameFromWalls`, `FRAME_DEFAULTS`, `WALL_PATTERN` (Task 5); `useApp` state `activeStory`, `alsoStories`, `active.beam`, `active.slab`; `Modal`, `closeDialog`; the `goToWall`-style zoom from `ReadWallsDialog.tsx`.

The dialog follows `ReadWallsDialog.tsx`:
- The stories list: the active story plus `alsoStories`, each with a "Has slabs" checkbox. Default is ticked unless the story is in `model.frameWalls.noSlab`. If no settings are saved, the bottom story is unticked when `model.foundation` is set.
- Fields: long-panel limit, unit weight, toilet height (edits `model.wallToiletH`). Run writes `model.frameWalls` and the result in one `commit`.
- Run is disabled, with the note "Define the WALL LOAD pattern in ETABS and read the model again.", when the pattern is missing. Run is also disabled when there are no walls on the chosen stories ("Read walls first.").
- The report: the per-story table, then the lists from `FrameReport`. Every row zooms to its item. Also the fixed notes "Beams from earlier runs are not removed." and "Re-running refills bays you deleted; untick Has slabs on finished floors."

- [ ] **Step 1: Implement** the dialog, registration, button and log label.
- [ ] **Step 2: Run** `npm --prefix web run test` and `(cd web && npx tsc --noEmit)`. Expected: all pass, with no type errors.
- [ ] **Step 3: Verify in the app** (preview). Load a project with walls read on two floors and `WALL LOAD` in its patterns. Run Frame from walls. Check:
  - the report
  - beams and slabs on the plan on both floors
  - a wall load in the frame load dialog, with the right value and stretch

  Undo once and confirm all of it is gone. Remove `WALL LOAD` and confirm Run is disabled.
- [ ] **Step 4: Commit**: "Frame from walls: dialog and Quick build button".
