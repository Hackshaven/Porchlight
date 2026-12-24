-- Who may use the staff desk, and what each role opens there (docs/accounts.md). The people named in
-- the STAFF_EMAILS and REQUEST_STAFF_EMAILS settings aren't here: they get in whatever this holds.

CREATE TABLE staff_roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  about TEXT NOT NULL DEFAULT '',
  access TEXT NOT NULL,               -- JSON: {"requests":"change","board":"look"}; an area left out is closed
  rev INTEGER NOT NULL DEFAULT 1,     -- goes up with each save, so two people can't undo each other
  updated_at TEXT,
  updated_by TEXT
);

CREATE TABLE staff_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,         -- lowercase
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,                 -- staff_roles.id
  notices INTEGER NOT NULL DEFAULT 0, -- 1 to get the emails about requests
  listed INTEGER NOT NULL DEFAULT 0,  -- 1 when the app put the address on the sign-in list, so it may take it off
  added_at TEXT NOT NULL,
  added_by TEXT NOT NULL,
  seen_on TEXT,                       -- YYYY-MM-DD, the last day they opened the desk
  ended_at TEXT,                      -- set when their access was taken away
  ended_by TEXT,
  rev INTEGER NOT NULL DEFAULT 1
);

-- Whose turn it is to change Cloudflare's sign-in list. Saving the list replaces all of it, so changes go one at a time.
CREATE TABLE signin_list_turn (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  holder TEXT NOT NULL,
  until INTEGER NOT NULL              -- seconds since 1970; after this the turn is over, whatever happened
);

-- 'admin' opens everything, whatever is written here, and can't be changed (src/roles.ts).
INSERT INTO staff_roles (id, name, about, access) VALUES
  ('admin', 'Administrator', 'Decides who else gets in.', '{}'),
  ('board', 'Board member', 'For directors.',
    '{"requests":"change","private":"change","reviews":"change","people":"change","answers":"change","news":"change","forms":"change","map":"change","board":"change","money":"change"}'),
  ('manager', 'Community manager', 'For the management company. Never sees a request sent to only the board.', '{"requests":"change"}'),
  ('review', 'Review committee', 'For people who review changes to homes and aren''t on the board.', '{"reviews":"change"}'),
  ('look', 'Look only', 'For someone about to join the board.',
    '{"requests":"look","reviews":"look","people":"look","answers":"look","news":"look","forms":"look","map":"look","board":"look","money":"look"}');
