# Wall input from the AR drawing (project A of 2)

## Context
Subordinates should mark wall locations. Later these will drive automatic framing (project B, not in this plan): primary beams from column to column, secondary beams under walls (on the floor without a slab) and across long slab panels, and wall line loads by wall type.
This plan only covers **getting clean, typed walls for each floor into the model**. Agreed approach: subordinates draw wall centrelines on named layers in the AR DWG/DXF. The app reads those layers when the underlay loads and maps them to floors with the existing story regions. It then snaps them onto the structural model, because AR drafting is loose.

## Approaches considered
- **Sibling program with JSON in and out**: rejected. It copies the underlay, regions, snapping and file handling, and the walls drift out of sync when grids or columns change after export.
- **Wall tool inside the main app**: possible later, for fixes and PDF underlays. Not now.
- **AutoCAD layer (picked)**: most of the machinery already exists (layers by name in `web/src/underlay/dxf.ts`, story regions in `web/src/underlay/store.ts`), and subordinates already know AutoCAD.

## Decisions (user)
- Walls come from AutoCAD layers in the AR drawing.
- A wall within tolerance of a column-to-column line is moved **onto** that line (this includes walls flush with the column face).
- Wall types: thickness 200 / 100 mm; height Full / Toilet partition / Custom.

## Design
**Drawing rule for subordinates (my call):** one line or polyline along each wall's centreline. The layer name gives the type:
- `S-WALL-200-FULL`, `S-WALL-100-FULL`
- `S-WALL-200-TOILET`, `S-WALL-100-TOILET`
- `S-WALL-200-H2400`: custom height in mm (any thickness number is accepted)

Each polyline segment is one wall. Layers that don't parse are reported, not guessed.

**Reading:** `parseDxf` also returns `walls: { layer, a, b }[]` for layers matching `/^S-WALL-/i`. Walls inside blocks are included, the same way blocks are walked today.

**Command "Underlay → Read walls":** for every story whose region (`regionFor`) covers its walls:
1. Transform wall segments into model coordinates (`rect` filter and `ref` offset, as `underlayGeom` does).
2. **Snap to column lines:** build candidate lines between pairs of that floor's columns that are aligned (plus X/Y grid lines that carry columns). A wall within 300 mm of a line and within 5° of it is moved onto it.
3. **Straighten:** any other wall within 5° of 0° or 90° is squared about its midpoint.
4. **Ends:** an end within 300 mm of a column centre goes to that column. An end within 300 mm of another wall is joined to it (by extending or trimming). Collinear overlapping pieces of the same type are merged.
5. Write `model.walls` for that story. This replaces the walls read earlier from the layer.

**Model:** a new optional `walls?: Wall[]` field on `Model` in `web/src/model/types.ts`, so older `.emc.json` files still load:
`Wall { id, story, x1, y1, x2, y2, t: number, height: 'full' | 'toilet' | number, layer: string }`.

**Review:** a dialog after reading lists each floor's wall count and every wall moved more than 50 mm (with how far). It also lists walls it couldn't place and layer names it couldn't parse. Walls are drawn on the plan as thin hatched bands at their thickness, and walls needing review are drawn amber. Clicking a row zooms to that wall.

**Re-reading:** when the AR drawing is revised, reload it and click Read walls again. Reloading already keeps the regions.

## Left to the builder / my calls (check these)
- Toilet partition height is a stored default of 2100 mm, editable. Full height goes up to the beam soffit, as in the existing 🧮 wall calculator. It is resolved later by project B.
- Tolerances are 300 mm and 5°, changeable in the Read walls dialog.
- PDF underlays: walls can't be read from them. The command is disabled with a note.
- Which columns count on a floor: columns whose `story` is that floor, or which run through it.

## Critical files
- `web/src/underlay/dxf.ts`: collect wall segments by layer (`parseDxf`, `DxfData`)
- `web/src/underlay/store.ts`: reuse `regionFor` and the region transform from `underlayGeom`
- `web/src/model/types.ts`, `web/src/model/store.ts`: optional `walls` field and setter
- new `web/src/walls/readWalls.ts`: layer parsing, snapping, straightening and joining (pure, unit tested)
- `web/src/plan/layers.tsx`: wall drawing; `web/src/ui/MenuBar.tsx` and `Dialogs.tsx`: command and review dialog

## Verification
- Unit tests (`npm --prefix web run test`) for `readWalls.ts`:
  - layer name parsing
  - a wall 120 mm off and 2° skewed snaps onto the column line
  - an end 200 mm short of a column extends to it
  - a T-junction joins
  - a wall far from any line is straightened, not moved
  - a polyline splits into separate walls
- `dxf.test.ts`: a small CRLF fixture DXF with `S-WALL-*` lines, including one inside a block.
- In the app (preview): load a real AR DXF with a hand-drawn wall layer, run Read walls, then check the review list and the walls on the plan for two floors. Save and reopen the `.emc.json` and confirm the walls persist. Open an older project and confirm it still loads.
