// Imports alidhan-tools data through the API: the encyclopedia export (wiki/build.mjs) for the structure and the
// manual corrections, the extras (scripts/extract-alidhan-tools.ts) for images, exact HP and game ids.
// With ali-wiki's mobs.json, adds their values for mobs we have seen, where they agree with our records.
// Usage: DB_URL=https://… DB_TOKEN=adb_… node scripts/import-alidhan-tools.ts <data.json> <extras.json> [mobs.json] [--dry|--preview]
// Runs again safely: missing values are filled and our own follow the game; what a person or a partner set stays.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
// Also marks rows that already exist as to check (normally only rows the import creates or completes are).
const markChecks = args.includes('--mark-checks');
// Prints what would be written to the live database, without writing it.
const preview = args.includes('--preview');
const [file, extrasFile, aliwikiFile] = args.filter((a) => !a.startsWith('--'));
const url = process.env.DB_URL;
const token = process.env.DB_TOKEN;
if (!file || !extrasFile || (!dry && (!url || !token))) {
  console.error('Usage: DB_URL=… DB_TOKEN=… node scripts/import-alidhan-tools.ts <data.json> <extras.json> [mobs.json] [--dry]');
  process.exit(1);
}
const d = JSON.parse(readFileSync(file, 'utf8'));
const x = JSON.parse(readFileSync(extrasFile, 'utf8'));

const slug = (s: string) => s.replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/æ/g, 'ae')
  .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
const event = (e?: string) => (e && /^Noël/.test(e) ? 'noel' : undefined);
// "Noël 2026" names the edition `noel-2026`, entered with its dates in the admin.
const edition = (e?: string) => {
  const year = e && event(e) && /\b(\d{4})\b/.exec(e)?.[1];
  return year ? `${event(e)}-${year}` : undefined;
};

// One op per row; later calls for the same row add fields without overwriting set ones.
const TABLE_ORDER = [
  'lists', 'events', 'factions', 'maps', 'items', 'item_variants', 'item_variant_stats', 'mobs', 'npcs', 'skills', 'quests', 'recipes',
  'item_stats', 'spawns', 'drops', 'warps', 'npc_roles', 'shop_items', 'teleports', 'trainers',
  'recipe_ingredients', 'recipe_teachers', 'quest_givers', 'quest_choices', 'quest_options', 'quest_steps',
  'quest_step_npcs', 'quest_step_needs', 'quest_rewards', 'quest_prereqs', 'dialogs', 'dialog_options',
];
const rows = new Map<string, { table: string; key: Record<string, unknown>; set: Record<string, unknown> }>();
function put(table: string, key: Record<string, unknown>, set: Record<string, unknown> = {}) {
  const id = table + JSON.stringify(key);
  const clean = Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const row = rows.get(id);
  if (row) for (const [k, v] of Object.entries(clean)) row.set[k] ??= v;
  else rows.set(id, { table, key, set: clean });
}

// Lists: values our data uses that the seed lacks.
const listValue = (list: string, v?: string | null) => {
  if (v) put('lists', { list, value: v });
  return v ?? undefined;
};
put('events', { id: 'noel' }, { name: 'Noël', kind: 'event' });

// The factions our dialogues name. Ids are the first word, so the game's longer names land on the same row.
const factionId = (name: string) => slug(name).split('-')[0];
const faction = (name?: string) => {
  if (!name) return undefined;
  put('factions', { id: factionId(name) }, { name });
  return factionId(name);
};
for (const f of ['Cartel de Brumebois', 'Royalistes', 'Exilés', 'Brigands', 'Ermites']) faction(f);

