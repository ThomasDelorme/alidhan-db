-- A kill gives no gold: the field only ever held 0.
ALTER TABLE mobs DROP COLUMN gold;
DELETE FROM game_values WHERE row_table = 'mobs' AND field = 'gold';
