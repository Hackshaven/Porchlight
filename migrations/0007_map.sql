-- What staff add to the 3D map: their own pins, the condition of a fence section, and where a
-- request is. Only staff (behind Cloudflare Access) can see or change any of it. The map
-- itself, and anything the community publishes on it, stays in the community pack.

CREATE TABLE map_pins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lon REAL NOT NULL,
  lat REAL NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('problem', 'proposal', 'box', 'note')),
  title TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  removed_at TEXT,                 -- removing a pin keeps the row, so it can be put back
  removed_by TEXT
);

-- One row each time someone sets a section's condition. The newest one counts; the older
-- ones are its history. `section_id` is the item's `id` in the pack's map files.
CREATE TABLE map_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  layer_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  section_title TEXT NOT NULL,     -- as it was then, in case the map is redrawn later
  state TEXT NOT NULL,             -- one of the layer's own words, such as "Needs repair"
  note TEXT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL
);
CREATE INDEX map_flags_by_section ON map_flags (layer_id, section_id, id);

-- Where a request is. Set by staff, never by the sender, who isn't shown it.
CREATE TABLE map_places (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  lon REAL NOT NULL,
  lat REAL NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('map', 'address', 'photo')),
  at TEXT NOT NULL,
  actor TEXT NOT NULL
);
