/**
 * Stable DOM layer (outside the R3F canvas) that hosts in-scene HTML such as
 * nameplates. Keeps those elements valid when the canvas is re-created
 * (e.g. toggling antialiasing between quality presets).
 */
export const nameplateLayer: { current: HTMLDivElement } = { current: null as unknown as HTMLDivElement };
