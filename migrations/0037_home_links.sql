-- The suggested questions under the box on the home page (docs/answers.md). The pack's quickLinks are the
-- first ones, and show for as long as this table is empty. The first change on the staff desk copies them
-- in, and from then on this table is the list.

CREATE TABLE home_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,                -- what the button says
  href TEXT NOT NULL,                 -- the answer or page it opens
  from_month INTEGER,                 -- 1 to 12, the first month it shows, every year; empty means all year
  to_month INTEGER,                   -- 1 to 12, the last month it shows
  sort INTEGER NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0, -- kept when it's taken off, so an emptied list doesn't bring back the pack's
  changed_at TEXT NOT NULL,
  changed_by TEXT NOT NULL
);