// Item versions: several images or descriptions under one name, or one whose description names a faction ("Modèle
// cartellois", "Marque d'appartenance au Cartel"). A version is named after what its image adds (bandeau_vert → vert),
// else after its faction, else numbered.
const FACTION_WORDS: [RegExp, string][] = [
  [/cartel/i, 'Cartel de Brumebois'], [/royalist/i, 'Royalistes'], [/exil/i, 'Exilés'], [/brigand/i, 'Brigands'], [/ermite/i, 'Ermites'],
];
const factionOfText = (t?: string) => {
  const m = /(?:mod[èe]le|appartenance)\s+(?:au |aux |à la |à l'|des |du )?([^.]+)/i.exec(t ?? '');
  return m ? FACTION_WORDS.find(([re]) => re.test(m[1]))?.[1] : undefined;
};
const versionNames = (versions: { image: string; description?: string }[]) => {
  const base = versions.map((v) => v.image.split('/').pop()!.replace(/\.png$/, ''));
  let names: string[];
  if (base.length === 1) names = [slug(base[0].split('_').pop()!)];
  else {
    let prefix = 0;
    while (base.every((b) => b[prefix] === base[0][prefix]) && prefix < base[0].length) prefix++;
    names = base.map((b) => slug(b.slice(prefix)) || slug(b.split('_').pop()!));
  }
  // Same image, other description: the faction it names, else a number.
  const used = new Set<string>();
  return names.map((n, i) => {
    const f = factionOfText(versions[i].description);
    let name = names.filter((m) => m === n).length > 1 && f ? `${n}-${factionId(f)}` : n;
    for (let k = 2; used.has(name); k++) name = `${n}-${k}`;
    used.add(name);
    return name;
  });
};
const variantOfImage = new Map<string, string>();
const variantSold = (npcKey: string, name: string, id: string) => {
  const image = x.stockImages[npcKey]?.[name];
  return (image && variantOfImage.get(`${id}|${image}`)) || undefined;
};
const mapName = new Map<string, string>();
for (const m of d.maps) mapName.set(m.id, m.name);
const map = (id: string, name?: string) => {
  put('maps', { id: String(id) }, { name: mapName.get(String(id)) ?? name ?? `Carte ${id}` });
  return String(id);
};
const item = (name: string, set: Record<string, unknown> = {}) => {
  const id = slug(name);
  put('items', { id }, { name, image: x.items[name], ...set });
  return id;
};
// The game gives an NPC placed in several maps one id per place: `person` (the slug of its name) links them.
const npc = (key: string) => {
  const name = d.npcNames[key] ?? key;
  put('npcs', { id: key }, { name, map_icon: x.npcs[key], person: d.npcNames[key] ? slug(name) : undefined });
  return key;
};
// Keyed by the slug of the name, so learning the game's id later only fills `game_id`.
const skill = (name: string) => {
  const rank = / (I|II|III|IV|V|VI)$/.exec(name);
  const id = slug(rank ? `${name.slice(0, rank.index)} ${ROMAN[rank[1]]}` : name);
  put('skills', { id }, { name, game_id: x.skills[name]?.id != null ? String(x.skills[name].id) : undefined, rank: rank ? ROMAN[rank[1]] : undefined, image: x.skills[name]?.image });
  return id;
};
const quest = (name: string) => {
  const id = slug(name);
  put('quests', { id }, { name, game_id: x.quests[name] });
  return id;
};

/** Respawn in seconds when our measurements pin it down to a few seconds. */
const TOLERANCE = 3000;
const measuredRespawn = (name: string) => {
  const r = x.respawn[name];
  if (!r || r.hi == null || r.lo === 0 || Math.abs(r.hi - r.lo) > 2 * TOLERANCE) return undefined;
  return Math.round((r.lo + r.hi) / 2000);
};

for (const m of d.maps) {
  put('maps', { id: m.id }, {
    name: m.name, width: m.w, height: m.h, reduced_xp: m.xpZone === 'REDUCED' ? true : undefined, image: x.maps[m.id],
    description: x.mapInfo[m.id]?.description, faction: faction(x.mapInfo[m.id]?.faction),
    blocked: x.mapInfo[m.id]?.blocked, free: x.mapInfo[m.id]?.free,
  });
  for (const e of m.exits ?? []) {
    put('warps', { map: m.id, x: e.at[0], y: e.at[1], variant: '' }, { to_map: map(e.toId, e.to), min_level: e.minLevel });
  }
}

for (const i of d.items) {
  const id = item(i.name, {
    image: x.items[i.name], description: i.desc, category: listValue('item_categories', i.cat), slot: listValue('slots', i.slot),
    weapon_type: listValue('weapon_types', i.type), class: listValue('classes', i.cls), level: i.level,
    rarity: listValue('rarities', i.rarity), weight: i.weight, sell_price: i.sell, event: event(i.event), edition: edition(i.event),
    requires_allegiance: x.itemInfo[i.name]?.requiresAllegiance,
  });
  for (const [stat, value] of Object.entries(i.stats ?? {})) {
    if (value) put('item_stats', { item: id, stat: listValue('stats', stat) }, { value });
  }
  const versions = x.itemVersions[i.name] ?? [];
  if (versions.length > 1 || versions.some((v: any) => factionOfText(v.description))) {
    const names = versionNames(versions);
    const images = new Set(versions.map((v: any) => v.image));
    const same = (a?: Record<string, number>, b?: Record<string, number>) => JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries(b ?? {}).sort());
    versions.forEach((v: any, n: number) => {
      const variant = names[n];
      const f = factionOfText(v.description);
      // A shop is known by the image it shows: only a version with an image of its own can be told apart.
      const k = `${id}|${v.image}`;
      variantOfImage.set(k, variantOfImage.has(k) ? '' : variant);
      const differs = (a: unknown, b: unknown) => (a != null && a !== b ? a : undefined);
      put('item_variants', { item: id, variant }, {
        faction: faction(f), image: v.image, description: v.description, level: differs(v.level, i.level),
        rarity: listValue('rarities', differs(v.rarity, i.rarity) as string | undefined), weight: differs(v.weight, i.weight), sell_price: differs(v.sell, i.sell),
        to_check: versions.length > 1
          ? `Version déduite : même nom, autre ${images.size > 1 ? 'image' : 'description'}${f ? ' ; faction lue dans la description' : ''}.`
          : 'Version déduite : la description nomme une faction, les autres couleurs restent à relever.',
      });
      if (versions.length > 1 && v.stats && !same(v.stats, i.stats)) {
        for (const [stat, value] of Object.entries<number>(v.stats)) put('item_variant_stats', { item: id, variant, stat: listValue('stats', stat) }, { value });
      }
    });
  }
  for (const s of i.sold ?? []) put('shop_items', { npc: npc(s.npc), item: id }, { price: s.price, variant: variantSold(s.npc, i.name, id) });
}

