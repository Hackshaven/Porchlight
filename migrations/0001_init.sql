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

-- A request from an owner or resident. The person gets a private tracking link;
-- only a SHA-256 hash of its secret is stored, so the table alone can't open it.
CREATE TABLE requests (
  id TEXT PRIMARY KEY,             -- for example M-0007 (maintenance), A-0003 (architectural)
  kind TEXT NOT NULL CHECK (kind IN ('maintenance', 'architectural', 'records', 'question', 'concern', 'other')),
  tracking_hash TEXT NOT NULL UNIQUE,
  home_id TEXT REFERENCES homes(id),
  opened_by TEXT REFERENCES people(id),
  where_text TEXT,                 -- address or place as the person wrote it, until homes are linked
  part_id TEXT,                    -- a maintenance part from the community pack, when one fits
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  urgency TEXT NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine', 'soon', 'urgent')),
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewing', 'waiting', 'scheduled', 'decided', 'closed')),
  assigned_to TEXT,                -- 'manager', 'board', 'committee'
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  closed_at TEXT
);

-- Everything that happens to a request. Public events show on the tracking page;
-- internal notes never do.
CREATE TABLE request_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES requests(id),
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  actor TEXT NOT NULL,             -- 'requester', or the staff member's email
  kind TEXT NOT NULL CHECK (kind IN ('opened', 'message', 'reply', 'note', 'status', 'clock')),
  public INTEGER NOT NULL DEFAULT 0,
  detail TEXT
);

-- Human-readable request numbers, one counter per prefix.
CREATE TABLE counters (
  prefix TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

-- Legal and community deadlines. A clock starts on the event its rule names.
CREATE TABLE clocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES requests(id),
  rule_id TEXT NOT NULL,           -- a law pack clock id, or a community clock such as 'architectural-decision'
  label TEXT NOT NULL,
  citation TEXT,
  started_on TEXT NOT NULL,        -- YYYY-MM-DD in the community's time zone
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
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT
);

CREATE INDEX requests_by_home ON requests(home_id);
CREATE INDEX requests_open ON requests(status, created_at);
CREATE INDEX request_events_by_request ON request_events(request_id, at);
CREATE INDEX clocks_by_request ON clocks(request_id);
CREATE INDEX clocks_due ON clocks(due_on) WHERE stopped_on IS NULL;
