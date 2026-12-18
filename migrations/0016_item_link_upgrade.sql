-- When an item binds to its owner, and what a new copy costs to upgrade.
ALTER TABLE items ADD COLUMN link_behaviour TEXT;
ALTER TABLE items ADD COLUMN upgradable INTEGER;
ALTER TABLE items ADD COLUMN repairable INTEGER;
ALTER TABLE items ADD COLUMN upgrade_cost INTEGER;
