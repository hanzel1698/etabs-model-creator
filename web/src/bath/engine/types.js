/**
 * Core data model for the Bathroom Section Designer.
 *
 * Two coordinate spaces, kept strictly separate:
 *
 *  - PLAN space: millimetres, +x to the right, +y UP (drawing convention).
 *    Only the renderer flips y for SVG.
 *  - LEVEL space: millimetres, DOWN-POSITIVE, datum 0.000 = general floor slab
 *    structural concrete top. A sink of 300 is +300. Finishes are not modelled.
 *
 * Everything is anchored by id, never by coordinate, so editing a grid spacing
 * moves the columns, beams and panels that depend on it.
 */
export {};
