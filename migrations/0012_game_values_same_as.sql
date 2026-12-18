-- A field a person changed keeps the game's later values for review; rows said to be the same or different.
CREATE TABLE game_values (
  row_table TEXT NOT NULL,
  row_key TEXT NOT NULL,
  field TEXT NOT NULL,
  value TEXT,
  previous TEXT,
  open INTEGER,
  follow INTEGER,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (row_table, row_key, field)
) STRICT;
CREATE INDEX game_values_seq ON game_values (seq);

CREATE TABLE same_as (
  row_table TEXT NOT NULL,
  row_key TEXT NOT NULL,
  other_key TEXT NOT NULL,
  verdict TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (row_table, row_key, other_key)
) STRICT;
CREATE INDEX same_as_seq ON same_as (seq);

