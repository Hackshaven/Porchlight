-- The knowledge base: the community's questions and answers, once staff bring them in to edit
-- them on the desk (docs/answers.md). Until then the site reads them from the pack's faq.md.

-- One row per question. Its text is in answer_versions, so nothing staff save is ever lost.
CREATE TABLE answers (
  id TEXT PRIMARY KEY,             -- its address after /faq/, such as guest-parking
  live_version INTEGER,            -- the text the site shows; empty when it isn't on the site
  draft_version INTEGER,           -- newer text that isn't published yet
  checked_on TEXT,                 -- YYYY-MM-DD: when someone last made sure it's still right
  checked_by TEXT,
  check_on TEXT,                   -- YYYY-MM-DD: when to look at it again
  sort INTEGER NOT NULL DEFAULT 0, -- the order the questions came in, which also orders the topics
  rev INTEGER NOT NULL DEFAULT 0,  -- goes up with every change, so a button on an old page does nothing
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Every text an answer has had. Written once and never changed.
CREATE TABLE answer_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  answer_id TEXT NOT NULL REFERENCES answers(id),
  save_id TEXT NOT NULL,           -- the save it came from, which can hold many answers
  question TEXT NOT NULL,
  topic TEXT NOT NULL,
  body TEXT NOT NULL,              -- Markdown
  tags TEXT NOT NULL DEFAULT '[]',     -- JSON lists, from here down
  words TEXT NOT NULL DEFAULT '[]',    -- other words people might search for; not shown on the page
  homes TEXT NOT NULL DEFAULT '[]',    -- ids of the kinds of homes it's for; empty means every home
  sources TEXT NOT NULL DEFAULT '[]',  -- where the answer comes from, one line each
  check_on TEXT,                   -- the next check to set when this text is published
  how TEXT NOT NULL CHECK (how IN ('file', 'typed', 'helper', 'restored')),  -- 'helper': it began as an AI draft
  at TEXT NOT NULL,
  actor TEXT NOT NULL
);
CREATE INDEX answer_versions_by_answer ON answer_versions (answer_id, id);
CREATE INDEX answer_versions_by_save ON answer_versions (save_id);

-- What staff did with each answer, and when.
CREATE TABLE answer_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  answer_id TEXT NOT NULL REFERENCES answers(id),
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  what TEXT NOT NULL CHECK (what IN ('published', 'drafted', 'dropped', 'hidden', 'checked', 'dated')),
  version_id INTEGER
);
CREATE INDEX answer_log_by_answer ON answer_log (answer_id, id);

-- What readers chose to send: a question nobody has answered, or a problem with an answer.
-- No name, address or contact detail is asked for or kept.
CREATE TABLE answer_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  answer_id TEXT,                  -- the answer it's about; empty for a new question
  text TEXT NOT NULL,
  at TEXT NOT NULL,
  done_at TEXT,
  done_by TEXT
);
CREATE INDEX answer_notes_open ON answer_notes (done_at, id);
