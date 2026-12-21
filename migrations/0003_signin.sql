-- Resident sign-in: a one-time code and link by email, then a session cookie.
-- Only SHA-256 hashes of the secrets are stored, so the tables alone can't sign anyone in.

-- One email with a code and a link. The code works only in the browser that asked for it
-- (its cookie is part of the code's hash); the link works anywhere, once.
CREATE TABLE signin_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,             -- lowercased
  link_hash TEXT NOT NULL UNIQUE,
  browser_hash TEXT NOT NULL UNIQUE,
  code_hash TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,        -- YYYY-MM-DDTHH:MM:SSZ
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX signin_attempts_by_email ON signin_attempts(email, created_at);
CREATE INDEX signin_attempts_by_time ON signin_attempts(created_at);
CREATE INDEX sessions_by_person ON sessions(person_id);
CREATE INDEX requests_by_person ON requests(opened_by, created_at);
CREATE INDEX memberships_by_home ON memberships(home_id);
