-- What staff bring into the board room from their own email and recordings, and the minutes written
-- from it (docs/minutes.md). An item is private to one person until they file it.

-- A person's private address to forward email to. Whoever knows it can only add to that person's
-- inbox, never read it, so the secret part is kept as it is and its owner can look it up again.
CREATE TABLE intake_addresses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,             -- the staff member's sign-in email
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  turned_off_at TEXT
);
CREATE INDEX intake_addresses_by_owner ON intake_addresses (owner, id);

-- What waits in each person's inbox. Every query names the owner. Filing or deleting an item deletes its row.
CREATE TABLE intake_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('email', 'recording', 'notes')),
  title TEXT NOT NULL,
  sender TEXT,                     -- who it's from, as the message says
  forwarder TEXT,                  -- for email someone forwarded: the address that sent it here
  sent_on TEXT,                    -- YYYY-MM-DD
  text TEXT NOT NULL,
  attachments TEXT NOT NULL DEFAULT '[]', -- JSON: names of files that came with it and weren't kept
  via TEXT NOT NULL CHECK (via IN ('email', 'added')),
  trusted INTEGER,                 -- for email: 1 when the domain it was sent here from was confirmed, 0 when it wasn't
  cut INTEGER NOT NULL DEFAULT 0,  -- 1 when it was too long to keep whole
  received_at TEXT NOT NULL
);
CREATE INDEX intake_items_by_owner ON intake_items (owner, id);

-- What a person filed: a copy they looked over, with names taken out, that all staff can read.
-- Taking one off the board room empties its text and keeps the row.
CREATE TABLE board_filed (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('email', 'recording', 'notes')),
  title TEXT NOT NULL,
  sender TEXT,
  sent_on TEXT,
  text TEXT NOT NULL,
  about_kind TEXT NOT NULL CHECK (about_kind IN ('project', 'date')),
  about_id TEXT NOT NULL,          -- the project or meeting it's filed under (board_items)
  filed_at TEXT NOT NULL,
  filed_by TEXT NOT NULL,
  removed_at TEXT,
  removed_by TEXT
);
CREATE INDEX board_filed_by_item ON board_filed (about_kind, about_id, id);

-- A meeting's minutes. An AI's draft stays a draft until a person has checked it, and it becomes the
-- approved minutes only when a person records that the board approved it.
CREATE TABLE board_minutes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_id TEXT NOT NULL,        -- the calendar date it's for (board_items, kind 'date')
  details TEXT NOT NULL,           -- JSON: the time, the place and who was there
  text TEXT NOT NULL,              -- topics, motions and action items as plain text
  drafted_by TEXT NOT NULL CHECK (drafted_by IN ('ai', 'person')),
  revision INTEGER NOT NULL DEFAULT 1, -- goes up with every save, so a stale one is refused
  status TEXT NOT NULL CHECK (status IN ('draft', 'checked', 'approved')),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  checked_at TEXT,
  checked_by TEXT,
  approved_on TEXT,                -- YYYY-MM-DD: the meeting where the board approved them
  approved_at TEXT,
  approved_by TEXT,                -- who recorded the approval
  meeting_title TEXT,              -- the meeting's name and day when the board approved them, so a change
  meeting_date TEXT,               -- to the calendar later doesn't change approved minutes
  removed_at TEXT,
  removed_by TEXT
);
CREATE INDEX board_minutes_by_meeting ON board_minutes (meeting_id, id);
