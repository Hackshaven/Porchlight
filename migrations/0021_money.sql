-- The board room's Money pages (docs/money.md): the reserve funds, the work they have to pay for, what
-- the insurance covers, and what's known about each bank account. Only staff can see or change any of
-- it. Balances and spending aren't here: those come from the manager's reports (0009_reports.sql).
-- An empty column means nobody has found that yet, and the pages say "Unknown" rather than guess.
-- Percents are in hundredths, so 125 is 1.25%. Changes are recorded in board_changes with the kinds
-- 'fund', 'work', 'cover' and 'account'.
CREATE TABLE money_funds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  accounts TEXT,                   -- the fund's accounts, as the manager's balance sheet numbers them
  held_cents INTEGER,              -- money in those accounts that isn't the fund's
  held_note TEXT,
  yearly_cents INTEGER,            -- what the budget puts in each year
  yearly_from INTEGER,             -- the first year of that amount
  rise_bp INTEGER,                 -- how much more goes in each year after
  interest_bp INTEGER,
  inflation_bp INTEGER,            -- how fast the price of the work rises
  study_on TEXT,                   -- YYYY-MM-DD: the last reserve study
  plan_cents INTEGER,              -- the balance that study planned for the start of plan_year
  plan_year INTEGER,
  links TEXT,
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1, -- goes up with every save, so two people can't write over each other
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- What a fund has to repair or replace, and when it comes around.
CREATE TABLE money_work (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fund_id INTEGER NOT NULL REFERENCES money_funds (id),
  name TEXT NOT NULL,
  cost_cents INTEGER,
  cost_year INTEGER,               -- the year that price is from
  next_year INTEGER,               -- when it's next due
  every_years INTEGER,             -- empty for work that comes once
  links TEXT,
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX money_work_by_fund ON money_work (fund_id, archived);

-- What the association's insurance does and doesn't cover. The policies themselves are contracts.
CREATE TABLE money_cover (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('yes', 'no', 'unknown')),
  limit_cents INTEGER,
  limit_note TEXT,
  deductible_cents INTEGER,
  deductible_bp INTEGER,           -- a share of the limit, as wind and hail deductibles often are
  deductible_note TEXT,
  checked_on TEXT,                 -- YYYY-MM-DD: when someone last held this row against the policy
  links TEXT,
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- What the balance sheet doesn't say about an account. `code` is its number there, or its name.
CREATE TABLE money_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  bank TEXT,
  rate_bp INTEGER,
  matures_on TEXT,                 -- YYYY-MM-DD
  spread TEXT CHECK (spread IN ('yes', 'no')), -- whether the bank spreads it among others, so all of it is insured
  links TEXT,
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