for (const m of d.monsters) {
  const id = slug(m.name);
  const e = x.mobs[m.name] ?? {};
  put('mobs', { id }, {
    name: m.name, description: m.desc, gold: m.gold,
    image: e.image, hp: e.hp, level: e.level, respawn_seconds: measuredRespawn(m.name),
  });
  for (const l of m.locs ?? []) {
    put('spawns', { mob: id, map: map(l.mapId, l.map), x: l.at[0], y: l.at[1], variant: '' }, { group_size: l.qty });
  }
  for (const l of m.loot ?? []) put('drops', { mob: id, item: item(l.item) }, { event: event(l.event), edition: edition(l.event) });
}

for (const n of d.npcs) {
  const loc = n.locs?.[0];
  put('npcs', { id: n.key }, {
    name: n.name, description: n.desc, map: loc ? map(loc.mapId, loc.map) : undefined, x: loc?.at[0], y: loc?.at[1],
    map_icon: x.npcs[n.key],
  });
  put('npc_roles', { npc: n.key, role: listValue('npc_roles', n.kind) });
  for (const s of n.stock ?? []) {
    const it = item(s.name, { level: s.level, rarity: listValue('rarities', s.rarity) });
    put('shop_items', { npc: n.key, item: it }, { price: s.price, variant: variantSold(n.key, s.name, it) });
  }
  for (const s of n.skills ?? []) put('trainers', { npc: n.key, skill: skill(s.name) }, { price: s.price, min_level: s.minLevel });
  for (const t of n.destinations ?? []) {
    const cost = x.teleports[n.key]?.[t.mapId] ?? {};
    put('teleports', { npc: n.key, to_map: map(t.mapId, t.map) }, {
      min_level: t.minLevel, max_level: t.maxLevel, mp_cost: t.mp ?? cost.mp, ap_cost: cost.ap, gold_cost: cost.gold,
    });
  }
}

