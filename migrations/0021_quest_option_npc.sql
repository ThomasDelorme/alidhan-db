-- An option can be an NPC to go to, or a chest (the game makes them NPCs), not only an answer.
ALTER TABLE quest_options ADD COLUMN npc TEXT;
