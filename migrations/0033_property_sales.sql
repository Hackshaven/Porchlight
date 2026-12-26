-- Deeds the county recorded for the homes here (docs/property.md). scripts/sales.ts copies them from the
-- county's public table once a month. No owner is named: the script never asks who bought or sold.
CREATE TABLE property_sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account TEXT NOT NULL,              -- the county's number for the home. The pack says which home it is
  paper TEXT NOT NULL,                -- the county's number for the recorded deed, or its day when it has none
  day TEXT NOT NULL,                  -- YYYY-MM-DD
  deed TEXT NOT NULL DEFAULT '',      -- the county's code for the kind of deed
  price_cents INTEGER,                -- empty when it was recorded without a price
  added_at TEXT NOT NULL,
  gone_at TEXT,                       -- set when the county no longer lists it
  -- What staff said about it. The script clears checked_on when the county changes the deed, and nothing else here.
  checked_on TEXT,
  checked_by TEXT,
  no_fee INTEGER NOT NULL DEFAULT 0,  -- 1 when no fee was due on it
  note TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1, -- goes up with every change, the county's included, so an old form can't write over a newer one
  UNIQUE (account, paper)
);

-- When the county's table was last read, which is news even when nothing changed.
CREATE TABLE property_reads (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL
);
