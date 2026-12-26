-- Photos and PDFs that staff keep with something in the board room: a project, a contract, something
-- on the Money pages, what owners get each year, or a request to see records (docs/board.md#files).
-- The files are in the same private R2 bucket as the ones sent with requests (binding FILES), under
-- board/. Whoever can open the page a file is on can open the file, and nobody else.
CREATE TABLE board_files (
  id TEXT PRIMARY KEY,             -- random
  record TEXT NOT NULL,            -- what it's kept with, named as in board_changes.kind: 'contract'
  record_id TEXT NOT NULL,         -- which one, as in board_changes.item_id: '7', or '2027/budget'
  name TEXT NOT NULL,              -- from the file's own name, tidied. Staff can change it
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'pdf')),
  content_type TEXT NOT NULL,      -- from the file's own bytes, never from the browser
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  stored TEXT NOT NULL,            -- the R2 key. Bylaws carried over to the next year share one copy
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  removed_at TEXT,                 -- the row stays; the stored copy goes when nothing else uses it
  removed_by TEXT
);
CREATE INDEX board_files_by_record ON board_files (record, record_id, created_at);
CREATE INDEX board_files_by_copy ON board_files (stored);
