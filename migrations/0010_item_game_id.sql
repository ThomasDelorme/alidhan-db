-- A piece of equipment is keyed `<name slug>-<code>`, the code computed from its image and bonuses; the number of
-- its game template is kept beside it.
ALTER TABLE items ADD COLUMN game_id TEXT;
