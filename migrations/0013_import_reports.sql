-- Whether a change came from an import (what a tool saw) or from a person. Until now our tools were the only importers.
ALTER TABLE changes ADD COLUMN import INTEGER;
UPDATE changes SET import = 1 WHERE source IN ('alidhan-tools', 'ali-wiki');
CREATE INDEX changes_field ON changes (tbl, key, field, seq);

-- What each tool last reported for a corrected field: one row per tool, no more `follow`.
CREATE TABLE game_values_new (
  row_table TEXT NOT NULL,
  row_key TEXT NOT NULL,
  field TEXT NOT NULL,
  source TEXT NOT NULL,
  value TEXT,
  previous TEXT,
  seen_at TEXT,
  open INTEGER,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (row_table, row_key, field, source)
) STRICT;
INSERT INTO game_values_new (row_table, row_key, field, source, value, previous, open, created_at, created_by, updated_at, contributor, seq, deleted)
  SELECT row_table, row_key, field, 'alidhan-tools', value, previous, open, created_at, created_by, updated_at, contributor, seq, deleted FROM game_values;
DROP TABLE game_values;
ALTER TABLE game_values_new RENAME TO game_values;
CREATE INDEX game_values_seq ON game_values (seq);
