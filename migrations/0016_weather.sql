-- Weather near the community, for the board calendar and the climate page (docs/climate.md).
-- scripts/weather.ts fills the first two tables from NOAA's records and refreshes them each
-- morning, so nothing in them is typed in by a person. The app only reads them.

-- One row per day with snow, hail or a flood report.
CREATE TABLE weather_days (
  day TEXT NOT NULL,                  -- YYYY-MM-DD. For snow, the morning the gauges were read
  kind TEXT NOT NULL CHECK (kind IN ('snow', 'hail', 'flood')),
  amount REAL NOT NULL,               -- snow: inches, the middle of the gauges; hail: the largest stone, in inches; flood: miles away
  detail TEXT NOT NULL,               -- JSON: each gauge's reading, or each report
  PRIMARY KEY (day, kind)
);

-- What the climate page shows, worked out from the whole record, one row per section.
CREATE TABLE weather_facts (
  id TEXT PRIMARY KEY,
  value TEXT NOT NULL,                -- JSON (src/weather.ts, WeatherFacts)
  through TEXT,                       -- the last day the numbers cover
  updated_at TEXT NOT NULL
);

-- What staff wrote about a day, such as what was billed for it. The latest one shows, and the
-- older ones stay as its history. An empty text means it was cleared.
CREATE TABLE weather_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  text TEXT NOT NULL,
  at TEXT NOT NULL,
  actor TEXT NOT NULL
);
CREATE INDEX weather_notes_day ON weather_notes (day, id);
