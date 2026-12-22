-- Quests as a graph: who holds each role, where each step and answer leads, what an answer costs, and a step's text
-- with each NPC.
ALTER TABLE quest_steps ADD COLUMN role INTEGER;
ALTER TABLE quest_steps ADD COLUMN position INTEGER;
ALTER TABLE quest_steps ADD COLUMN outcome TEXT;
ALTER TABLE quest_steps ADD COLUMN next_step INTEGER;
ALTER TABLE quest_steps ADD COLUMN fixed_name INTEGER;
ALTER TABLE quest_options ADD COLUMN outcome TEXT;

CREATE TABLE quest_roles (
  quest TEXT NOT NULL,
  role INTEGER NOT NULL,
  name TEXT,
  gives INTEGER,
  event TEXT,
  edition TEXT,
  seen_at TEXT,
  to_check TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (quest, role)
) STRICT;
CREATE INDEX quest_roles_seq ON quest_roles (seq);

CREATE TABLE quest_role_npcs (
  quest TEXT NOT NULL,
  role INTEGER NOT NULL,
  npc TEXT NOT NULL,
  seen INTEGER,
  faction TEXT,
  event TEXT,
  edition TEXT,
  seen_at TEXT,
  to_check TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (quest, role, npc)
) STRICT;
CREATE INDEX quest_role_npcs_seq ON quest_role_npcs (seq);

CREATE TABLE quest_step_texts (
  quest TEXT NOT NULL,
  step INTEGER NOT NULL,
  npc TEXT NOT NULL,
  text TEXT NOT NULL,
  event TEXT,
  edition TEXT,
  seen_at TEXT,
  to_check TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (quest, step, npc)
) STRICT;
CREATE INDEX quest_step_texts_seq ON quest_step_texts (seq);

CREATE TABLE quest_option_needs (
  quest TEXT NOT NULL,
  choice INTEGER NOT NULL,
  option INTEGER NOT NULL,
  need INTEGER NOT NULL,
  class TEXT,
  kind TEXT NOT NULL,
  target TEXT,
  quantity INTEGER,
  event TEXT,
  edition TEXT,
  seen_at TEXT,
  to_check TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  contributor INTEGER,
  seq INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (quest, choice, option, need)
) STRICT;
CREATE INDEX quest_option_needs_seq ON quest_option_needs (seq);

-- « Allégeance à Zelandra »: yes goes on, no changes nothing.
CREATE TABLE _known AS
  SELECT o.quest, o.choice, o.option, IIF(o.option = 0, 'next', 'stay') AS outcome, json_array(o.quest, o.choice, o.option) AS k
  FROM quest_options o JOIN quests q ON q.id = o.quest
  WHERE q.id = '6' AND q.name = 'Allégeance à Zelandra' AND o.choice = 0 AND o.option IN (0, 1) AND o.deleted = 0;
INSERT INTO changes (tbl, key, field, old, new, source, at, batch, import)
  SELECT 'quest_options', k, 'outcome', NULL, outcome, 'admin', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration-0019', 0 FROM _known;
UPDATE quest_options SET outcome = _known.outcome, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    seq = (SELECT max(seq) FROM changes c WHERE c.tbl = 'quest_options' AND c.key = _known.k)
  FROM _known WHERE quest_options.quest = _known.quest AND quest_options.choice = _known.choice AND quest_options.option = _known.option;
DROP TABLE _known;
