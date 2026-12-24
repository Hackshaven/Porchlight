-- What the AI suggested for a request when someone on staff asked (docs/requests.md): how to sort it,
-- and a first draft of a reply. A person uses it or not. It goes away once a reply is posted or the
-- request is closed or kept to the board.
CREATE TABLE request_suggestions (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  kind TEXT NOT NULL CHECK (kind IN ('maintenance', 'architectural', 'records', 'question', 'concern', 'other')),
  urgency TEXT NOT NULL CHECK (urgency IN ('routine', 'soon', 'urgent')),
  part_id TEXT,
  -- Why, in one sentence.
  why TEXT,
  -- 1 when the request may describe a danger right now.
  danger INTEGER NOT NULL DEFAULT 0,
  -- The language the request is written in, when that isn't English.
  language TEXT,
  -- The draft, with citations like [2]. Empty when the AI wrote none.
  reply TEXT,
  -- The passages it was given, as JSON: how each is named and where it can be read.
  sources TEXT NOT NULL DEFAULT '[]',
  model TEXT NOT NULL,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  -- The newest entry in the request's history that it read, to tell when more has been said.
  read_to INTEGER NOT NULL
);
