import { create } from 'zustand';
export const useDialog = create(() => ({ d: null }));
export const openDialog = (d) => useDialog.setState({ d });
export const closeDialog = () => useDialog.setState({ d: null });
/**
 * The frame load dialog is waiting for a point picked along a selected beam in the plan; it hides
 * meanwhile. `done` gets the position along the beam (0 = start, 1 = end) and the beam length in mm.
 */
export const useFramePick = create(() => ({ done: null }));
/**
 * The move dialog is waiting for a base point and then a destination picked in the plan; it hides
 * meanwhile. `base` is the first point once clicked; `done` gets the displacement dx, dy in mm.
 */
export const useMovePick = create(() => ({ done: null, base: null }));