for (const s of d.skills) {
  const id = skill(s.name);
  put('skills', { id }, {
    class: listValue('classes', s.cls), type: listValue('skill_types', s.type), description: s.desc, ap_cost: s.ap,
    mana_cost: s.mana, cooldown: s.cooldown, range: s.range, min_level: s.minLevel, max_upgrades: x.skillInfo[s.name]?.maxUpgrades,
  });
  for (const t of s.taughtBy ?? []) put('trainers', { npc: npc(t.npc), skill: id }, { price: t.price, min_level: t.minLevel });
}

for (const r of d.recipes) {
  // Recipes only seen in a teacher's list have no game id: job + result instead.
  r.id = r.id.startsWith('npc:') ? slug(`${r.job} ${r.result}`) : r.id;
  put('recipes', { id: r.id }, {
    item: item(r.result), job: listValue('jobs', r.job), grade: listValue('job_grades', r.grade), level: r.level,
    ap_cost: r.ap, duration: r.duration,
  });
  for (const g of r.ingredients ?? []) put('recipe_ingredients', { recipe: r.id, item: item(g.name) }, { quantity: g.qty });
  for (const t of r.teachers ?? []) put('recipe_teachers', { recipe: r.id, npc: npc(t.npc) }, { price: t.price });
}

// Quests. Rewards come from the recorder's reward groups: `step` is the step whose dialogue completes it and gives
// them (-1: when accepting the quest, stored empty). AP, MP and honour count only when read
// in the dialogue: measured, they mostly come from a level gained.
const RESOURCES = ['xp', 'gold', 'ap', 'mp', 'honor'];
const skillName = new Map<string, string>(d.skills.map((s: any) => [s.name.toLowerCase(), s.name]));
const questReport: string[] = [];
const choiceKind = (labels: string[]) => {
  if (labels.some((l) => /r[ée]p[ée]ter/i.test(l))) return 'quiz';
  const first = labels.map((l) => l.split(/\s+/)[0].toLowerCase());
  return labels.length > 1 && first.every((w) => w === first[0]) ? 'pick' : 'path';
};
// Needs that depend on the class: ali-wiki lists them by class; ours, seen with one class, match one of its lists.
const classes = new Set<string>([...d.items, ...d.skills].map((i: any) => i.cls).filter(Boolean));
const sameNeeds = (a: any[], b: any[]) => a.length === b.length && a.every((n) => b.some((m) => m.item === n.item && m.qty === n.qty));
const classOf = (name: string, needs: any[]) => {
  if (!needs.length) return undefined;
  const match = Object.entries<any[]>(x.classNeeds[name] ?? {}).find(([label, list]) => classes.has(label) && sameNeeds(needs, list));
  return match ? listValue('classes', match[0]) : undefined;
};
for (const q of d.quests) {
  const id = quest(q.name);
  const steps = q.steps ?? [];
  const at = (s: number | null | undefined) => (s == null || s < 0 || !steps.length ? undefined : Math.min(s, steps.length - 1));
  for (const g of q.givers ?? []) put('quest_givers', { quest: id, npc: npc(g) });
  steps.forEach((s: any, step: number) => {
    const [main, ...others] = s.npcs ?? [];
    put('quest_steps', { quest: id, step }, { text: s.text, npc: main ? npc(main) : undefined });
    for (const n of others) put('quest_step_npcs', { quest: id, step, npc: npc(n) });
    let need = 0;
    const cls = classOf(q.name, s.needs ?? []);
    for (const n of s.needs ?? []) {
      put('quest_step_needs', { quest: id, step, need: need++ }, {
        kind: 'item', target: item(n.item), quantity: n.qty, class: cls,
        to_check: cls && `Classe déduite : ces besoins sont ceux qu'ali-wiki donne pour un ${cls}.`,
      });
    }
    for (const k of s.kills ?? []) {
      if (d.monsters.some((m: any) => m.name === k.monster)) put('quest_step_needs', { quest: id, step, need: need++ }, { kind: 'mob', target: slug(k.monster), quantity: k.qty });
    }
    for (const c of s.costs ?? []) {
      if (RESOURCES.includes(c.resource)) put('quest_step_needs', { quest: id, step, need: need++ }, { kind: c.resource, quantity: c.qty });
    }
  });

  let reward = 0;
  const give = (r: any, where: Record<string, unknown>, trusted = false) => {
    if (!r) return;
    for (const f of RESOURCES) {
      const v = r.res?.[f] ?? r[f];
      if (!(v > 0) || (!trusted && ['ap', 'mp', 'honor'].includes(f) && r.src?.[f] !== 'lu')) continue;
      put('quest_rewards', { quest: id, reward: reward++ }, { kind: f, quantity: v, ...where });
    }
    for (const [list, questItem] of [[r.items, false], [r.received, true]] as const) {
      for (const i of list ?? []) put('quest_rewards', { quest: id, reward: reward++ }, { kind: 'item', target: item(i.item), quantity: i.qty, quest_item: questItem, ...where });
    }
    for (const o of r.other ?? []) {
      const sk = /comp[ée]tence\s+(.+)$/i.exec(o);
      const name = sk && skillName.get(sk[1].trim().toLowerCase());
      if (name) put('quest_rewards', { quest: id, reward: reward++ }, { kind: 'skill', target: skill(name), ...where });
      else questReport.push(`${q.name} : récompense non classée « ${o} »`);
    }
  };
  // Gains typed by hand in the tool replace what was read for the fixed rewards.
  if (q.manualGains) give(q.manualGains, {}, true);
  let choice = 0;
  for (const g of q.rewardGroups ?? []) {
    if (g.kind === 'fixed') {
      if (!q.manualGains) give(g.reward, { step: at(g.step) });
    } else if (g.kind === 'choice') {
      const c = choice++;
      const kind = choiceKind(g.branches.map((b: any) => b.label ?? ''));
      put('quest_choices', { quest: id, choice: c }, { kind, step: at(g.step), to_check: 'Sorte de choix devinée d’après les réponses.' });
      g.branches.forEach((b: any, option: number) => {
        put('quest_options', { quest: id, choice: c, option }, { label: b.label, correct: kind === 'quiz' ? !!b.reward : undefined });
        give(b.reward, { step: at(g.step), choice: c, option });
      });
    } else if (g.kind === 'class') {
      for (const b of g.branches) for (const cls of b.reward?.classes ?? []) give(b.reward, { step: at(g.step), class: listValue('classes', cls) });
    }
  }
  for (const p of q.prereqs ?? []) put('quest_prereqs', { quest: id, required: quest(p.quest) }, { kind: 'requires', reason: p.reason });
  for (const u of q.unlocks ?? []) put('quest_prereqs', { quest: quest(u), required: id }, { kind: 'requires' });
}
// Quests the game makes you choose between: taking one closes the others.
for (const group of x.exclusive ?? []) {
  for (const a of group) for (const b of group) if (a !== b) put('quest_prereqs', { quest: quest(a), required: quest(b) }, { kind: 'excludes' });
}

