-- The document library: copies of the community's public documents, split into
-- passages for search with page and section citations. scripts/build-library.ts
-- writes the SQL that fills these tables from the community pack on each deploy.
-- The originals stay wherever the community keeps them (source_url).

CREATE TABLE library_documents (
  id TEXT PRIMARY KEY,             -- for example 'bylaws'
  title TEXT NOT NULL,
  kind TEXT NOT NULL,              -- governing, policy, form, guide, reference, minutes, other
  summary TEXT,
  note TEXT,                       -- something to know first, shown above the text
  source_label TEXT,
  source_url TEXT,                 -- the original, for checking
  text_from TEXT NOT NULL,         -- pdf-text, ocr, markdown, typed
  pages INTEGER,                   -- null for documents cited by heading
  parts TEXT,                      -- JSON list of {from, to, label} page ranges
  sort INTEGER NOT NULL DEFAULT 0,
  loaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE library_passages (
  id INTEGER PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES library_documents(id),
  page INTEGER,
  section TEXT,
  seq INTEGER NOT NULL,
  text TEXT NOT NULL
);

CREATE INDEX library_passages_by_page ON library_passages(document_id, page, seq);

-- Full-text index over the passages. "porter" lets "painting" find "paint".
-- The loader rebuilds it after replacing the passages.
CREATE VIRTUAL TABLE library_search USING fts5(
  text,
  section,
  content = 'library_passages',
  content_rowid = 'id',
  tokenize = 'porter unicode61 remove_diacritics 2'
);

-- Small facts about the loaded library, such as a hash of what was loaded.
CREATE TABLE library_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
