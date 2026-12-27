-- The dues planner (docs/dues.md): what each home would pay for a budget. The rules are a community's
-- own, so they're rows here and not code: the kinds of homes it has, and the groups its costs fall
-- into, each with who pays and how it's split. A plan is one year's budget, made of lines that each
-- belong to a group. Only staff can see or change any of it, and no owner is named. Percents are in
-- hundredths, so 125 is 1.25%. Changes are recorded in board_changes with the kinds 'homes', 'group',
-- 'plan' and 'line'.
CREATE TABLE money_homes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  homes INTEGER NOT NULL,          -- how many there are
  feet INTEGER,                    -- one home's square feet, for costs that go by size
  part INTEGER,                    -- one home's share of ownership, in millionths of a percent: 684900 is 0.6849%
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1, -- goes up with every save, so two people can't write over each other
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE money_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  split TEXT NOT NULL CHECK (split IN ('each', 'feet', 'share')),
  shares TEXT NOT NULL,            -- JSON by money_homes.id, for the homes that pay: {"3": {"pays": 7500, "covers": true}}
  source TEXT,                     -- where the rule comes from
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE money_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL,
  name TEXT,                       -- what sets it apart from another plan for the same year
  every TEXT NOT NULL CHECK (every IN ('month', 'quarter', 'half', 'year')), -- how often dues are billed
  rise_bp INTEGER,                 -- how much costs go up each year, for the years after it
  before_dues TEXT,                -- JSON by money_homes.id: what one home pays the year before, each time, in cents
  note TEXT,
  adopted_on TEXT,                 -- YYYY-MM-DD: when the board adopted it. Empty for a draft
  kept TEXT,                       -- JSON: the homes and groups as they were that day, so later changes to the rules leave it alone
  revision INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE money_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id INTEGER NOT NULL REFERENCES money_plans (id),
  name TEXT NOT NULL,
  flow TEXT NOT NULL CHECK (flow IN ('cost', 'income')), -- income is what lowers the dues, such as interest
  group_id INTEGER REFERENCES money_groups (id),
  cents INTEGER,                   -- for the year
  was_cents INTEGER,               -- the year before
  heading TEXT,                    -- what it's counted under on the page for owners
  accounts TEXT,                   -- its lines in the manager's report, by number or name
  fund_id INTEGER REFERENCES money_funds (id), -- the reserve fund the money goes to
  rise_bp INTEGER,                 -- how much it goes up each year, when that isn't the plan's
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX money_lines_by_plan ON money_lines (plan_id, archived);
