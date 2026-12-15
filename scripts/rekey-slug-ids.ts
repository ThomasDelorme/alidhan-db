// One-off (migration 0008): re-keys quests and skills by the slug of their name, the old game id kept in `game_id`,
// and moves every row pointing to them. New rows first (parents before children), then the old ones deleted
// (children first); each row keeps its source.
// Usage: DB_URL=https://… DB_TOKEN=adb_… (admin) node scripts/rekey-slug-ids.ts [--dry]
import { argv } from 'node:process';

const dry = argv.includes('--dry');
const url = process.env.DB_URL;
const token = process.env.DB_TOKEN;
if (!url || (!dry && !token)) {
  console.error('Usage: DB_URL=… DB_TOKEN=… node scripts/rekey-slug-ids.ts [--dry]');
  process.exit(1);
}

type Row = Record<string, unknown>;
type Op = { table: string; key: Row; set?: Row; delete?: true };
const slug = (s: string) => s.replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/æ/g, 'ae')
  .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// A skill's rank in digits: `boule-de-feu-2`.
const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
const idOf = (table: string, name: string) => {
  const rank = table === 'skills' && / (I|II|III|IV|V|VI)$/.exec(name);
  return slug(rank ? `${name.slice(0, rank.index)} ${ROMAN[rank[1]]}` : name);
};

const live = ((await (await fetch(`${url}/v1/dump`)).json()) as any).tables as Record<string, Row[]>;
const schema: any = await (await fetch(`${url}/v1/schema`)).json();
const META = new Set(['seq', 'created_at', 'created_by', 'updated_at', 'contributor', 'deleted', 'source']);

const renamed: Record<string, Map<string, string>> = { quests: new Map(), skills: new Map() };
for (const t of ['quests', 'skills']) for (const r of live[t]) if (idOf(t, r.name as string) !== r.id) renamed[t].set(r.id as string, idOf(t, r.name as string));

// Fields pointing to a quest or a skill; `target` only when the reward is a skill.
const REFS: [string, string][] = [['quest', 'quests'], ['required', 'quests'], ['trigger_quest', 'quests'], ['skill', 'skills'], ['target', 'skills']];
const moved = (table: string, row: Row) => {
  const out: Row = {};
  for (const [f, t] of REFS) {
    if (f === 'target' && !(table === 'quest_rewards' && row.kind === 'skill')) continue;
    const to = typeof row[f] === 'string' ? renamed[t].get(row[f] as string) : undefined;
    if (to) out[f] = to;
  }
  if ((table === 'quests' || table === 'skills') && renamed[table].has(row.id as string)) {
    out.id = renamed[table].get(row.id as string);
    if (/^\d+$/.test(row.id as string) && row.game_id == null) out.game_id = row.id;
  }
  return out;
};

const creates: [string, Op][] = [];
const deletes: [string, Op][] = [];
const order = Object.keys(schema.tables);
for (const table of order) {
  const keyCols: string[] = schema.tables[table].key;
  for (const row of live[table] ?? []) {
    const change = moved(table, row);
    if (!Object.keys(change).length) continue;
    const key = Object.fromEntries(keyCols.map((k) => [k, row[k]]));
    const src = row.source as string;
    if (keyCols.some((k) => k in change)) {
      const next = { ...row, ...change };
      const set = Object.fromEntries(Object.entries(next).filter(([k, v]) => !keyCols.includes(k) && !META.has(k) && v !== null)
        .map(([k, v]) => [k, schema.tables[table].fields[k]?.type === 'bool' ? v === 1 || v === true : v]));
      creates.push([src, { table, key: Object.fromEntries(keyCols.map((k) => [k, next[k]])), set }]);
      deletes.push([src, { table, key, delete: true }]);
    } else {
      creates.push([src, { table, key, set: change }]);
    }
  }
}
deletes.reverse();
console.log(`${renamed.quests.size} quests, ${renamed.skills.size} skills renamed; ${creates.length} rows written, ${deletes.length} deleted`);
if (dry) {
  for (const [s, o] of creates.slice(0, 5)) console.log(s, JSON.stringify(o));
  process.exit(0);
}

// Consecutive ops of one source go together, in order.
async function send(list: [string, Op][]) {
  let i = 0;
  while (i < list.length) {
    const source = list[i][0];
    const chunk: Op[] = [];
    while (i < list.length && list[i][0] === source && chunk.length < 200) chunk.push(list[i++][1]);
    for (;;) {
      const r = await fetch(`${url}/v1/changes`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ source, ops: chunk }),
      });
      const body: any = await r.json();
      if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 61_000)); continue; }
      if (!r.ok) {
        console.error('Refused:', body, body.op !== undefined ? JSON.stringify(chunk[body.op]) : '');
        process.exit(1);
      }
      console.log(`  ${i}/${list.length} (${source}): ${body.changes} changes, seq ${body.seq}`);
      break;
    }
  }
}
await send(creates);
await send(deletes);
