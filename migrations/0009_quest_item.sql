-- An item the game hands over for the quest itself (a letter to carry), not a reward the player keeps.
ALTER TABLE quest_rewards ADD COLUMN quest_item INTEGER;
