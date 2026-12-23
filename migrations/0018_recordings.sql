-- The recording of a meeting, kept in the private file bucket while its minutes are being checked
-- (docs/minutes.md). One at a time for a meeting, and deleted when the board's approval is recorded.
CREATE TABLE board_recordings (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT '', -- told from the sound file's own bytes
  start INTEGER NOT NULL DEFAULT 0,      -- where the sound starts in the stored form (src/recordings.ts)
  bytes INTEGER NOT NULL DEFAULT 0,      -- how long the sound is
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  ready_at TEXT,                         -- empty while it's on its way in, or if it never arrived whole
  removed_at TEXT,
  removed_by TEXT
);
CREATE INDEX board_recordings_by_meeting ON board_recordings (meeting_id);
