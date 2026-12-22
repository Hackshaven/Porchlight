-- Photos and PDFs sent with requests. The files themselves live in a private R2 bucket
-- (binding FILES); this table says which request each one belongs to and who may see it.
-- No original file names are kept: names often hold a person's name or address.
CREATE TABLE request_files (
  id TEXT PRIMARY KEY,               -- random, also the last part of the R2 key
  request_id TEXT NOT NULL REFERENCES requests(id),
  -- The history entry it came with. The sender sees it only when that entry is public.
  event_id INTEGER REFERENCES request_events(id),
  added_by TEXT NOT NULL,            -- 'requester', or a staff member's email
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'pdf')),
  content_type TEXT NOT NULL,        -- from the file's own bytes, never from the browser
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  -- From the photo's camera details before they were removed from the stored copy.
  -- Staff only: they help find the spot. Never shown to the sender or anyone else.
  taken_at TEXT,                     -- camera clock, 'YYYY-MM-DD HH:MM', no time zone
  lat REAL,
  lon REAL,
  created_at TEXT NOT NULL,
  removed_at TEXT,                   -- staff can remove a file; the stored copy is deleted
  removed_by TEXT
);
CREATE INDEX request_files_by_request ON request_files(request_id, created_at);
CREATE INDEX request_files_by_time ON request_files(created_at);
