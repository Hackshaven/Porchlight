-- How many people use the site, what they open and how long they stay (docs/visits.md). Off until a pack
-- turns it on. A page is counted by its kind, never by an address that could lead back to someone, and
-- what people search for or ask is never kept.

-- Today's visits, one row each. `code` stands for a browser and can't be turned back into one once the
-- day's salt is gone. Both go when the day is over, and only the totals in visit_days stay.
CREATE TABLE visits_today (
  day TEXT NOT NULL,                  -- YYYY-MM-DD in the community's time zone
  code TEXT NOT NULL,
  nth INTEGER NOT NULL,               -- 1 for a browser's first visit that day; half an hour away starts another
  who TEXT NOT NULL CHECK (who IN ('visitor', 'board', 'manager')),
  pages INTEGER NOT NULL,
  first_at INTEGER NOT NULL,          -- seconds since 1970
  last_at INTEGER NOT NULL,
  PRIMARY KEY (day, code, nth)
);

-- What the codes of a day are made with, and how much was counted, so a flood of visits can't use up
-- what the database may write in a day.
CREATE TABLE visit_salts (
  day TEXT PRIMARY KEY,
  salt TEXT NOT NULL,
  counted INTEGER NOT NULL
);

-- One row for each day and each group of people, kept for good.
CREATE TABLE visit_days (
  day TEXT NOT NULL,
  who TEXT NOT NULL CHECK (who IN ('visitor', 'board', 'manager')),
  people INTEGER NOT NULL DEFAULT 0,  -- these columns are filled in when the day is over
  visits INTEGER NOT NULL DEFAULT 0,
  seconds INTEGER NOT NULL DEFAULT 0, -- from the first page of each visit to its last, added up
  one_page INTEGER NOT NULL DEFAULT 0, -- visits by length: a single page, then under 1, 5 and 15 minutes, then longer
  under_1 INTEGER NOT NULL DEFAULT 0,
  under_5 INTEGER NOT NULL DEFAULT 0,
  under_15 INTEGER NOT NULL DEFAULT 0,
  longer INTEGER NOT NULL DEFAULT 0,
  counts TEXT NOT NULL DEFAULT '{}',  -- JSON: {"page:faq":12,"did:request":2}, added to as the day goes
  PRIMARY KEY (day, who)
);

-- The days each person with a staff sign-in came to the site, by name. Only administrators see it, and
-- the staff desk says so. Kept for two years.
CREATE TABLE staff_days (
  day TEXT NOT NULL,
  email TEXT NOT NULL,
  who TEXT NOT NULL CHECK (who IN ('board', 'manager')),
  pages INTEGER NOT NULL DEFAULT 0,
  changes INTEGER NOT NULL DEFAULT 0, -- times they saved something on the staff desk
  PRIMARY KEY (day, email)
);
