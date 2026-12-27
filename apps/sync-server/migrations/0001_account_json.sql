-- One logical private account JSON, atomically committed as revisioned chunks
-- to retain the existing document capacity within D1's per-row limit.
CREATE TABLE IF NOT EXISTS account_heads (
  account_key TEXT PRIMARY KEY NOT NULL,
  revision TEXT NOT NULL,
  part_count INTEGER NOT NULL CHECK (part_count BETWEEN 1 AND 128)
);
CREATE TABLE IF NOT EXISTS account_parts (
  account_key TEXT NOT NULL,
  revision TEXT NOT NULL,
  part_index INTEGER NOT NULL CHECK (part_index >= 0),
  body TEXT NOT NULL,
  PRIMARY KEY (account_key, revision, part_index)
);
