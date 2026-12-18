-- A dialogue's places move to their own table, one row per quest; its order goes. Answers are keyed by the game's id.

CREATE TABLE dialog_places (
  npc TEXT NOT NULL,
  dialog TEXT NOT NULL,
  quest TEXT NOT NULL,
  step INTEGER,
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
  PRIMARY KEY (npc, dialog, quest)
) STRICT;
CREATE INDEX dialog_places_seq ON dialog_places (seq);

-- Places kept: those not deduced by a tool.
CREATE TABLE _kept AS
  SELECT npc, dialog, quest, step, seen_at, source, created_at, created_by, updated_at, contributor, json_array(npc, dialog, quest) AS k
  FROM dialogs WHERE deleted = 0 AND quest IS NOT NULL AND (to_check IS NULL OR to_check NOT LIKE 'Place dans la quête déduite%');
INSERT INTO changes (tbl, key, field, old, new, contributor, source, at, batch, import)
  SELECT 'dialog_places', k, '*', NULL, 'created', contributor, source, updated_at, 'migration-0018', 1 FROM _kept;
INSERT INTO changes (tbl, key, field, old, new, contributor, source, at, batch, import)
  SELECT 'dialog_places', k, 'step', NULL, step, contributor, source, updated_at, 'migration-0018', 1 FROM _kept WHERE step IS NOT NULL;
INSERT INTO dialog_places (npc, dialog, quest, step, seen_at, source, created_at, created_by, updated_at, contributor, seq)
  SELECT npc, dialog, quest, step, seen_at, source, created_at, created_by, updated_at, contributor,
    (SELECT max(seq) FROM changes c WHERE c.tbl = 'dialog_places' AND c.key = _kept.k) FROM _kept;

-- A place a person removed stays removed: a deleted row, so an import does not bring it back.
CREATE TABLE _removed AS
  SELECT json_extract(c.key, '$[0]') AS npc, json_extract(c.key, '$[1]') AS dialog, c.old AS quest, c.contributor, c.at,
    json_array(json_extract(c.key, '$[0]'), json_extract(c.key, '$[1]'), c.old) AS k
  FROM changes c JOIN dialogs d ON c.key = json_array(d.npc, d.dialog)
  WHERE c.tbl = 'dialogs' AND c.field = 'quest' AND c.import = 0 AND c.new IS NULL AND c.old IS NOT NULL AND d.quest IS NULL
    AND c.seq = (SELECT max(seq) FROM changes x WHERE x.tbl = 'dialogs' AND x.key = c.key AND x.field = 'quest');
INSERT INTO changes (tbl, key, field, old, new, contributor, source, at, batch, import)
  SELECT 'dialog_places', k, '*', NULL, 'created', contributor, 'admin', at, 'migration-0018', 0 FROM _removed;
INSERT INTO changes (tbl, key, field, old, new, contributor, source, at, batch, import)
  SELECT 'dialog_places', k, 'deleted', 0, 1, contributor, 'admin', at, 'migration-0018', 0 FROM _removed;
INSERT INTO dialog_places (npc, dialog, quest, source, created_at, created_by, updated_at, contributor, seq, deleted)
  SELECT npc, dialog, quest, 'admin', at, contributor, at, contributor,
    (SELECT max(seq) FROM changes c WHERE c.tbl = 'dialog_places' AND c.key = _removed.k), 1 FROM _removed;

UPDATE dialogs SET to_check = NULL WHERE to_check LIKE 'Place dans la quête déduite%';
ALTER TABLE dialogs DROP COLUMN quest;
ALTER TABLE dialogs DROP COLUMN step;
ALTER TABLE dialogs DROP COLUMN "order";
DELETE FROM game_values WHERE row_table = 'dialogs' AND field IN ('quest', 'step', 'order');

-- Answers by the game's id; the ones without (all deleted) go. History follows the new key.
CREATE TABLE dialog_options_new (
  npc TEXT NOT NULL,
  dialog TEXT NOT NULL,
  option_id TEXT NOT NULL,
  label TEXT NOT NULL,
  next TEXT,
  quest TEXT,
  choice INTEGER,
  quest_option INTEGER,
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
  PRIMARY KEY (npc, dialog, option_id)
) STRICT;
INSERT INTO dialog_options_new (npc, dialog, option_id, label, next, quest, choice, quest_option, event, edition, seen_at, to_check,
  source, created_at, created_by, updated_at, contributor, seq, deleted)
  SELECT npc, dialog, option_id, label, next, quest, choice, quest_option, event, edition, seen_at, to_check,
    source, created_at, created_by, updated_at, contributor, seq, deleted FROM dialog_options WHERE option_id IS NOT NULL;
UPDATE changes SET key = (SELECT json_array(o.npc, o.dialog, o.option_id) FROM dialog_options o WHERE json_array(o.npc, o.dialog, o.option) = changes.key)
  WHERE tbl = 'dialog_options' AND key IN (SELECT json_array(npc, dialog, option) FROM dialog_options WHERE option_id IS NOT NULL);
DELETE FROM changes WHERE tbl = 'dialog_options' AND field = 'option_id'
  AND key IN (SELECT json_array(npc, dialog, option_id) FROM dialog_options WHERE option_id IS NOT NULL);
DROP TABLE dialog_options;
ALTER TABLE dialog_options_new RENAME TO dialog_options;
CREATE INDEX dialog_options_seq ON dialog_options (seq);
DROP TABLE _kept;
DROP TABLE _removed;
