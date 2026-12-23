-- Requests only the board sees (docs/requests.md, "Only the board"). A requests-only sign-in, such as
-- a community manager's, never sees one: not in its list, not at its address, and no email about it.
-- 'sender': the person who sent it chose that, and staff can't undo it. 'board': the board did.
ALTER TABLE requests ADD COLUMN board_only TEXT CHECK (board_only IN ('sender', 'board'));
