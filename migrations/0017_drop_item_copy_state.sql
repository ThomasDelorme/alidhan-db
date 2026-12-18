-- Whether a copy can be upgraded or repaired depends on its wear, not on the item.
ALTER TABLE items DROP COLUMN upgradable;
ALTER TABLE items DROP COLUMN repairable;
