-- What the site tells everyone: announcements on the home page, and the dates on the residents'
-- calendar (docs/news.md). Staff write both. Nothing from the board's own calendar shows by itself.

CREATE TABLE announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  show_from TEXT NOT NULL,            -- YYYY-MM-DD, the first day it shows
  show_until TEXT NOT NULL,           -- YYYY-MM-DD, the last day it shows
  draft INTEGER NOT NULL DEFAULT 1,   -- 1 until someone publishes it, and again when it's taken down
  rev INTEGER NOT NULL DEFAULT 1,     -- goes up with each save, so two people can't undo each other
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE public_dates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  on_date TEXT NOT NULL,              -- YYYY-MM-DD
  time TEXT NOT NULL DEFAULT '',      -- as written, such as "6 to 7 PM"; empty means all day
  place TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  board_date TEXT,                    -- the board calendar date it came from, to notice when that one moves
  rev INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX public_dates_by_day ON public_dates (on_date);
