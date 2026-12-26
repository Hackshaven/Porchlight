-- Neighbor cards, Lend a hand and messages between neighbors (docs/neighbors.md). All of it is
-- optional for each person, and off until a pack has community.neighbors.

-- What someone chose to say about themselves. One each, and blank until they write it.
CREATE TABLE neighbor_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT NOT NULL UNIQUE REFERENCES people(id),
  name TEXT NOT NULL DEFAULT '',        -- a first name or a nickname
  block INTEGER NOT NULL DEFAULT 0,     -- the barn quilt that stands in for a photo (src/quilts.ts)
  color INTEGER NOT NULL DEFAULT 0,
  place TEXT NOT NULL DEFAULT '',       -- a street or a kind of home, never a house number
  ask TEXT NOT NULL DEFAULT '',
  likes TEXT NOT NULL DEFAULT '[]',     -- JSON: ["Gardening","fly fishing"]
  pets TEXT NOT NULL DEFAULT '',
  langs TEXT NOT NULL DEFAULT '',
  off TEXT NOT NULL DEFAULT '[]',       -- JSON: the lines they keep to themselves, such as ["pets"]
  shared_at TEXT,                       -- set while neighbors can see it
  note TEXT NOT NULL DEFAULT '',        -- what someone checking reports took down, until its owner has read it
  unlinked_at TEXT,                     -- when they were first seen without a home here. It goes a year later.
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- An ask or an offer in Lend a hand. It comes down by itself after its last day.
CREATE TABLE neighbor_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT NOT NULL REFERENCES people(id),
  kind TEXT NOT NULL CHECK (kind IN ('ask', 'offer')),
  title TEXT NOT NULL,
  more TEXT NOT NULL DEFAULT '',
  until TEXT NOT NULL,                  -- YYYY-MM-DD, the last day it shows
  created_at TEXT NOT NULL
);

-- What two neighbors write to each other. Each pair has one conversation, with the lower id first.
CREATE TABLE neighbor_talks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  a_id TEXT NOT NULL REFERENCES people(id),
  b_id TEXT NOT NULL REFERENCES people(id),
  started_by TEXT NOT NULL,
  a_seen INTEGER NOT NULL DEFAULT 0,    -- the last message each has seen
  b_seen INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  closed_at TEXT,                       -- set when someone checking reports closed it
  UNIQUE (a_id, b_id)
);
CREATE TABLE neighbor_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  talk_id INTEGER NOT NULL REFERENCES neighbor_talks(id),
  from_id TEXT NOT NULL,
  about TEXT NOT NULL DEFAULT '',       -- the title of the post it answers
  body TEXT NOT NULL,
  at TEXT NOT NULL
);

-- person_id hides their card from other_id, and other_id can't write to them.
CREATE TABLE neighbor_blocks (
  person_id TEXT NOT NULL,
  other_id TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (person_id, other_id)
);

-- Something a neighbor reported. It keeps a copy of the words, since they may be gone before anyone looks.
CREATE TABLE neighbor_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('card', 'line', 'post', 'talk')),
  ref INTEGER NOT NULL,                 -- the card, post or conversation it is about
  field TEXT NOT NULL DEFAULT '',       -- for a line: ask, likes, pets or langs
  text TEXT NOT NULL,
  why TEXT NOT NULL,
  person_id TEXT NOT NULL,              -- whose words they are
  name TEXT NOT NULL,                   -- what neighbors called them that day
  by_person TEXT NOT NULL,              -- who reported it. No page shows this.
  hides INTEGER NOT NULL DEFAULT 1,     -- 1 while it waits: nobody sees the thing until someone has looked
  at TEXT NOT NULL,
  settled_at TEXT,
  settled_by TEXT,
  outcome TEXT CHECK (outcome IN ('off', 'back'))
);

-- Words people typed for "Things you enjoy", once someone checking has decided about them: offered to
-- everyone, left on the card, or turned away.
CREATE TABLE neighbor_words (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word TEXT NOT NULL UNIQUE COLLATE NOCASE,
  state TEXT NOT NULL CHECK (state IN ('listed', 'left', 'blocked')),
  at TEXT NOT NULL,
  by TEXT NOT NULL
);

-- People who can't share, post or write for now.
CREATE TABLE neighbor_stops (
  person_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  at TEXT NOT NULL,
  by TEXT NOT NULL
);

-- Emails about messages and reports, to cap how many go out in an hour. No addresses and no words.
-- Each has its row before it's sent, so two at once can't both take the last place.
CREATE TABLE neighbor_mail (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  ok INTEGER NOT NULL,
  error TEXT
);

CREATE INDEX neighbor_posts_by_person ON neighbor_posts(person_id);
CREATE INDEX neighbor_talks_by_b ON neighbor_talks(b_id);
CREATE INDEX neighbor_messages_by_talk ON neighbor_messages(talk_id, id);
CREATE INDEX neighbor_messages_by_sender ON neighbor_messages(from_id, at);
CREATE INDEX neighbor_reports_open ON neighbor_reports(settled_at, kind);
CREATE INDEX neighbor_mail_by_time ON neighbor_mail(at);
