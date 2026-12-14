-- Factions, item versions, dialogues, blocked cells, map descriptions, skill upgrades, teleport costs, needs by
-- class or option. Quest needs came only from the alidhan-tools import, which is run again afterwards.
DELETE FROM changes WHERE tbl = 'quest_step_needs';
DROP TABLE quest_step_needs;

ALTER TABLE maps ADD COLUMN description TEXT;
ALTER TABLE maps ADD COLUMN faction TEXT;
ALTER TABLE maps ADD COLUMN blocked TEXT;
ALTER TABLE items ADD COLUMN requires_allegiance INTEGER;
ALTER TABLE skills ADD COLUMN max_upgrades INTEGER;
ALTER TABLE quests ADD COLUMN faction TEXT;
ALTER TABLE shop_items ADD COLUMN variant TEXT;
ALTER TABLE teleports ADD COLUMN ap_cost INTEGER;
ALTER TABLE teleports ADD COLUMN gold_cost INTEGER;
ALTER TABLE quest_rewards ADD COLUMN faction TEXT;

CREATE TABLE factions (
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  image TEXT,
  event TEXT,
  edition TEXT,
  seen_at TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
) STRICT;
CREATE INDEX factions_seq ON factions (seq);

CREATE TABLE item_variants (
  item TEXT NOT NULL,
  variant TEXT NOT NULL,
  faction TEXT,
  image TEXT,
  description TEXT,
  event TEXT,
  edition TEXT,
  seen_at TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (item, variant)
) STRICT;
CREATE INDEX item_variants_seq ON item_variants (seq);

CREATE TABLE quest_step_needs (
  quest TEXT NOT NULL,
  step INTEGER NOT NULL,
  need INTEGER NOT NULL,
  class TEXT,
  choice INTEGER,
  option INTEGER,
  kind TEXT NOT NULL,
  target TEXT,
  quantity INTEGER,
  event TEXT,
  edition TEXT,
  seen_at TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (quest, step, need)
) STRICT;
CREATE INDEX quest_step_needs_seq ON quest_step_needs (seq);

CREATE TABLE dialogs (
  npc TEXT NOT NULL,
  dialog TEXT NOT NULL,
  text TEXT NOT NULL,
  opens INTEGER,
  quest TEXT,
  step INTEGER,
  event TEXT,
  edition TEXT,
  seen_at TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (npc, dialog)
) STRICT;
CREATE INDEX dialogs_seq ON dialogs (seq);

CREATE TABLE dialog_options (
  npc TEXT NOT NULL,
  dialog TEXT NOT NULL,
  option INTEGER NOT NULL,
  label TEXT NOT NULL,
  next TEXT,
  event TEXT,
  edition TEXT,
  seen_at TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (npc, dialog, option)
) STRICT;
CREATE INDEX dialog_options_seq ON dialog_options (seq);

