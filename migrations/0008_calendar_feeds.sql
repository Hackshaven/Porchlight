-- Secret links that calendar apps follow to keep the board calendar up to date (docs/board.md).
-- Only a hash of each link's secret is kept, so a link can't be read back from the database: a
-- lost link is turned off and a new one made.
CREATE TABLE calendar_feeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,                -- whose link it is, such as a director's name
  only_meetings INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  created_by TEXT NOT NULL,
  last_used_at TEXT,                  -- updated at most once an hour
  turned_off_at TEXT,
  turned_off_by TEXT
);
