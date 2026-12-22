-- A person says a quest is fully mapped; empty = still in progress.
ALTER TABLE quests ADD COLUMN mapped INTEGER;
