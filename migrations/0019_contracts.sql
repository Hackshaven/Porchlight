-- The board's vendor contracts (docs/board.md#contracts): what each is for, when it ends, how much
-- notice it takes and what it costs. Only staff can see or change any of it. An empty column means
-- nobody has found that in a document yet, and the pages say "Unknown" rather than guess.
-- Changes are recorded in board_changes with the kind 'contract'.
CREATE TABLE board_contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service TEXT NOT NULL,           -- what it's for, such as "Landscaping". Contracts for the same thing follow one another
  vendor TEXT NOT NULL,
  starts_on TEXT,                  -- YYYY-MM-DD
  ends_on TEXT,                    -- YYYY-MM-DD: the last day it covers
  at_end TEXT CHECK (at_end IN ('renews', 'ends', 'open')), -- renews by itself, ends unless both sides sign again, or has no end date
  notice_days INTEGER,             -- calendar days of notice it takes to end it
  notice TEXT,                     -- how notice is given, in the contract's words
  cost_cents INTEGER,              -- the price for one cost_per
  cost_per TEXT CHECK (cost_per IN ('month', 'quarter', 'year', 'term', 'varies')), -- term: the whole contract. varies: hourly or by the job
  cost_note TEXT,
  budget_line TEXT,                -- the lines it's paid from, as the manager's financial report numbers or names them
  paper TEXT NOT NULL DEFAULT 'none' CHECK (paper IN ('signed', 'unsigned', 'none')), -- the best copy the board has
  links TEXT,                      -- where the documents are kept, one per line
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1, -- goes up with every save, so a stale one is refused
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX board_contracts_by_service ON board_contracts (archived, service);
