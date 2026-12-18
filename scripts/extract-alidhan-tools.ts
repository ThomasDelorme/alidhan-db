// Reads a snapshot of the alidhan-tools server database and keeps what the encyclopedia export leaves out:
// game image paths, HP (exact or estimated), game ids of skills and quests, measured respawn times, exclusive quests, dialogues,
// map details, teleport costs. No player data.
// Usage: node scripts/extract-alidhan-tools.ts <alidhan.db> <out.json>
import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';

const [dbPath, out] = process.argv.slice(2);
const db = new DatabaseSync(dbPath, { readOnly: true });
const all = (store: string) => db.prepare('SELECT data FROM records WHERE store = ?').all(store).map((r: any) => JSON.parse(r.data));
// The game gives a few images over http (Crapaud méchant).
const path = (url?: string) => /^https?:\/\/data\.alidhan-renaissance\.fr\/img\/(.+)$/.exec(url ?? '')?.[1];

const maps: Record<string, string> = {};
// HP: the game stopped giving it (last seen 10 Dec 2026), so the recorder's estimate from hits stands in. A value
// the game gave wins; estimates (one per browser) give their median. No level: the game no longer gives it.
const mobs: Record<string, { image?: string; hp?: number; hpEstimated?: boolean }> = {};
const estimates: Record<string, number[]> = {};
const npcs: Record<string, string> = {};
for (const m of all('maps')) {
  if (path(m.image)) maps[m.id] = path(m.image)!;
  for (const mo of Object.values<any>(m.monsters ?? {})) {
    const e = (mobs[mo.name] ??= {});
    e.image ??= path(mo.image);
    if (!mo.maxHealth) continue;
    if (mo.maxHealthEstimated) (estimates[mo.name] ??= []).push(mo.maxHealth);
    else e.hp = Math.max(e.hp ?? 0, mo.maxHealth);
  }
  for (const n of m.npcs ?? []) if (path(n.image)) npcs[n.key] ??= path(n.image)!;
}
for (const [name, list] of Object.entries(estimates)) {
  if (mobs[name].hp != null) continue;
  const sorted = [...new Set(list)].sort((a, b) => a - b);
  mobs[name].hp = sorted[Math.floor((sorted.length - 1) / 2)];
  mobs[name].hpEstimated = true;
}
for (const n of all('npcs')) if (path(n.image)) npcs[n.key] = path(n.image)!;

const items: Record<string, string> = {};
for (const i of all('items')) if (path(i.image)) items[i.name] = path(i.image)!;

const skills: Record<string, { id: string; image?: string }> = {};
for (const s of all('skills')) skills[s.name] = { id: String(s.id), image: path(s.image) };

const quests: Record<string, string> = {};
for (const q of all('quests')) if (q.questId != null) quests[q.name] = String(q.questId);

// Respawn: each death gives a range (still dead after `lo` ms, back by `hi` ms); the ranges of a mob narrow it down.
const respawn: Record<string, { lo: number; hi: number | null; n: number }> = {};
for (const r of all('respawns')) {
  const e = (respawn[r.name] ??= { lo: 0, hi: null, n: 0 });
  e.lo = Math.max(e.lo, r.lo ?? 0);
  if (r.hi != null) e.hi = e.hi == null ? r.hi : Math.min(e.hi, r.hi);
  e.n++;
}

// Quests offered as a choice in one dialogue: taking one closes the others.
const exclusive = [...new Set(all('dialogs').filter((d) => d.questChoices?.length > 1).map((d) => JSON.stringify([...d.questChoices].sort())))]
  .map((s) => JSON.parse(s) as string[]);

// Blocked and free cells, recorded since 9.48.
const mapInfo: Record<string, { description?: string; faction?: string; blocked?: string; free?: string }> = {};
for (const m of all('maps')) {
  if (m.blocked || m.free) mapInfo[m.id] = { blocked: m.blocked || undefined, free: m.free || undefined };
}
// A warp shows the description and faction of the map it leads to.
for (const m of all('maps')) {
  for (const w of m.warps ?? []) {
    if (!w.destId || !(w.destDescription || w.destFaction)) continue;
    const e = (mapInfo[w.destId] ??= {});
    e.description ??= w.destDescription;
    e.faction ??= w.destFaction;
  }
}