// Dialogues, in the order the tool places them in each quest: by step ('-1': the one offering the quest), then in
// the order first seen. A place the tool deduced is marked to check. Reminders follow the dialogue they repeat.
const placed = new Set<string>();
for (const q of d.quests) {
  const count = new Map<number, number>();
  for (const p of q.dialogs ?? []) {
    const id = x.dialogIds[p.key];
    const g = id && x.dialogs[`${p.key.split('|')[0]}|${id}`];
    if (!g || placed.has(`${g.npc}|${id}`)) continue;
    placed.add(`${g.npc}|${id}`);
    const order = count.get(p.step) ?? 0;
    count.set(p.step, order + 1);
    put('dialogs', { npc: npc(g.npc), dialog: id }, {
      quest: quest(q.name), step: p.step >= 0 ? p.step : undefined, order,
      to_check: p.deduced ? 'Place dans la quête déduite par l’outil (la quête en cours quand le PNJ l’a dit).' : undefined,
    });
  }
}
const reminder = new Map<string, string>();
for (const [key, main] of Object.entries<string>(d.dialogVariants ?? {})) {
  const [id, mainId] = [x.dialogIds[key], x.dialogIds[main]];
  if (id && mainId && id !== mainId) reminder.set(`${key.split('|')[0]}|${id}`, mainId);
}
const dialogs = Object.values<any>(x.dialogs).sort((a, b) => Number(reminder.has(`${a.npc}|${a.id}`)) - Number(reminder.has(`${b.npc}|${b.id}`)));
for (const g of dialogs) {
  put('dialogs', { npc: npc(g.npc), dialog: g.id }, { text: g.text, opens: g.opens || undefined, variant_of: reminder.get(`${g.npc}|${g.id}`) });
}
// Answers; one whose words are those of a quest's option is that choice.
const questOf = new Map<string, string>();
for (const [k, r] of rows) if (r.table === 'dialogs' && r.set.quest) questOf.set(`${r.key.npc}|${r.key.dialog}`, r.set.quest as string);
const optionRows = [...rows.values()].filter((r) => r.table === 'quest_options');
for (const g of dialogs) {
  g.options.forEach((label: string, option: number) => {
    const next = g.next[option];
    const q = questOf.get(`${g.npc}|${g.id}`);
    const qo = q ? optionRows.find((r) => r.key.quest === q && r.set.label === label) : undefined;
    put('dialog_options', { npc: g.npc, dialog: g.id, option }, {
      label, next: next && x.dialogs[`${g.npc}|${next}`] ? next : undefined,
      quest: qo ? q : undefined, choice: qo?.key.choice, quest_option: qo?.key.option,
    });
  });
}

