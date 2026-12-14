// Initial values of the admin-managed lists, from what our tools record today.

export const SEED: Record<string, string[]> = {
  classes: ['Archer', 'Magicien', 'Moine'],
  stats: ['vitality', 'strength', 'accuracy', 'swiftness', 'magic', 'wisdom'],
  item_categories: ['gear', 'potion', 'object', 'questObject'],
  slots: ['HEAD', 'TORSO', 'LEGS', 'FEET', 'RIGHT_HAND', 'LEFT_HAND', 'BOTH_HANDS', 'OTHER'],
  weapon_types: ['MELEE', 'RANGED', 'MAGIC', 'MINING', 'SKINNING'],
  rarities: ['COMMON'],
  jobs: ['BLACKSMITH', 'TAILOR', 'ALCHEMIST', 'TANNER', 'JEWELER', 'COOKER', 'GUNSMITH'],
  job_grades: ['DEBUTANT', 'APPRENTI'],
  skill_types: ['attack', 'alteration', 'heal', 'passive', 'trap'],
  danger_levels: ['NORMAL', 'HARD', 'DEADLY'],
  npc_roles: [
    'questNpc', 'merchant', 'guard', 'innkeeper', 'conveyor', 'craftsman', 'instructor', 'banker', 'arena',
    'registrar', 'auctionNpc', 'specialNpc', 'blacksmith',
  ],
  drop_tiers: ['common', 'rare', 'very_rare'],
  sources: ['alidhan-tools', 'ali-wiki', 'aika', 'admin'],
};
