# Wall Input from AR Drawing Layers: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Read wall centrelines drawn on `S-WALL-*` layers of the AR DXF/DWG underlay and store them in the model for each floor, typed and snapped onto the structural column lines, with a review list.

**Architecture:**
- `parseDxf` additionally collects segments from wall layers.
- `walls/readWalls.ts` handles the pure parts:
  - parsing layer names into types
  - cleanup (snap to column lines, straighten, end joins, merge)
  - mapping drawing regions to stories
- The "Read walls" dialog runs these and commits `model.walls`, then shows the review.
- A plan layer draws the walls.

**Tech Stack:** TypeScript, React, zustand, vitest, dxf-parser (all existing).

**Spec:** `docs/superpowers/specs/2026-12-18-wall-input-design.md`

## Global Constraints

- All app values are in mm.
- New model fields must be optional so older `.emc.json` files still load: `walls?`, `wallToiletH?`.
- Wall layer grammar: `/^S-WALL-(\d+)-(FULL|TOILET|H(\d+))$/i`, for example `S-WALL-200-FULL`, `S-WALL-100-TOILET`, `S-WALL-200-H2400`.
- Defaults:
  - snap tolerance 300 mm
  - angle tolerance 5°
  - review threshold: moved more than 50 mm
  - toilet partition height 2100 mm
- PDF underlays: the command is disabled with a note.
- Run tests with `npm --prefix web run test`.
- `.dxf` fixtures use CRLF line endings. Join inline test DXF strings with `'\r\n'`.

## Review Focus

1. **A region shared by several floors** (typical floors): every one of those floors gets its own copy of the walls, with distinct ids. Test in Task 3.
2. **A wall line crossing a region's edge:** it is kept if its midpoint is inside the region, otherwise dropped and counted in `outside`. Test in Task 3.
3. **Running Read walls again** replaces the earlier walls instead of adding to them. Test in Task 3.
4. **Tiny segments** (under 50 mm, such as duplicate closing vertices of a polyline) are dropped, not turned into walls. Test in Task 1.
5. **A floor with no region** gets no walls and is named in the report. Test in Task 3.

---

### Task 1: Wall layer parsing and cleanup (pure)

**Files:**
- Create: `web/src/walls/readWalls.ts`
- Test: `web/src/walls/readWalls.test.ts`

**Interfaces:**
- Produces:
  - `type WallHeight = 'full' | 'toilet' | number`
  - `parseWallLayer(name: string): { t: number; height: WallHeight } | null`
  - `interface RawWall { a: Pt; b: Pt; t: number; height: WallHeight; layer: string }`
  - `interface CleanOpts { tol: number; angTol: number }` (mm, degrees)
  - `const WALL_DEFAULTS = { tol: 300, angTol: 5, reviewMm: 50, toiletH: 2100 }`
  - `cleanWalls(walls: RawWall[], cols: Pt[], grids: Grid[], o: CleanOpts): (RawWall & { moved: number; unplaced: boolean })[]`
    - `moved` is the largest distance either end moved from where it was drawn.

- [ ] **Step 1: Write the failing tests** in `readWalls.test.ts`.
  - `parseWallLayer`:
    - `'S-WALL-200-FULL'` → `{t:200,height:'full'}`
    - `'s-wall-100-toilet'` → `{t:100,height:'toilet'}`
    - `'S-WALL-200-H2400'` → `{t:200,height:2400}`
    - `'S-WALL-200'` and `'A-WALL'` → `null`
  - Columns at (0,0), (6000,0), (0,5000), (6000,5000). No grids. `o = {tol:300, angTol:5}`.
  - **snaps a skewed, offset wall onto the column line:**
    - drawn wall (0,120) → (6000, 120 + 6000·tan 2°)
    - result: `y1 === 0 && y2 === 0`, x ends at 0 and 6000, `moved > 120`, `unplaced === false`
  - **extends a short end to the column:** wall (200,0) → (6000,0) gives `x1 === 0`.
  - **joins a T-junction:**
    - walls (0,0)→(6000,0) and (3000,2500)→(3000,180)
    - the second wall's end becomes (3000,0)
    - the second wall matches no column line, so it is straightened at x=3000, not moved to x=0 or x=6000
  - **straightens a wall far from any column line without moving it:**
    - (1000,2500) → (5000,2560) becomes `y1 === y2 === 2530`
    - `moved ≈ 30`, `unplaced === false`
  - **leaves a 30° wall in place:** it is flagged `unplaced`.
  - **merges collinear overlapping pieces of the same layer:** (0,0)→(3500,0) and (3000,0)→(6000,0) become one wall from 0 to 6000.
  - **drops segments shorter than 50 mm.**

