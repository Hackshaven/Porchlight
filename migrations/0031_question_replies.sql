-- What the manager writes back to a question the board sent (docs/reports.md, "The manager's side").
-- It is kept apart from board_questions.answer, which is the board's own record and which the manager
-- never sees.

-- The manager's own words.
ALTER TABLE board_questions ADD COLUMN reply TEXT;
-- When the reply, or a file with it, last came, and from whom.
ALTER TABLE board_questions ADD COLUMN reply_at TEXT;
ALTER TABLE board_questions ADD COLUMN reply_by TEXT;
-- 1 once the manager says that's the whole answer. 0 again when the board is still waiting for more.
ALTER TABLE board_questions ADD COLUMN reply_done INTEGER NOT NULL DEFAULT 0;
-- 1 for a file the manager sent. The manager can't open the others.
ALTER TABLE board_question_files ADD COLUMN from_reply INTEGER NOT NULL DEFAULT 0;
