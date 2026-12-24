-- Architectural reviews (docs/reviews.md): what reviewers checked on a request, what each of them
-- thinks, the decision a person recorded, and the letter that told the owner.

-- What staff said about the request itself, and the AI's first read of it when someone asked for one.
CREATE TABLE reviews (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  -- The kinds of change, as a JSON list, when staff set them. Otherwise they come from the form's answers.
  changes TEXT,
  home_type TEXT,
  ai_text TEXT,
  -- The passages the AI was given, as JSON: how each is named and where it can be read.
  ai_sources TEXT,
  ai_model TEXT,
  ai_at TEXT,
  ai_by TEXT
);

-- One answer for each line of the pack's checklists (reviews.json). The latest one stands.
CREATE TABLE review_checks (
  request_id TEXT NOT NULL REFERENCES requests(id),
  item_id TEXT NOT NULL,
  answer TEXT NOT NULL CHECK (answer IN ('yes', 'no', 'na')),
  note TEXT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  PRIMARY KEY (request_id, item_id)
);

-- What each reviewer thinks, for the others to read. It is never the decision.
CREATE TABLE review_views (
  request_id TEXT NOT NULL REFERENCES requests(id),
  who TEXT NOT NULL,
  view TEXT NOT NULL CHECK (view IN ('approve', 'conditions', 'deny', 'unsure', 'aside')),
  comment TEXT,
  at TEXT NOT NULL,
  PRIMARY KEY (request_id, who)
);

-- Decisions, as a person recorded them. One made before this site was in use has no request.
CREATE TABLE review_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT REFERENCES requests(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('approved', 'conditions', 'part', 'denied')),
  -- The kinds of change, as a JSON list.
  changes TEXT NOT NULL DEFAULT '[]',
  -- The change in one line, for the list of past decisions.
  about TEXT NOT NULL,
  place TEXT,
  decided_on TEXT NOT NULL,
  -- Where or how it was decided, and the vote, in words.
  how TEXT,
  vote TEXT,
  conditions TEXT,
  reasons TEXT,
  variance TEXT,
  finish_by TEXT,
  -- Where an earlier decision was found, such as a letter in the archive.
  source TEXT,
  -- The letter to the owner. Changing the decision empties it, so it's written again from the new one.
  letter TEXT,
  sent_at TEXT,
  sent_by TEXT,
  -- Whether the letter's email went out, 1 or 0. Empty when none was tried.
  emailed INTEGER,
  finished_on TEXT,
  -- Goes up with every change, and never repeats among one request's decisions, so an old form can't act on a new one.
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  -- Set when the request was taken up again, or an earlier decision was entered by mistake.
  replaced_at TEXT,
  replaced_by TEXT,
  replaced_why TEXT
);
-- A request has one decision that stands.
CREATE UNIQUE INDEX review_decisions_standing ON review_decisions(request_id) WHERE request_id IS NOT NULL AND replaced_at IS NULL;
CREATE INDEX review_decisions_by_day ON review_decisions(decided_on);
