-- Where an announcement or a date is on the map (docs/news.md). `spots` is a JSON list of keys of
-- places and homes on the pack's map, such as "dog-park"; an empty list keeps it off the map.
-- `pin` is the kind of pin it gets there: event, work, snow or news.

ALTER TABLE announcements ADD COLUMN spots TEXT NOT NULL DEFAULT '[]';
ALTER TABLE announcements ADD COLUMN pin TEXT NOT NULL DEFAULT '';
ALTER TABLE public_dates ADD COLUMN spots TEXT NOT NULL DEFAULT '[]';
ALTER TABLE public_dates ADD COLUMN pin TEXT NOT NULL DEFAULT '';
