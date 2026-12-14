-- Quests: rewards by step, option, class or random pool; choices with options; several NPCs per step;
-- excluded quests. The quest rows came only from the alidhan-tools import, which is run again afterwards.
DELETE FROM changes WHERE tbl IN ('quests', 'quest_givers', 'quest_steps', 'quest_step_npcs', 'quest_step_needs', 'quest_choices', 'quest_options', 'quest_rewards', 'quest_prereqs');
DROP TABLE quest_prereqs;
DROP TABLE quest_rewards;
DROP TABLE quest_choices;
DROP TABLE quest_step_needs;
DROP TABLE quest_steps;
DROP TABLE quest_givers;
DROP TABLE quests;

CREATE TABLE quests (
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  min_level INTEGER,
  repeatable INTEGER,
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
CREATE INDEX quests_seq ON quests (seq);

CREATE TABLE quest_givers (
  quest TEXT NOT NULL,
  npc TEXT NOT NULL,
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
  PRIMARY KEY (quest, npc)
) STRICT;
CREATE INDEX quest_givers_seq ON quest_givers (seq);

CREATE TABLE quest_steps (
  quest TEXT NOT NULL,
  step INTEGER NOT NULL,
  text TEXT,
  npc TEXT,
  choice INTEGER,
  option INTEGER,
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
  PRIMARY KEY (quest, step)
) STRICT;
CREATE INDEX quest_steps_seq ON quest_steps (seq);

CREATE TABLE quest_step_npcs (
  quest TEXT NOT NULL,
  step INTEGER NOT NULL,
  npc TEXT NOT NULL,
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
  PRIMARY KEY (quest, step, npc)
) STRICT;
CREATE INDEX quest_step_npcs_seq ON quest_step_npcs (seq);

CREATE TABLE quest_step_needs (
  quest TEXT NOT NULL,
  step INTEGER NOT NULL,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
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
  PRIMARY KEY (quest, step, kind, target)
) STRICT;
CREATE INDEX quest_step_needs_seq ON quest_step_needs (seq);

CREATE TABLE quest_choices (
  quest TEXT NOT NULL,
  choice INTEGER NOT NULL,
  step INTEGER,
  kind TEXT NOT NULL,
  question TEXT,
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
  PRIMARY KEY (quest, choice)
) STRICT;
CREATE INDEX quest_choices_seq ON quest_choices (seq);

CREATE TABLE quest_options (
  quest TEXT NOT NULL,
  choice INTEGER NOT NULL,
  option INTEGER NOT NULL,
  label TEXT NOT NULL,
  correct INTEGER,
  next_step INTEGER,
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
  PRIMARY KEY (quest, choice, option)
) STRICT;
CREATE INDEX quest_options_seq ON quest_options (seq);

CREATE TABLE quest_rewards (
  quest TEXT NOT NULL,
  reward INTEGER NOT NULL,
  step INTEGER,
  choice INTEGER,
  option INTEGER,
  class TEXT,
  pool INTEGER,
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
  PRIMARY KEY (quest, reward)
) STRICT;
CREATE INDEX quest_rewards_seq ON quest_rewards (seq);

CREATE TABLE quest_prereqs (
  quest TEXT NOT NULL,
  required TEXT NOT NULL,
  kind TEXT NOT NULL,
  reason TEXT,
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
  PRIMARY KEY (quest, required)
) STRICT;
CREATE INDEX quest_prereqs_seq ON quest_prereqs (seq);

