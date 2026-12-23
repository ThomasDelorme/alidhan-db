// Single source of truth for the tables: validation, the SQL migration and GET /v1/schema derive from it.

export type FieldType = 'text' | 'longtext' | 'int' | 'bool' | 'date' | 'datetime';

export interface Field {
  type: FieldType;
  required?: boolean;
  /** Key of a row in another table (single-column key). */
  ref?: string;
  /** Value of an admin-managed list (table `lists`). */
  list?: string;
  /** Fixed values, defined here rather than by admins. */
  enum?: readonly string[];
  /** The referenced table depends on another field's value; `''` = no reference. */
  refBy?: { field: string; tables: Record<string, string> };
  pattern?: RegExp;
  min?: number;
  /** A dialogue's id: the database computes it from the text, a writer may give `{ text }` instead. */
  dialog?: true;
  /** Set by an admin only, never by a tool or an import. */
  manual?: true;
}

/** A composite reference: `cols` maps local fields to the parent's key fields. */
export interface Parent {
  table: string;
  cols: Record<string, string>;
  /** Skip the check when this local field is empty (`''` or null). */
  unlessEmpty?: string;
}

export interface Table {
  key: string[];
  fields: Record<string, Field>;
  /** Who may write: content is open to contributors, the rest to admins. */
  write: 'contributor' | 'admin';
  /** Content rows also carry source, seen_at, event and edition. */
  content: boolean;
  parents?: Parent[];
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// An item: the game's id with its kind once known (the numbers of each kind overlap), the slug of its name until then.
const ITEM_ID = /^(?:(?:gear|potion|object|questObject):[0-9]+|[a-z0-9]+(?:-[a-z0-9]+)*)$/;
const GAME_ID = /^[A-Za-z0-9_-]+$/;
const NPC_ID = /^[A-Za-z]+:[0-9]+$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const slug = (extra: Partial<Field> = {}): Field => ({ type: 'text', pattern: SLUG, ...extra });
const gameId = (extra: Partial<Field> = {}): Field => ({ type: 'text', pattern: GAME_ID, ...extra });
const text = (extra: Partial<Field> = {}): Field => ({ type: 'text', ...extra });
const long = (extra: Partial<Field> = {}): Field => ({ type: 'longtext', ...extra });
const int = (extra: Partial<Field> = {}): Field => ({ type: 'int', ...extra });
const nat = (extra: Partial<Field> = {}): Field => ({ type: 'int', min: 0, ...extra });
const ref = (table: string, extra: Partial<Field> = {}): Field => ({ type: 'text', ref: table, ...extra });
const dialogId = (): Field => ({ type: 'text', pattern: SLUG, dialog: true });
const list = (name: string, extra: Partial<Field> = {}): Field => ({ type: 'text', list: name, ...extra });

/** What a quest can ask for or give besides items. */
const RESOURCES = ['xp', 'gold', 'ap', 'mp', 'honor'] as const;

export const LISTS = [
  'classes', 'stats', 'item_categories', 'slots', 'weapon_types', 'rarities', 'jobs', 'job_grades',
  'skill_types', 'danger_levels', 'npc_roles', 'drop_tiers', 'sources', 'link_behaviours',
] as const;

export const TABLES: Record<string, Table> = {
  // Admin data
  lists: {
    key: ['list', 'value'], write: 'admin', content: false,
    fields: { list: { type: 'text', enum: LISTS }, value: text({ pattern: /^[\p{L}\p{N}_-]+$/u }), label: text() },
  },
  events: {
    key: ['id'], write: 'admin', content: false,
    fields: { id: slug(), name: text({ required: true }), kind: { type: 'text', enum: ['event', 'season'], required: true } },
  },
  event_editions: {
    key: ['id'], write: 'admin', content: false,
    fields: { id: slug(), event: ref('events', { required: true }), start: { type: 'date', required: true }, end: { type: 'date' } },
  },
  updates: {
    key: ['date'], write: 'admin', content: false,
    fields: { date: { type: 'date' }, name: text({ required: true }), notes: long(), build: text() },
  },

  // What each tool's imports last reported for a field a person corrected, written by the server (JSON values):
  // `value` the latest, `previous` the one before. `open`: it differs from the correction and waits for a person.
  game_values: {
    key: ['row_table', 'row_key', 'field', 'source'], write: 'admin', content: false,
    fields: {
      row_table: text(), row_key: text(), field: text(), source: text(), value: long(), previous: long(),
      seen_at: { type: 'datetime' }, open: { type: 'bool' },
    },
  },
  // Two rows of a table said by a person to be the same thing (`same`: `row_key` was merged into `other_key`, and the
  // imports write to `other_key`) or different (`different`: not proposed again).
  same_as: {
    key: ['row_table', 'row_key', 'other_key'], write: 'contributor', content: false,
    fields: { row_table: text(), row_key: text(), other_key: text(), verdict: { type: 'text', enum: ['same', 'different'], required: true } },
  },

  // Content
  zones: {
    key: ['id'], write: 'contributor', content: true,
    fields: { id: slug(), name: text({ required: true }) },
  },
  factions: {
    key: ['id'], write: 'contributor', content: true,
    fields: { id: slug(), name: text({ required: true }), description: long(), image: text() },
  },
  // `blocked`, `free`: one bit per cell (cell y × width + x, bit i of byte i >> 3, low bit first), in base64. A cell in
  // neither has not been seen yet.
  // `faction`: the territory the map belongs to.
  maps: {
    key: ['id'], write: 'contributor', content: true,
    fields: {
      id: gameId(), name: text({ required: true }), description: long(), zone: ref('zones'), faction: ref('factions'),
      width: nat(), height: nat(), image: text(), reduced_xp: { type: 'bool' }, blocked: long({ pattern: BASE64 }),
      free: long({ pattern: BASE64 }),
    },
  },
  map_variants: {
    key: ['map', 'variant'], write: 'contributor', content: true,
    fields: { map: ref('maps'), variant: slug(), image: text(), trigger_quest: ref('quests') },
  },
  mobs: {
    key: ['id'], write: 'contributor', content: true,
    fields: {
      id: slug(), name: text({ required: true }), variant: text(), description: long(), level: nat(), hp: nat(),
      damage: text(), danger: list('danger_levels'), respawn_seconds: nat(), image: text(),
    },
  },
  npcs: {
    key: ['id'], write: 'contributor', content: true,
    fields: {
      id: text({ pattern: NPC_ID }), name: text({ required: true }), description: long(), map: ref('maps'),
      x: nat(), y: nat(), map_icon: text(), portrait: text(), person: slug(),
    },
  },
  items: {
    key: ['id'], write: 'contributor', content: true,
    fields: {
      id: { type: 'text', pattern: ITEM_ID }, game_id: gameId(), name: text({ required: true }), description: long(), image: text(), category: list('item_categories'),
      slot: list('slots'), weapon_type: list('weapon_types'), class: list('classes'), level: nat(), rarity: list('rarities'),
      weight: nat(), sell_price: nat(), effect: text(), requires_allegiance: { type: 'bool' },
      link_behaviour: list('link_behaviours'), upgrade_cost: nat(),
    },
  },
  // A version of the item under the same name (a faction's colour, another stat profile): its fields and its stats
  // replace the item's, the rest is shared.
  item_variants: {
    key: ['item', 'variant'], write: 'contributor', content: true,
    fields: {
      item: ref('items'), variant: slug(), faction: ref('factions'), image: text(), description: long(), level: nat(),
      rarity: list('rarities'), weight: nat(), sell_price: nat(),
    },
  },
  item_variant_stats: {
    key: ['item', 'variant', 'stat'], write: 'contributor', content: true,
    fields: { item: ref('items'), variant: slug(), stat: list('stats'), value: int({ required: true }) },
    parents: [{ table: 'item_variants', cols: { item: 'item', variant: 'variant' } }],
  },
  skills: {
    key: ['id'], write: 'contributor', content: true,
    fields: {
      id: slug(), game_id: gameId(), name: text({ required: true }), rank: nat(), class: list('classes'), type: list('skill_types'),
      description: long(), ap_cost: nat(), mana_cost: nat(), cooldown: nat(), range: nat(), min_level: nat(),
      max_upgrades: nat(), image: text(),
    },
  },
  quests: {
    key: ['id'], write: 'contributor', content: true,
    fields: {
      id: slug(), game_id: gameId(), name: text({ required: true }), description: long(), min_level: nat(), repeatable: { type: 'bool' },
      faction: ref('factions'), mapped: { type: 'bool', manual: true },
    },
  },
  recipes: {
    key: ['id'], write: 'contributor', content: true,
    fields: {
      id: gameId(), item: ref('items', { required: true }), quantity: nat(), job: list('jobs'), grade: list('job_grades'),
      level: nat(), ap_cost: nat(), duration: nat(),
    },
  },

  // Links
  item_stats: {
    key: ['item', 'stat'], write: 'contributor', content: true,
    fields: { item: ref('items'), stat: list('stats'), value: int({ required: true }) },
  },
  spawns: {
    key: ['mob', 'map', 'x', 'y', 'variant'], write: 'contributor', content: true,
    fields: { mob: ref('mobs'), map: ref('maps'), x: nat(), y: nat(), variant: text(), group_size: nat() },
    parents: [{ table: 'map_variants', cols: { map: 'map', variant: 'variant' }, unlessEmpty: 'variant' }],
  },
  drops: {
    key: ['mob', 'item'], write: 'contributor', content: true,
    fields: { mob: ref('mobs'), item: ref('items'), tier: list('drop_tiers'), variant: text() },
    parents: [{ table: 'item_variants', cols: { item: 'item', variant: 'variant' }, unlessEmpty: 'variant' }],
  },
  warps: {
    key: ['map', 'x', 'y', 'variant'], write: 'contributor', content: true,
    fields: {
      map: ref('maps'), x: nat(), y: nat(), variant: text(), to_map: ref('maps', { required: true }),
      to_x: nat(), to_y: nat(), min_level: nat(),
    },
    parents: [{ table: 'map_variants', cols: { map: 'map', variant: 'variant' }, unlessEmpty: 'variant' }],
  },
  npc_roles: {
    key: ['npc', 'role'], write: 'contributor', content: true,
    fields: { npc: ref('npcs'), role: list('npc_roles') },
  },
  shop_items: {
    key: ['npc', 'item'], write: 'contributor', content: true,
    fields: { npc: ref('npcs'), item: ref('items'), price: nat(), variant: text() },
    parents: [{ table: 'item_variants', cols: { item: 'item', variant: 'variant' }, unlessEmpty: 'variant' }],
  },
  teleports: {
    key: ['npc', 'to_map'], write: 'contributor', content: true,
    fields: {
      npc: ref('npcs'), to_map: ref('maps'), min_level: nat(), max_level: nat(), mp_cost: nat(), ap_cost: nat(), gold_cost: nat(),
    },
  },
  trainers: {
    key: ['npc', 'skill'], write: 'contributor', content: true,
    fields: { npc: ref('npcs'), skill: ref('skills'), price: nat(), min_level: nat() },
  },
  recipe_ingredients: {
    key: ['recipe', 'item'], write: 'contributor', content: true,
    fields: { recipe: ref('recipes'), item: ref('items'), quantity: nat({ required: true }) },
  },
  recipe_teachers: {
    key: ['recipe', 'npc'], write: 'contributor', content: true,
    fields: { recipe: ref('recipes'), npc: ref('npcs'), price: nat() },
  },
  quest_givers: {
    key: ['quest', 'npc'], write: 'contributor', content: true,
    fields: { quest: ref('quests'), npc: ref('npcs') },
  },
  // Who speaks in the quest: one role may be held by several NPCs (a guard per faction). `gives`: it offers the quest.
  quest_roles: {
    key: ['quest', 'role'], write: 'contributor', content: true,
    fields: { quest: ref('quests'), role: nat(), name: text(), gives: { type: 'bool' } },
  },
  // `seen`: true when seen in this quest, false when known not to hold the role, empty when to confirm.
  // `faction`: the players it speaks to, when it is not its map's.
  quest_role_npcs: {
    key: ['quest', 'role', 'npc'], write: 'contributor', content: true,
    fields: { quest: ref('quests'), role: nat(), npc: ref('npcs'), seen: { type: 'bool' }, faction: ref('factions') },
    parents: [{ table: 'quest_roles', cols: { quest: 'quest', role: 'role' } }],
  },
  // Steps on one path only carry the choice and option that lead to them. `position`: the reading order (empty: the
  // step's number). Then comes the following step, `next_step` if given, or the end (`outcome`).
  // `fixed_name`: the NPC named in the text stays the same whoever holds the role.
  quest_steps: {
    key: ['quest', 'step'], write: 'contributor', content: true,
    fields: {
      quest: ref('quests'), step: nat(), text: long(), npc: ref('npcs'), choice: nat(), option: nat(), role: nat(),
      position: nat(), outcome: { type: 'text', enum: ['next', 'end'] }, next_step: nat(), fixed_name: { type: 'bool' },
    },
    parents: [
      { table: 'quest_options', cols: { quest: 'quest', choice: 'choice', option: 'option' }, unlessEmpty: 'option' },
      { table: 'quest_roles', cols: { quest: 'quest', role: 'role' }, unlessEmpty: 'role' },
      { table: 'quest_steps', cols: { quest: 'quest', next_step: 'step' }, unlessEmpty: 'next_step' },
    ],
  },
  // The step's exact text with another NPC of its role.
  quest_step_texts: {
    key: ['quest', 'step', 'npc'], write: 'contributor', content: true,
    fields: { quest: ref('quests'), step: nat(), npc: ref('npcs'), text: long({ required: true }) },
    parents: [{ table: 'quest_steps', cols: { quest: 'quest', step: 'step' } }],
  },
  quest_step_npcs: {
    key: ['quest', 'step', 'npc'], write: 'contributor', content: true,
    fields: { quest: ref('quests'), step: nat(), npc: ref('npcs') },
    parents: [{ table: 'quest_steps', cols: { quest: 'quest', step: 'step' } }],
  },
  // A need may apply to one class only, or to one option of a choice.
  quest_step_needs: {
    key: ['quest', 'step', 'need'], write: 'contributor', content: true,
    fields: {
      quest: ref('quests'), step: nat(), need: nat(), class: list('classes'), choice: nat(), option: nat(),
      kind: { type: 'text', enum: ['item', 'mob', ...RESOURCES], required: true },
      target: { type: 'text', refBy: { field: 'kind', tables: { item: 'items', mob: 'mobs' } } },
      quantity: nat(),
    },
    parents: [
      { table: 'quest_steps', cols: { quest: 'quest', step: 'step' } },
      { table: 'quest_options', cols: { quest: 'quest', choice: 'choice', option: 'option' }, unlessEmpty: 'option' },
    ],
  },
  // Asked to complete `step` (empty: when accepting the quest). path: the option changes what follows; quiz: one
  // right answer, the others ask again; pick: a reward to choose.
  quest_choices: {
    key: ['quest', 'choice'], write: 'contributor', content: true,
    fields: {
      quest: ref('quests'), choice: nat(), step: nat(), kind: { type: 'text', enum: ['path', 'quiz', 'pick'], required: true },
      question: text(),
    },
    parents: [{ table: 'quest_steps', cols: { quest: 'quest', step: 'step' }, unlessEmpty: 'step' }],
  },
  // `outcome`: what the answer causes. next: the quest goes on, at `next_step` if given; stay: nothing changes, the same
  // question is asked again; end: the quest ends. Empty: not seen yet (a quiz's wrong answers stay, others go on).
  // `npc`: the option is going to that NPC or chest, and what it says and gives at this step comes with the option.
  quest_options: {
    key: ['quest', 'choice', 'option'], write: 'contributor', content: true,
    fields: {
      quest: ref('quests'), choice: nat(), option: nat(), label: text({ required: true }), npc: ref('npcs'), correct: { type: 'bool' },
      outcome: { type: 'text', enum: ['next', 'stay', 'end'] }, next_step: nat(),
    },
    parents: [
      { table: 'quest_choices', cols: { quest: 'quest', choice: 'choice' } },
      { table: 'quest_steps', cols: { quest: 'quest', next_step: 'step' }, unlessEmpty: 'next_step' },
    ],
  },
  // What an answer costs.
  quest_option_needs: {
    key: ['quest', 'choice', 'option', 'need'], write: 'contributor', content: true,
    fields: {
      quest: ref('quests'), choice: nat(), option: nat(), need: nat(), class: list('classes'),
      kind: { type: 'text', enum: ['item', 'mob', ...RESOURCES], required: true },
      target: { type: 'text', refBy: { field: 'kind', tables: { item: 'items', mob: 'mobs' } } },
      quantity: nat(),
    },
    parents: [{ table: 'quest_options', cols: { quest: 'quest', choice: 'choice', option: 'option' } }],
  },
  // A reward comes when its step is completed (empty: when accepting the quest), may depend on an option, a class
  // or a faction, and rewards sharing a pool are alternatives drawn at random. An item with versions gives the one
  // of the player's faction.
  quest_rewards: {
    key: ['quest', 'reward'], write: 'contributor', content: true,
    fields: {
      quest: ref('quests'), reward: nat(), step: nat(), choice: nat(), option: nat(), class: list('classes'),
      faction: ref('factions'), pool: nat(), variant: text(),
      kind: { type: 'text', enum: [...RESOURCES, 'item', 'skill', 'class', 'map', 'quest'], required: true },
      target: { type: 'text', refBy: { field: 'kind', tables: { item: 'items', skill: 'skills', class: 'list:classes', map: 'maps', quest: 'quests' } } },
      quantity: int(),
      // An item given for the quest itself (a letter to carry), not kept as a reward.
      quest_item: { type: 'bool' },
    },
    parents: [
      { table: 'quest_steps', cols: { quest: 'quest', step: 'step' }, unlessEmpty: 'step' },
      { table: 'quest_options', cols: { quest: 'quest', choice: 'choice', option: 'option' }, unlessEmpty: 'option' },
      { table: 'item_variants', cols: { target: 'item', variant: 'variant' }, unlessEmpty: 'variant' },
    ],
  },
  quest_prereqs: {
    key: ['quest', 'required'], write: 'contributor', content: true,
    fields: {
      quest: ref('quests'), required: ref('quests'), kind: { type: 'text', enum: ['requires', 'excludes'], required: true }, reason: text(),
    },
  },
  // What an NPC says. Text keeps the game's {masculine|feminine} forms. `dialog`: computed by the database from the
  // text (docs/data-model.md); `step_id`: the game's id, sent only for a dialogue with answers.
  // A reminder (« Où sont mes 20 X ? ») names in `variant_of` the dialogue it repeats and takes its place.
  dialogs: {
    key: ['npc', 'dialog'], write: 'contributor', content: true,
    fields: {
      npc: ref('npcs'), dialog: dialogId(), text: long({ required: true }), opens: { type: 'bool' }, variant_of: dialogId(),
      step_id: gameId(),
    },
    parents: [{ table: 'dialogs', cols: { npc: 'npc', variant_of: 'dialog' }, unlessEmpty: 'variant_of' }],
  },
  // A quest a dialogue is said in, seen in the game or set by a person: said while `step` is the current one, so it
  // completes it (no step: it offers the quest). One row per quest: the same words can serve several.
  dialog_places: {
    key: ['npc', 'dialog', 'quest'], write: 'contributor', content: true,
    fields: { npc: ref('npcs'), dialog: dialogId(), quest: ref('quests'), step: nat() },
    parents: [
      { table: 'dialogs', cols: { npc: 'npc', dialog: 'dialog' } },
      { table: 'quest_steps', cols: { quest: 'quest', step: 'step' }, unlessEmpty: 'step' },
    ],
  },
  // An answer the player can give, by the game's id; `next`: the NPC's dialogue it leads to. An answer that is a
  // quest's choice names it (`quest`, `choice`, `quest_option`).
  dialog_options: {
    key: ['npc', 'dialog', 'option_id'], write: 'contributor', content: true,
    fields: {
      npc: ref('npcs'), dialog: dialogId(), option_id: gameId(), label: text({ required: true }), next: dialogId(),
      quest: ref('quests'), choice: nat(), quest_option: nat(),
    },
    parents: [
      { table: 'dialogs', cols: { npc: 'npc', dialog: 'dialog' } },
      { table: 'dialogs', cols: { npc: 'npc', next: 'dialog' }, unlessEmpty: 'next' },
      { table: 'quest_options', cols: { quest: 'quest', choice: 'choice', quest_option: 'option' }, unlessEmpty: 'quest_option' },
    ],
  },
};

/** Fields every row has, managed by the server (`deleted` can also be set by a writer). */
export const META = ['created_at', 'created_by', 'updated_at', 'contributor', 'seq', 'deleted'] as const;
/** Content rows also record the tool that last changed them. */
export const CONTENT_META = ['source'] as const;
/** Fields content rows also have, set by the writer like ordinary fields. */
export const CONTENT: Record<string, Field> = {
  event: ref('events'),
  edition: ref('event_editions'),
  seen_at: { type: 'datetime' },
  /** Why a person should check the row (a value deduced by a tool); cleared once checked. */
  to_check: text(),
};

export const MAX_TEXT = 500;
export const MAX_LONGTEXT = 5000;

/** Fields a writer may set on a table, key fields excluded. */
export function writable(t: Table): Record<string, Field> {
  const out: Record<string, Field> = {};
  for (const [name, f] of Object.entries(t.fields)) if (!t.key.includes(name)) out[name] = f;
  if (t.content) Object.assign(out, CONTENT);
  return out;
}

/** Schema as JSON, for tools and the admin interface. */
export function describe() {
  const field = (f: Field) => ({ ...f, pattern: f.pattern?.source });
  return {
    version: 1,
    lists: LISTS,
    tables: Object.fromEntries(Object.entries(TABLES).map(([name, t]) => [name, {
      key: t.key, write: t.write, content: t.content, parents: t.parents ?? [],
      fields: Object.fromEntries(Object.entries(t.fields).map(([n, f]) => [n, field(f)])),
    }])),
    content_fields: Object.fromEntries(Object.entries(CONTENT).map(([n, f]) => [n, field(f)])),
    meta_fields: META,
    content_meta_fields: CONTENT_META,
  };
}
