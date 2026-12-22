// What the viewer is showing now. Any module may read these; only the setters change them.

/** The map file from the server. */
export let map;
/** The entry in map.areas that is open. */
export let area;
/** The open area's built model: terrain, homes, trees and the ground picture. */
export let now;
/** The map's layers, plus any file the visitor opens. Each has `on`, and `geo` once its data is loaded. */
export let layers = [];

export const setMap = (value) => {
  map = value;
  layers = [...value.layers];
};
export const setArea = (value) => (area = value);
export const setNow = (value) => (now = value);

/** The one layer of a kind, such as the fences. */
export const layerOf = (kind) => layers.find((l) => l.kind === kind);
export const isOn = (kind) => layers.some((l) => l.kind === kind && l.on);
