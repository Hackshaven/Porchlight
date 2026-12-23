-- Photos and PDFs that came with an answer from the manager, such as a signed contract
-- (docs/reports.md). The files are in the same private R2 bucket as the ones sent with requests
-- (binding FILES), under questions/. Only staff can open them.
CREATE TABLE board_question_files (
  id TEXT PRIMARY KEY,             -- random, also the last part of the R2 key
  question_id INTEGER NOT NULL REFERENCES board_questions(id),
  name TEXT NOT NULL,              -- from the file's own name, tidied, so two contracts can be told apart
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'pdf')),
  content_type TEXT NOT NULL,      -- from the file's own bytes, never from the browser
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  removed_at TEXT,                 -- the row stays; the stored copy is deleted
  removed_by TEXT
);
CREATE INDEX board_question_files_by_question ON board_question_files (question_id, created_at);
