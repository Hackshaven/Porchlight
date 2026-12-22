// The kinds of fence the map can draw. Heights are in meters: each rail, the posts, and
// the top. scripts/build-pack.ts checks a pack's fences against this list; docs/map.md
// describes each kind.
export const FENCE_KINDS = {
  rail3: { rails: [0.38, 0.7, 1.02], post: 1.16, high: 1.15 },
  rail2: { rails: [0.5, 0.95], post: 1.08, high: 1.05, cap: true },
  rail2w: { rails: [0.42, 0.82], post: 0.98, high: 0.95, white: true, cap: true },
  picket: { rails: [0.25, 0.72], post: 0.95, high: 0.95, pickets: true },
  privacy: { post: 1.8, high: 1.85, board: 1.5, lattice: true },
  vinyl: { post: 1.72, high: 1.68, board: 1.6, white: true },
  gate: { rails: [0.35, 0.65, 0.95, 1.2], post: 1.4, high: 1.25 },
  wall: { high: 0.75, stone: true },
};
