-- Which filed transcript a meeting's minutes were drafted from (board_filed), so that whoever checks
-- them can read what was said (docs/minutes.md). Null for minutes written by hand and older drafts.
ALTER TABLE board_minutes ADD COLUMN filed_id INTEGER;