// ali-wiki: their values for mobs we have seen (same image), only where they agree with what we measured.
const aliwiki: typeof rows = new Map();
const report: string[] = [];
if (aliwikiFile) {
  const byImage = new Map<string, any>();
  for (const [name, e] of Object.entries<any>(x.mobs)) if (e.image) byImage.set(e.image, { name, ...e });
  for (const a of JSON.parse(readFileSync(aliwikiFile, 'utf8'))) {
    const ours = byImage.get(a.i);
    if (!ours || !rows.has('mobs' + JSON.stringify({ id: slug(ours.name) }))) continue;
    const id = slug(ours.name);
    const set: Record<string, unknown> = {};
    if (typeof a.hp === 'number' && a.hp > 0) {
      if (ours.hp == null) set.hp = a.hp;
      else if (ours.hp !== a.hp) report.push(`${ours.name} : PV ${a.hp} chez ali-wiki, ${ours.hp} relevés : gardé ${ours.hp}`);
    }
    const r = typeof a.r === 'number' ? a.r : typeof a.r === 'string' && /^\d+h$/.test(a.r) ? Number(a.r.slice(0, -1)) * 3600 : null;
    if (r) {
      const m = x.respawn[ours.name];
      const agrees = !m || (r * 1000 >= m.lo - TOLERANCE && (m.hi == null || r * 1000 <= m.hi + TOLERANCE));
      if (!agrees) report.push(`${ours.name} : réapparition ${r} s chez ali-wiki, mesurée entre ${Math.round(m.lo / 1000)} et ${Math.round(m.hi / 1000)} s : écartée`);
      else if (measuredRespawn(ours.name) == null) set.respawn_seconds = r;
    }
    if (Object.keys(set).length) aliwiki.set('mobs' + id, { table: 'mobs', key: { id }, set });
  }
}

