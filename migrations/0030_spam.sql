-- A request someone on staff marked as spam (docs/requests.md, "Marking spam"). It is closed while it's
-- marked, so everything that leaves out closed requests leaves it out too. Both are empty otherwise.
ALTER TABLE requests ADD COLUMN spam_at TEXT;   -- when it was marked
ALTER TABLE requests ADD COLUMN spam_was TEXT;  -- its status before, to go back to
