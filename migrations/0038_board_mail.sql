-- Shared email addresses for the board's offices, such as secretary@, and the archive of what comes to
-- them and goes out from them (docs/mail.md). Whole messages are in the private bucket (binding FILES);
-- these tables hold their words, who gets them, and what became of them. The app deletes none of it.

-- Who holds an address, and who held it before.
CREATE TABLE mail_holders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  office TEXT NOT NULL,          -- the part before the @, from the pack
  email TEXT NOT NULL,           -- their staff sign-in, which is also where copies go
  name TEXT NOT NULL,            -- the name people see on what they send
  started_at TEXT NOT NULL,
  started_by TEXT NOT NULL,
  ended_at TEXT,
  ended_by TEXT
);
CREATE UNIQUE INDEX mail_holders_now ON mail_holders (office, email) WHERE ended_at IS NULL;

CREATE TABLE mail_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,      -- goes in each message's References header, so answers find their way back
  office TEXT NOT NULL,
  subject TEXT NOT NULL,
  who TEXT NOT NULL,             -- who it's with, for the list
  started_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  waits INTEGER NOT NULL DEFAULT 1, -- 1 until someone answers or marks it done
  kept_to TEXT CHECK (kept_to IN ('board', 'admins')), -- empty: whoever holds the address, and whoever opens Board mail
  spam_at TEXT,
  about_kind TEXT,               -- the project or meeting it's filed with
  about_id TEXT
);
CREATE INDEX mail_threads_last ON mail_threads (last_at);
CREATE INDEX mail_threads_about ON mail_threads (about_kind, about_id);

CREATE TABLE mail_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES mail_threads (id),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  mime_id TEXT,                  -- its Message-ID header
  sent_on TEXT,                  -- its Date header, as written
  sender TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  reply_to TEXT,                 -- where answers go, when that isn't the sender
  to_list TEXT NOT NULL DEFAULT '[]',
  cc_list TEXT NOT NULL DEFAULT '[]',
  subject TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  cut INTEGER NOT NULL DEFAULT 0, -- 1 when the words here aren't all of it, and the original has the rest
  trusted INTEGER,               -- whether the sender's domain was confirmed; empty for what goes out
  stored TEXT UNIQUE,            -- the whole message in the private bucket; empty for one written in the app
  bytes INTEGER NOT NULL DEFAULT 0,
  files TEXT NOT NULL DEFAULT '[]', -- what came with it, and where each file is in the stored message
  at TEXT NOT NULL,
  read_at TEXT,                  -- when its words were taken out of the stored message
  read_tries INTEGER NOT NULL DEFAULT 0, -- counted before each try, because a very odd message can stop the site
  answers INTEGER REFERENCES mail_messages (id), -- for what goes out: the message it answers
  sent_by TEXT,                  -- for what goes out: who wrote it
  tried_at TEXT,                 -- when the site last tried to send it
  sent_at TEXT,
  error TEXT,                    -- why it didn't go out
  copied INTEGER NOT NULL DEFAULT 0, -- 1 once mail_copies has a line for everyone who gets a copy
  once_key TEXT UNIQUE           -- so one press, or one email that arrives twice, counts once
);
CREATE INDEX mail_messages_thread ON mail_messages (thread_id);
CREATE INDEX mail_messages_mime ON mail_messages (mime_id);
CREATE INDEX mail_messages_at ON mail_messages (at);

-- The copy of a message each person got. The token is in the address their Reply button writes to.
CREATE TABLE mail_copies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL REFERENCES mail_messages (id),
  email TEXT NOT NULL,
  token TEXT UNIQUE,             -- empty for a note with a link, which can't be answered
  at TEXT NOT NULL,
  ok INTEGER NOT NULL DEFAULT 0,
  tried_at TEXT,                 -- set just before it's sent, so two tries at once send one
  tries INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  UNIQUE (message_id, email)
);

-- The board can read the archive. A role the board has changed stays as it is: opening more to a person
-- is for an administrator to decide.
UPDATE staff_roles SET rev = rev + 1, access = json_set(access, '$.mail', 'look')
WHERE id = 'board' AND updated_at IS NULL AND json_valid(access) AND json_extract(access, '$.board') = 'change';
