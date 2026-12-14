// Reads a snapshot of the alidhan-tools server database and keeps what the encyclopedia export leaves out:
// game image paths, exact HP, game ids of skills and quests, measured respawn times, exclusive quests. No player data.
// Usage: node scripts/extract-alidhan-tools.ts <alidhan.db> <out.json>
import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';

const [dbPath, out] = process.argv.slice(2);
const db = new DatabaseSync(dbPath, { readOnly: true });
const all = (store: string) => db.prepare('SELECT data FROM records WHERE store = ?').all(store).map((r: any) => JSON.parse(r.data));
const IMG = 'https://data.alidhan-renaissance.fr/img/';
const path = (url?: string) => (url?.startsWith(IMG) ? url.slice(IMG.length) : undefined);

const maps: Record<string, string> = {};
const mobs: Record<string, { image?: string; hp?: number; level?: number }> = {};
const npcs: Record<string, string> = {};
for (const m of all('maps')) {
  if (path(m.image)) maps[m.id] = path(m.image)!;
  for (const mo of Object.values<any>(m.monsters ?? {})) {
    const e = (mobs[mo.name] ??= {});
    e.image ??= path(mo.image);
    if (mo.maxHealth && !mo.maxHealthEstimated) e.hp = Math.max(e.hp ?? 0, mo.maxHealth);
    if (mo.level) e.level ??= mo.level;
  }
  for (const n of m.npcs ?? []) if (path(n.image)) npcs[n.key] ??= path(n.image)!;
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

const extras = { maps, mobs, npcs, items, skills, quests, respawn, exclusive };
writeFileSync(out, JSON.stringify(extras, null, 1));
console.log(Object.fromEntries(Object.entries(extras).map(([k, v]) => [k, Object.keys(v).length])));