- [ ] **Step 2: Run** `npm --prefix web run test -- readWalls`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement** in `readWalls.ts`. The order matters:
  1. Drop segments < 50 mm.
  2. Build column lines:
     - cluster the column x values within 50 mm; each cluster with ≥ 2 columns is a vertical line at the cluster mean, spanning min..max column y
     - do the same for y values to get horizontal lines
     - add X and Y grids that have ≥ 1 column within 50 mm, spanning the grid's extent
     - `// shortcut: skewed ('G') grids and columns are ignored, so walls on them are only straightened; add general-angle lines when a project needs them`
  3. For each wall within `angTol` of horizontal or vertical:
     - if the line's span ± `tol` covers the wall's midpoint, and the line is within `tol` of the midpoint's coordinate, set both ends' coordinate to the nearest such line
     - otherwise set both ends to the midpoint's coordinate
     - a wall outside `angTol` of both directions gets `unplaced = true` and keeps its geometry
  4. Ends: an end within `tol` of a column centre takes that column's coordinate along the wall. Then an end within `tol` of a perpendicular wall's line (within that wall's extent ± `tol`) moves to the intersection. Run one pass over the walls in input order.
  5. Merge: same `layer`, same axis coordinate within 1 mm, overlapping or touching ranges.
  6. `moved` is the largest end shift, measured from each end's drawn position (for merged walls, from the drawn ends that survive).

- [ ] **Step 4: Run** `npm --prefix web run test -- readWalls`. Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add web/src/walls/readWalls.ts web/src/walls/readWalls.test.ts
  git commit -m "Wall layer parsing and cleanup onto column lines"
  ```

### Task 2: Collect wall segments in the DXF parser

**Files:**
- Modify: `web/src/underlay/dxf.ts` (`DxfData`, `emitPoly`, `parseDxf`)
- Test: `web/src/underlay/dxf.test.ts`

**Interfaces:**
- Produces: `DxfData.walls: { layer: string; a: Pt; b: Pt }[]`. Each entry is one straight segment, in scaled drawing coordinates, from layers matching `/^S-WALL-/i`. Bulged (arc) polylines are skipped.

- [ ] **Step 1: Write the failing test** `'collects S-WALL segments, including those inside blocks'`.
  - Build the DXF with `'\r\n'` joins. It needs a BLOCKS section holding a LINE on layer `S-WALL-100-TOILET`, plus ENTITIES with:
    - a LINE on `S-WALL-200-FULL` from (0,0) to (6000,0)
    - an LWPOLYLINE with three vertices on `S-WALL-200-H2400`
    - an INSERT of the block at (10000,0)
    - a LINE on `A-WALL`
  - Use scale 1. Expect:
    - `walls.length === 4`
    - layers `S-WALL-200-FULL`, `S-WALL-200-H2400` ×2, `S-WALL-100-TOILET`
    - the block's segment is offset by +10000 in x
    - no `A-WALL` entry
    - the existing `layers` output is unchanged

- [ ] **Step 2: Run** `npm --prefix web run test -- dxf`. Expected: FAIL (`walls` undefined).

- [ ] **Step 3: Implement.**
  - In `emitPoly`, when `/^S-WALL-/i.test(layer)` and `snapVerts` is true (straight geometry), push each transformed segment into `walls`.
  - Return `walls` from `parseDxf`.

- [ ] **Step 4: Run** `npm --prefix web run test`. Expected: all PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add web/src/underlay/dxf.ts web/src/underlay/dxf.test.ts
  git commit -m "Collect S-WALL layer segments from the DXF"
  ```

### Task 3: Walls for each story, and the model fields

**Files:**
- Modify: `web/src/model/types.ts`. Add `Wall`, plus `walls?: Wall[]` and `wallToiletH?: number` on `Model`.
- Modify: `web/src/walls/readWalls.ts`. Add `wallsFromDrawing`.
- Test: `web/src/walls/readWalls.test.ts`

**Interfaces:**
- Consumes:
  - `parseWallLayer` and `cleanWalls` (Task 1)
  - `DxfData.walls` (Task 2)
  - `Region` from `underlay/store.ts`
  - `columnOn` and `uid` from `model/types.ts`
- Produces:
  - `interface Wall { id: string; story: string; x1: number; y1: number; x2: number; y2: number; t: number; height: WallHeight; layer: string; moved?: number; unplaced?: true }`
    - `moved` is omitted below 1 mm
    - `WallHeight` moves to `types.ts`, and `readWalls.ts` re-exports it
  - `wallsFromDrawing(m: Model, segs: DxfData['walls'], regions: Region[], o: CleanOpts): { walls: Wall[]; badLayers: string[]; outside: number; noRegion: string[] }`
- A story's region is `regions.find(r => r.stories.includes(story.name))`. Use the story's own region, not `regionFor`, which follows the "underlay below" view setting.

- [ ] **Step 1: Write the failing tests:**
  - **typical-floor region:** a region with `stories:['F1','F2']` and `ref` (100000,0) gives each floor its own copy, with model coordinates offset by −ref and all ids unique.
  - **edge-crossing segment:** a segment with its midpoint inside the rect is kept; one with its midpoint outside counts in `outside`.
  - **story with no region:** it is listed in `noRegion` and has no walls.
  - **unparseable layer:** `'S-WALL-XX'` is listed once in `badLayers`.
  - **columns per story:** each story uses only its own columns (`columnOn`). The fixture has a column on F2 that doesn't exist on F1.

- [ ] **Step 2: Run** `npm --prefix web run test -- readWalls`. Expected: FAIL.

- [ ] **Step 3: Implement `wallsFromDrawing`** with the signature above.

- [ ] **Step 4: Run** `npm --prefix web run test`. Expected: PASS, and the existing persistence and ops tests are unaffected.

- [ ] **Step 5: Commit**
  ```bash
  git add web/src/model/types.ts web/src/walls/readWalls.ts web/src/walls/readWalls.test.ts
  git commit -m "Map wall segments to stories through underlay regions"
  ```

### Task 4: Read walls dialog, review list and plan layer

**Files:**
- Create: `web/src/ui/ReadWallsDialog.tsx`
- Modify: `web/src/ui/dialogState.ts` (add `| { kind: 'readWalls' }`), `web/src/ui/Dialogs.tsx` (add the case), `web/src/ui/MenuBar.tsx` (add "Read walls…" after "Underlay setup…")
- Modify: `web/src/plan/layers.tsx` (`WallLayer`), `web/src/plan/PlanView.tsx` (render it), `web/src/styles.css` (`.wall`, `.wall.review`)

**Interfaces:**
- Consumes:
  - `wallsFromDrawing` and `WALL_DEFAULTS` (Tasks 1 and 3)
  - `useUnderlay` from `underlay/store.ts`
  - `useApp().commit` and `setActiveStory` (or the store's existing story setter)
  - `viewport.fit` and `Modal` from `ui/Dialogs.tsx`
- Produces: `WallLayer({ walls }: { walls: Wall[] })`.

- [ ] **Step 1: Dialog.**
  - Inputs:
    - Snap tolerance (mm, default 300)
    - Angle tolerance (°, default 5)
    - Toilet partition height (mm), which reads and writes `model.wallToiletH` with default 2100
  - When the underlay isn't a DXF, show "Walls are read from a DWG/DXF underlay's S-WALL-* layers; load one first." and disable the Read button.
  - **Read** runs `commit(m => ({ ...m, walls: result.walls }))`. Every earlier wall is replaced.
  - Then show the report:
    - a table of story to wall count
    - `noRegion` floors, `badLayers`, and the `outside` count
    - rows for walls with `moved > 50` or `unplaced`, each showing story, layer, length and "moved N mm" or "not square, left as drawn"
  - Clicking a row sets the active story and calls `viewport.fit` on the wall's box ± 2000 mm, sized from `#plan-host` the way `fitStory` does.
- [ ] **Step 2: `WallLayer`.**
  - Draw a polygon per wall using the existing `beamBand` with width `t`. Its inputs are structurally compatible, so widen its parameter type to `{ x1: number; y1: number; x2: number; y2: number }`.
  - Class `wall`, plus `review` when `(moved ?? 0) > 50 || unplaced`.
  - In `PlanView`, render it after `SlabLayer`, with `(model.walls ?? []).filter(w => w.story === story)`, memoised on `[model, story]`.
  - CSS: `.wall` uses a hatch fill (reuse an existing pattern if `styles.css` has one, otherwise a light grey fill with a thin stroke). `.wall.review` uses an amber stroke.
- [ ] **Step 3: Run** `npm --prefix web run test` and `npm --prefix web run build`. Expected: PASS, and the build has no type errors.
- [ ] **Step 4: Verify in the app** using the preview workflow:
  - Load a DXF that has S-WALL layers (the Task 2 fixture saved as a CRLF `.dxf` in the scratchpad, or a real AR drawing) and set regions for two floors.
  - Run Read walls. Check the counts, the review rows, clicking a row (it switches floor and zooms), and the amber walls.
  - Save, reopen the `.emc.json`, and confirm the walls persist. Open an older project and confirm it still loads.
  - Take a screenshot as proof.
- [ ] **Step 5: Commit**
  ```bash
  git add web/src/ui/ReadWallsDialog.tsx web/src/ui/dialogState.ts web/src/ui/Dialogs.tsx web/src/ui/MenuBar.tsx web/src/plan/layers.tsx web/src/plan/PlanView.tsx web/src/styles.css
  git commit -m "Read walls dialog with review list, and walls on the plan"
  ```
