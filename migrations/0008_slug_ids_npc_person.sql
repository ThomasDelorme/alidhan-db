-- Quests and skills are keyed by the slug of their name, the game's id kept beside it; NPCs placed in several
-- maps under several game ids share a `person`.
ALTER TABLE quests ADD COLUMN game_id TEXT;
ALTER TABLE skills ADD COLUMN game_id TEXT;
ALTER TABLE npcs ADD COLUMN person TEXT;