const ordered = (m: typeof rows) => [...m.values()]
  .sort((a, b) => TABLE_ORDER.indexOf(a.table) - TABLE_ORDER.indexOf(b.table))
  .map((r) => (Object.keys(r.set).length ? r : { table: r.table, key: r.key }));
const ops = ordered(rows);
const counts: Record<string, number> = {};
for (const o of ops) counts[o.table] = (counts[o.table] ?? 0) + 1;
console.log(`${ops.length} rows`, counts);
console.log(`ali-wiki: ${aliwiki.size} mobs completed`, [...aliwiki.values()].map((r) => `${r.key.id} ${JSON.stringify(r.set)}`));
if (report.length) console.log('Écarts avec ali-wiki :\n  ' + report.join('\n  '));
if (questReport.length) console.log('Quêtes :\n  ' + questReport.join('\n  '));
if (dry) process.exit(0);

// Cell bitmaps grow as the maps are walked: ours are added to the live ones, a cell seen both ways stays blocked.
const bits = (b64?: unknown) => (typeof b64 === 'string' ? Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) : new Uint8Array(0));
const orBits = (a?: unknown, b?: unknown) => {
  const [x, y] = [bits(a), bits(b)];
  return Uint8Array.from({ length: Math.max(x.length, y.length) }, (_, i) => (x[i] ?? 0) | (y[i] ?? 0));
};
const b64 = (bytes: Uint8Array) => (bytes.some((v) => v) ? btoa(String.fromCharCode(...bytes)) : undefined);
function grownCells(row: Record<string, unknown>, set: Record<string, unknown>) {
  const blocked = orBits(row.blocked, set.blocked);
  const free = orBits(row.free, set.free).map((v, i) => v & ~(blocked[i] ?? 0));
  const out: Record<string, unknown> = {};
  for (const [k, v] of [['blocked', b64(blocked)], ['free', b64(free)]] as const) if (v && v !== row[k]) out[k] = v;
  return out;
}

// The tools this import writes as. A field last changed by anyone else (a person in the admin, a partner) is theirs.
const TOOLS = ['alidhan-tools', 'ali-wiki'];
async function othersChanges() {
  const fields = new Set<string>();
  let before = Number.MAX_SAFE_INTEGER;
  for (;;) {
    const q = `recent=1&limit=1000&before=${before}&${TOOLS.map((t) => `not_source=${t}`).join('&')}`;
    const r = await fetch(`${url}/v1/history?${q}`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`history: ${r.status}`);
    const { changes } = (await r.json()) as { changes: { seq: number; tbl: string; key: string; field: string }[] };
    for (const c of changes) fields.add(`${c.tbl}|${c.key}|${c.field}`);
    if (changes.length < 1000) return fields;
    before = changes[changes.length - 1].seq;
  }
}
const same = (a: unknown, b: unknown) => (a === true ? 1 : a === false ? 0 : a) === (b === true ? 1 : b === false ? 0 : b);

