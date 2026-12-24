-- The board room's Records pages (docs/records.md): what owners get each year, and their requests to
-- see the association's records. Only staff can see or change any of it, and nothing here is shown to
-- owners. Changes are recorded in board_changes with the kinds 'disclosure' (item_id is "2027/budget",
-- or "2027" for how that year's were given to owners) and 'records'.

-- Where each thing owners have to get stands for a fiscal year, named by the calendar year it starts in.
-- The things themselves are in the law pack and board.json. With no row, nobody has looked at it yet.
CREATE TABLE disclosure_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL,
  item TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('ready', 'missing', 'none')),
  links TEXT,
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1, -- goes up with every save, so two people can't write over each other
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  UNIQUE (year, item)
);

-- How and when a year's were given to owners.
CREATE TABLE disclosure_years (
  year INTEGER PRIMARY KEY,
  shared_on TEXT,                  -- YYYY-MM-DD
  way TEXT,                        -- one of the ways in the law pack or board.json
  place TEXT,                      -- the web address, or where the binder is
  told_on TEXT,                    -- YYYY-MM-DD: when owners were told where to look
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- An owner's request to see records, and the answer. One that came in on the site keeps its number
-- here, and one that came by email, letter or in person has none.
CREATE TABLE records_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT UNIQUE REFERENCES requests (id),
  asked_on TEXT NOT NULL,          -- YYYY-MM-DD: the day the association got it
  due_on TEXT,                     -- worked out from the law pack's clock when it was saved
  who TEXT,
  what TEXT NOT NULL,
  came TEXT CHECK (came IN ('site', 'email', 'letter', 'certified', 'hand')),
  outcome TEXT NOT NULL CHECK (outcome IN ('open', 'given', 'partly', 'withheld', 'nothing', 'withdrawn')),
  answered_on TEXT,
  gave TEXT,                       -- what they saw or got, and how
  held TEXT,                       -- ids of the law pack's reasons for what was held back, with commas between
  held_note TEXT,
  fee_cents INTEGER,
  links TEXT,
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX records_requests_by_day ON records_requests (archived, asked_on);
