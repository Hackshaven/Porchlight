-- The manager's monthly reports, the questions they raise and the summaries of meeting packets
-- (docs/reports.md). Only staff can see any of it. The files themselves are never kept here, and
-- neither are pages about owners.

-- One row per report added. A second one for the same month is a new version; the last one counts.
CREATE TABLE board_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('financial', 'management')),
  period TEXT NOT NULL,            -- YYYY-MM
  as_of TEXT NOT NULL,             -- YYYY-MM-DD: the day the figures are as of, or the report's date
  data TEXT NOT NULL,              -- JSON: what was read (src/financials.ts, src/management.ts)
  source TEXT,                     -- where the original is kept, an https address
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  created_by TEXT NOT NULL,
  removed_at TEXT,
  removed_by TEXT
);
CREATE INDEX board_reports_by_period ON board_reports (kind, period, id);

-- Questions for the manager. The checks suggest them; a row exists only once a person has kept one,
-- left it out or written their own. Nothing here is sent by the app.
CREATE TABLE board_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,        -- the check that raised it, so it's never suggested twice
  text TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('kept', 'dropped', 'asked', 'answered')),
  answer TEXT,
  asked_on TEXT,                   -- YYYY-MM-DD
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_by TEXT NOT NULL
);
CREATE INDEX board_questions_by_status ON board_questions (status, id);

-- A meeting packet's one-page summary. An AI's draft stays a draft until a person has checked it.
CREATE TABLE board_packets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_id TEXT NOT NULL,        -- the calendar date it's for (board_items, kind 'date')
  summary TEXT NOT NULL,           -- headings, points and page numbers as plain text
  docs TEXT NOT NULL DEFAULT '[]', -- JSON: each document's name and the pages used
  source TEXT,                     -- where the packet is kept, an https address
  drafted_by TEXT NOT NULL CHECK (drafted_by IN ('ai', 'person')),
  revision INTEGER NOT NULL DEFAULT 1, -- goes up with every save, so a stale one is refused
  status TEXT NOT NULL CHECK (status IN ('draft', 'checked')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_by TEXT NOT NULL,
  checked_at TEXT,
  checked_by TEXT,
  removed_at TEXT,
  removed_by TEXT
);
CREATE INDEX board_packets_by_meeting ON board_packets (meeting_id, id);
