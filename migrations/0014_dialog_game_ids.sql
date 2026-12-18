-- The game's ids in a conversation: a dialogue with answers carries its step id, each answer its own id.
ALTER TABLE dialogs ADD COLUMN step_id TEXT;
ALTER TABLE dialog_options ADD COLUMN option_id TEXT;