async function send(source: string, all: any[]) {
  // Empty fields are filled, and our own values follow the game; a field someone else changed is never written again,
  // even emptied, nor a row someone deleted.
  const live = ((await (await fetch(`${url}/v1/dump`)).json()) as any).tables as Record<string, Record<string, unknown>[]>;
  const schema: any = await (await fetch(`${url}/v1/schema`)).json();
  const theirs = await othersChanges();
  const existing = new Map<string, Record<string, unknown>>();
  for (const [t, list] of Object.entries(live)) {
    for (const row of list) existing.set(t + JSON.stringify(Object.fromEntries(schema.tables[t].key.map((k: string) => [k, row[k]]))), row);
  }
  const todo = all.flatMap((o: any) => {
    const id = `${o.table}|${JSON.stringify(schema.tables[o.table].key.map((k: string) => o.key[k]))}`;
    const row = existing.get(o.table + JSON.stringify(o.key));
    if (!row) return theirs.has(`${id}|deleted`) ? [] : [o];
    const set = Object.fromEntries(Object.entries(o.set ?? {}).filter(([k, v]) =>
      !theirs.has(`${id}|${k}`) && (row[k] === null || row[k] === undefined || (!same(row[k], v) && k !== 'blocked' && k !== 'free'))));
    // A field whose meaning depends on one that changes (a reward's target on its kind) is cleared with it.
    for (const [f, def] of Object.entries<any>(schema.tables[o.table].fields)) {
      if (def.refBy && def.refBy.field in set && !(f in (o.set ?? {})) && row[f] != null && !theirs.has(`${id}|${f}`)) set[f] = null;
    }
    if (o.table === 'maps') Object.assign(set, grownCells(row, o.set ?? {}));
    // Danger depends on the viewer's level, not on the mob: what we gave before is taken back.
    if (o.table === 'mobs' && row.danger != null && !theirs.has(`${id}|danger`)) set.danger = null;
    // An NPC named in the admin, not in our export: its `person` comes from that name.
    if (o.table === 'npcs' && row.person == null && typeof row.name === 'string' && row.name !== row.id) set.person = slug(row.name);
    // A cleared `to_check` means a person checked the row: set again only with a newly deduced value.
    if ('to_check' in set && !markChecks && Object.keys(set).length === 1) delete set.to_check;
    return Object.keys(set).length ? [{ ...o, set }] : [];
  });
  console.log(`${source}: ${todo.length} rows to write`);
  if (preview) {
    for (const o of todo) console.log(`  ${o.table} ${JSON.stringify(o.key)} ${JSON.stringify(o.set ?? {})}`);
    return;
  }
  for (let i = 0; i < todo.length; i += 200) {
    const chunk = todo.slice(i, i + 200);
    for (;;) {
      const r = await fetch(`${url}/v1/changes`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ source, ops: chunk }),
      });
      const body: any = await r.json();
      if (r.status === 429) {
        await new Promise((ok) => setTimeout(ok, 61_000));
        continue;
      }
      if (!r.ok) {
        console.error('Refused:', body, body.op !== undefined ? JSON.stringify(chunk[body.op]) : '');
        process.exit(1);
      }
      console.log(`  ${Math.min(i + 200, todo.length)}/${todo.length}: ${body.changes} changes, seq ${body.seq}`);
      break;
    }
  }
}
// The large NPC portrait is the small image under npcs/large/: written once the game has it and it is copied.
async function portraits() {
  const live = ((await (await fetch(`${url}/v1/dump`)).json()) as any).tables.npcs as Record<string, any>[];
  const wanted = new Map<string, string>();
  for (const n of live) {
    if (n.portrait == null && typeof n.map_icon === 'string' && /^npcs\/(?!large\/)/.test(n.map_icon)) wanted.set(n.id, n.map_icon.replace(/^npcs\//, 'npcs/large/'));
  }
  const paths = [...new Set(wanted.values())];
  const have = new Set<string>();
  for (let i = 0; i < paths.length; i += 25) {
    const r = await fetch(`${url}/v1/admin/images/copy`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ paths: paths.slice(i, i + 25) }),
    });
    if (!r.ok) return console.error('Portraits not copied:', r.status);
    const body: any = await r.json();
    for (const p of [...body.copied, ...body.present]) have.add(p);
  }
  return [...wanted].filter(([, p]) => have.has(p)).map(([id, portrait]) => ({ table: 'npcs', key: { id }, set: { portrait } }));
}

await send('alidhan-tools', ops);
const portraitOps = preview ? [] : await portraits();
if (portraitOps?.length) await send('alidhan-tools', portraitOps);
if (aliwiki.size) await send('ali-wiki', ordered(aliwiki));
