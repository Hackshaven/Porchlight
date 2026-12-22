-- The board room: the board's projects and calendar, the decisions it records, and feedback
-- from staff. Only staff (behind Cloudflare Access) can see or change any of it.

-- One row per project or dated item. Columns the community adds to its spreadsheet are kept
-- as text in `fields`, so each community can track what it likes.
CREATE TABLE board_items (
  kind TEXT NOT NULL CHECK (kind IN ('project', 'date')),
  id TEXT NOT NULL,                -- a project's own ID, such as T-2; dated items get one made up
  title TEXT NOT NULL,
  status TEXT,                     -- projects
  owner TEXT,                      -- who on the board leads it
  due_text TEXT,                   -- a project's due date or decision point as written ("Feb 1 meeting")
  on_date TEXT,                    -- YYYY-MM-DD: a dated item's date, or a project's when one can be read
  fields TEXT NOT NULL DEFAULT '{}',
  archived INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0, -- the order the rows came in
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_by TEXT,
  PRIMARY KEY (kind, id)
);
CREATE INDEX board_items_by_date ON board_items (kind, archived, on_date);

-- Every change to a project or dated item: who, when, and the old and new text.
CREATE TABLE board_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  item_id TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  actor TEXT NOT NULL,
  what TEXT NOT NULL CHECK (what IN ('added', 'changed', 'archived', 'restored')),
  field TEXT,
  old TEXT,
  new TEXT,
  via TEXT                         -- 'import' when it came from a spreadsheet
);
CREATE INDEX board_changes_by_item ON board_changes (kind, item_id, at);
CREATE INDEX board_changes_by_time ON board_changes (at);

-- Decisions as the board records them. Removing one keeps the row, marked removed.
CREATE TABLE board_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  decided_on TEXT NOT NULL,        -- YYYY-MM-DD
  text TEXT NOT NULL,
  result TEXT NOT NULL,
  vote TEXT,
  project_id TEXT,
  source TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  created_by TEXT NOT NULL,
  removed_at TEXT,
  removed_by TEXT
);
CREATE INDEX board_decisions_by_date ON board_decisions (decided_on);

-- What staff say about the board room while they try it out.
CREATE TABLE feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page TEXT NOT NULL,
  about TEXT,
  text TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  done_at TEXT,
  done_by TEXT
);
