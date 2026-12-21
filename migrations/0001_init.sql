-- Porchlight records database (Cloudflare D1). Phase 1 turns this on.
-- Records about real people live only here and in private storage, never in any repo.

CREATE TABLE homes (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,             -- for example "Building 5, unit 2"
  home_type TEXT NOT NULL,         -- matches community.homeTypes[].id
  paint_group TEXT,                -- matches paint.groups[].id
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE people (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  phone TEXT,
  directory_opt_in INTEGER NOT NULL DEFAULT 0,  -- phone and email stay private unless the person opts in
  language TEXT NOT NULL DEFAULT 'en',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Who belongs to which home, and what they may see. Staff roles come from Cloudflare Access.
CREATE TABLE memberships (
  person_id TEXT NOT NULL REFERENCES people(id),
  home_id TEXT REFERENCES homes(id),
  role TEXT NOT NULL CHECK (role IN ('owner', 'resident', 'director', 'officer', 'manager', 'committee', 'admin')),
  verified_at TEXT,                -- set when matched to the manager's owner list
  PRIMARY KEY (person_id, role, home_id)
);

CREATE TABLE requests (
  id TEXT PRIMARY KEY,             -- for example R-142, A-031, P-008
  kind TEXT NOT NULL CHECK (kind IN ('maintenance', 'architectural', 'records', 'question', 'complaint', 'status_letter', 'other')),
  home_id TEXT REFERENCES homes(id),
  opened_by TEXT REFERENCES people(id),
  title TEXT NOT NULL,
  body TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  assigned_to TEXT,                -- 'manager', 'board', 'committee'
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE request_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES requests(id),
  at TEXT NOT NULL DEFAULT (datetime('now')),
  actor TEXT,
  event TEXT NOT NULL,             -- 'opened', 'complete', 'note', 'draft_reply', 'sent', 'decided', 'closed'
  detail TEXT
);

-- Legal and community deadlines. A clock starts on the event its rule names.
CREATE TABLE clocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT REFERENCES requests(id),
  rule_id TEXT NOT NULL,           -- a law pack or community clock id
  started_on TEXT NOT NULL,
  due_on TEXT NOT NULL,
  stopped_on TEXT
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('public', 'owners', 'board', 'restricted')),
  r2_key TEXT NOT NULL,
  source TEXT,                     -- where it came from, such as a Drive file id
  published_on TEXT
);

CREATE TABLE decisions (
  id TEXT PRIMARY KEY,
  meeting_date TEXT,
  motion TEXT NOT NULL,
  result TEXT,                     -- recorded by people, never by the AI
  related_request TEXT REFERENCES requests(id),
  minutes_document TEXT REFERENCES documents(id)
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT
);

CREATE INDEX requests_by_home ON requests(home_id);
CREATE INDEX clocks_due ON clocks(due_on) WHERE stopped_on IS NULL;