// Versions of an item: one per image and description seen under its name (recorder 9.47; 9.46 by image only;
// before, only the last one). A sighting without description joins a described version with the same image.
const itemVersions: Record<string, any[]> = {};
for (const i of all('items')) {
  const seen = Object.values<any>(i.versions ?? {});
  const byKey = new Map<string, any>();
  for (const v of (seen.length ? seen : [i]).sort((a, b) => (a.lastSeen ?? 0) - (b.lastSeen ?? 0))) {
    const k = `${v.image}|${v.description?.trim() ?? ''}`;
    byKey.set(k, { ...byKey.get(k), ...Object.fromEntries(Object.entries(v).filter(([, x]) => x != null)) });
  }
  const described = new Set([...byKey.values()].filter((v) => v.description).map((v) => v.image));
  const list = [...byKey.values()].filter((v) => v.description || !described.has(v.image));
  itemVersions[i.name] = list.filter((v) => path(v.image)).map((v) => ({
    image: path(v.image), description: v.description, level: v.level, rarity: v.rarity, weight: v.weight, sell: v.sellValue,
    stats: v.characteristics ? Object.fromEntries(Object.entries<number>(v.characteristics).filter(([, n]) => n)) : undefined,
  }));
}
// Equipment: one piece per image and bonuses, each its own item `<name slug>-<code>`, the code computed from the
// piece alone. A sighting without bonuses (a shop's list) joins the only piece with its image; two pieces sharing a
// copy of the player's (same instance id, recorder 9.61) are one piece whose bonuses changed: it keeps its first code.
const bonusKey = (stats?: Record<string, number>) => Object.entries(stats ?? {}).filter(([, n]) => n).sort().map(([k, n]) => `${k}=${n}`).join(',');
const gearCode = (image: string, stats?: Record<string, number>) => {
  let h = 0x811c9dc5;
  for (const c of `${image}|${bonusKey(stats)}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return (h % 36 ** 4).toString(36).padStart(4, '0');
};
// A recipe shows its result's name and image (and, from recorder 9.59, its game id): a sighting without bonuses too.
const recipeResults = new Map<string, any[]>();
for (const r of all('recipes')) {
  if (r.category === 'gear' && r.result && path(r.image)) {
    recipeResults.set(r.result, [...(recipeResults.get(r.result) ?? []), { image: r.image, gameIds: r.resultGameId ? [r.resultGameId] : [], firstSeen: r.firstSeen }]);
  }
}
// A shop's stock lists models: its id, `gameId` from 9.59, before that the raw `id` of the line.
const stockId = (s: any) => s.gameId ?? (s.id != null && s.kind ? `${s.kind}:${s.id}` : undefined);
const shopGear = new Map<string, any[]>();
for (const n of all('npcs')) {
  for (const s of n.stock ?? []) {
    if (s.kind === 'gear' && stockId(s) && path(s.image)) shopGear.set(s.name, [...(shopGear.get(s.name) ?? []), { image: s.image, gameIds: [stockId(s)], firstSeen: n.firstSeen }]);
  }
}
const gear: Record<string, any[]> = {};
for (const i of all('items')) {
  if (i.category !== 'gear') continue;
  const versions = Object.entries<any>(i.versions ?? {});
  const seen: [string, any][] = [...(versions.length ? versions : [['', i]]) as [string, any][],
    ...[...(recipeResults.get(i.name) ?? []), ...(shopGear.get(i.name) ?? [])].map((v): [string, any] => ['recipe', v])];
  const list = seen.map(([key, v]) => ({ ...v, keyed: key.split('|').length > 2 }))
    .filter((v) => path(v.image)).sort((a, b) => (a.firstSeen ?? 0) - (b.firstSeen ?? 0));
  const pieces: any[] = [];
  const add = (p: any, v: any) => {
    for (const [k, x] of Object.entries(v)) if (x != null && !['firstSeen', 'gameIds', 'otherIds', 'keyed'].includes(k)) p[k] = x;
    for (const id of v.gameIds ?? []) p.gameIds.add(id);
    if (v.keyed) for (const id of v.otherIds ?? []) if (/^Gear:/.test(id)) p.copies.add(id);
  };
  for (const v of list.filter((v) => v.characteristics)) {
    const code = gearCode(path(v.image)!, v.characteristics);
    let p = pieces.find((q) => q.codes.has(code) || (v.keyed && (v.otherIds ?? []).some((id: string) => q.copies.has(id))));
    if (!p) pieces.push((p = { code, codes: new Set(), gameIds: new Set(), copies: new Set(), firstSeen: v.firstSeen }));
    p.codes.add(code);
    add(p, v);
  }
  for (const v of list.filter((v) => !v.characteristics)) {
    const same = pieces.filter((q) => q.image === v.image);
    if (same.length === 1) add(same[0], v);
    else if (!same.length) {
      const p = { code: gearCode(path(v.image)!), codes: new Set(), gameIds: new Set(), copies: new Set(), firstSeen: v.firstSeen };
      add(p, v);
      pieces.push(p);
    }
  }
  if (pieces.length) gear[i.name] = pieces.map((p) => ({
    code: p.code, image: path(p.image), description: p.description, level: p.level, rarity: p.rarity, weight: p.weight, sell: p.sellValue,
    stats: p.characteristics ? Object.fromEntries(Object.entries<number>(p.characteristics).filter(([, n]) => n)) : undefined,
    gameIds: [...p.gameIds].filter((id: string) => /^gear:/.test(id)),
  }));
}
// What a shop or a recipe shows of the equipment it names: its image and, from recorder 9.59, its game id.
const stockGear: Record<string, Record<string, { image?: string; gameId?: string }>> = {};
for (const n of all('npcs')) for (const s of n.stock ?? []) if (stockId(s) || path(s.image)) (stockGear[n.key] ??= {})[s.name] = { image: path(s.image), gameId: stockId(s) };
const recipeGear: Record<string, { image?: string; gameId?: string }> = {};
for (const r of all('recipes')) recipeGear[r.id] = { image: path(r.image), gameId: r.resultGameId };
type ItemInfo = { requiresAllegiance?: boolean; linkBehaviour?: string; upgradeCost?: number };
const itemInfo: Record<string, ItemInfo> = {};
for (const i of all('items')) {
  const info: ItemInfo = {};
  if (typeof i.requiresAllegiance === 'boolean') info.requiresAllegiance = i.requiresAllegiance;
  if (typeof i.linkBehaviour === 'string') info.linkBehaviour = i.linkBehaviour;
  if (Number.isInteger(i.upgradeCost)) info.upgradeCost = i.upgradeCost;
  if (Object.keys(info).length) itemInfo[i.name] = info;
}
const skillInfo: Record<string, { maxUpgrades?: number }> = {};
for (const s of all('skills')) if (s.maxUpgrades) skillInfo[s.name] = { maxUpgrades: s.maxUpgrades };
// Shops: the image of what each NPC sells tells which version of an item it is.
const stockImages: Record<string, Record<string, string>> = {};
for (const n of all('npcs')) for (const s of n.stock ?? []) if (path(s.image)) (stockImages[n.key] ??= {})[s.name] = path(s.image)!;
const teleports: Record<string, Record<string, { ap?: number; mp?: number; gold?: number }>> = {};
for (const n of all('npcs')) {
  for (const t of n.destinations ?? []) (teleports[n.key] ??= {})[t.mapId] = { ap: t.apCost, mp: t.mpCost, gold: t.goldCost };
}

// Dialogues. The same words from the same NPC are one dialogue, whatever their numbers (event counters) or the answers
// offered (the game offers only what you carry); it keeps the latest text and every answer. Its id is the one the
// shared database gives its words, the same whoever saw it and in whatever order.
const plain = (html: string) => html.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;/g, "'")
  .split('\n').map((l) => l.replace(/[ \t\r]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
const raw = all('dialogs').filter((r) => plain(r.dialog ?? ''))
  .sort((a, b) => (a.firstSeen ?? a.lastSeen) - (b.firstSeen ?? b.lastSeen) || a.lastSeen - b.lastSeen);
const idOf = new Map<string, string>();
const dbUrl = process.env.DB_URL ?? 'https://alidhan-db.heritier-de-lombre.workers.dev';
for (let i = 0; i < raw.length; i += 1000) {
  const chunk = raw.slice(i, i + 1000);
  const r = await fetch(`${dbUrl}/v1/dialog-ids`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texts: chunk.map((d) => d.dialog) }),
  });
  if (!r.ok) throw new Error(`dialog-ids: ${r.status} ${await r.text()}`);
  const { ids } = (await r.json()) as { ids: string[] };
  chunk.forEach((d, n) => idOf.set(d.key, ids[n]));
}
const dialogs: Record<string, any> = {};
const nextOf = new Map<string, Map<string, string>>();
for (const r of raw.sort((a, b) => a.lastSeen - b.lastSeen)) {
  const key = `${r.npcKey}|${idOf.get(r.key)}`;
  const prev = dialogs[key];
  const options: string[] = prev ? [...prev.options] : [];
  const optionIds: Record<string, string> = { ...prev?.optionIds };
  const next = nextOf.get(key) ?? nextOf.set(key, new Map()).get(key)!;
  for (const o of r.options ?? []) {
    if (!options.includes(o.message)) options.push(o.message);
    if (o.id != null) optionIds[o.message] = String(o.id);
    const to = r.next?.find((x: any) => x.optionId === o.id)?.to;
    if (to && idOf.has(to)) next.set(o.message, idOf.get(to)!);
  }
  const stepId = (r.options ?? []).find((o: any) => o.stepId != null)?.stepId;
  dialogs[key] = {
    npc: r.npcKey, id: idOf.get(r.key), text: plain(r.dialog), opens: (r.via ?? []).includes('Début de la conversation') || prev?.opens,
    options, optionIds, stepId: stepId != null ? String(stepId) : prev?.stepId, next: {},
  };
}
for (const [key, g] of Object.entries(dialogs)) {
  const next = nextOf.get(key)!;
  g.next = Object.fromEntries(g.options.flatMap((label: string, n: number) => (next.has(label) ? [[n, next.get(label)]] : [])));
}

// ali-wiki's needs by class, to recognise which class our own records of a quest were made with.
const classNeeds: Record<string, Record<string, { item: string; qty: number }[]>> = {};
for (const e of all('ext')) {
  if (e.store !== 'quests' || !e.data?.options?.length) continue;
  for (const o of e.data.options) if (o.needs?.length) (classNeeds[e.id] ??= {})[o.label] = o.needs.map((n: any) => ({ item: n.item, qty: n.qty }));
}

// The game ids each item name was seen with (`potion:133`), from inventories, shops, auctions and recipes.
const itemIds: Record<string, string[]> = {};
const addId = (name: string, id?: string) => {
  if (name && id && /^(gear|potion|object|questObject):\d+$/.test(id) && !(itemIds[name] ??= []).includes(id)) itemIds[name].push(id);
};
for (const i of all('items')) for (const v of [i, ...Object.values<any>(i.versions ?? {})]) for (const id of v.gameIds ?? []) addId(i.name, id);
for (const n of all('npcs')) for (const s of n.stock ?? []) addId(s.name, stockId(s));
for (const r of all('recipes')) {
  addId(r.result, r.resultGameId);
  for (const g of r.ingredients ?? []) addId(g.name, g.gameId);
}

const extras = { itemIds, maps, mobs, npcs, items, skills, quests, respawn, exclusive, mapInfo, itemInfo, skillInfo, stockImages, itemVersions, gear, stockGear, recipeGear, teleports, dialogs, dialogIds: Object.fromEntries(idOf), classNeeds };
writeFileSync(out, JSON.stringify(extras, null, 1));
console.log(Object.fromEntries(Object.entries(extras).map(([k, v]) => [k, Object.keys(v).length])));
