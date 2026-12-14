-- Item versions can differ in level, rarity, weight, price and stats; drops and quest rewards can name a version.
ALTER TABLE item_variants ADD COLUMN level INTEGER;
ALTER TABLE item_variants ADD COLUMN rarity TEXT;
ALTER TABLE item_variants ADD COLUMN weight INTEGER;
ALTER TABLE item_variants ADD COLUMN sell_price INTEGER;
ALTER TABLE drops ADD COLUMN variant TEXT;
ALTER TABLE quest_rewards ADD COLUMN variant TEXT;

CREATE TABLE item_variant_stats (
  item TEXT NOT NULL,
  variant TEXT NOT NULL,
  stat TEXT NOT NULL,
  value INTEGER NOT NULL,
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
  PRIMARY KEY (item, variant, stat)
) STRICT;
CREATE INDEX item_variant_stats_seq ON item_variant_stats (seq);

