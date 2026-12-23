-- Forms made from the community pack's forms.json (docs/forms.md). The questions live in the pack;
-- what people answer lives only here.

-- The answers behind a request that came in on a form. The request's own body holds the same words
-- as plain text; this keeps each question with its answer. Written once and never changed.
CREATE TABLE request_answers (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  form_id TEXT NOT NULL,           -- the pack's id for the form
  answers TEXT NOT NULL            -- JSON: [{ id, label, type, value }], worded as the person saw them
);

-- A form staff started from a template: one event, one question. It keeps its own copy of the
-- questions, so changing the pack never changes a form people are already answering.
CREATE TABLE form_starts (
  key TEXT PRIMARY KEY,            -- its address after /forms/, such as rsvp/summer-picnic
  template_id TEXT NOT NULL,
  title TEXT NOT NULL,
  details TEXT,                    -- what staff wrote for this one: when, where, why
  form TEXT NOT NULL,              -- JSON: the template as it was, with staff's wording
  closes_on TEXT,                  -- YYYY-MM-DD in the community's time zone; open through that day
  closed_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);

-- One filled-in form that isn't a request, such as an RSVP.
CREATE TABLE form_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_key TEXT NOT NULL,          -- form_starts.key, or the pack's id for a form that is always open
  person_id TEXT REFERENCES people(id),
  home_id TEXT REFERENCES homes(id),   -- set only on forms that take one answer per home
  added_by TEXT,                   -- the staff member who typed it in; empty when the person sent it
  name TEXT,
  place TEXT,
  email TEXT,
  phone TEXT,
  answers TEXT NOT NULL,           -- JSON, as in request_answers
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  removed_at TEXT,
  removed_by TEXT
);
CREATE INDEX form_answers_by_form ON form_answers (form_key, id);
-- One answer per home, or per signed-in person where homes aren't asked. A later one replaces it.
CREATE UNIQUE INDEX form_answers_one_per_home ON form_answers (form_key, home_id) WHERE home_id IS NOT NULL AND removed_at IS NULL;
CREATE UNIQUE INDEX form_answers_one_per_person ON form_answers (form_key, person_id) WHERE home_id IS NULL AND person_id IS NOT NULL AND removed_at IS NULL;
