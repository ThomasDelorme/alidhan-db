// One-off (migration 0010): re-keys each piece of equipment `<name slug>-<code>` as the import now does, turns the
// item versions into items of their own, and moves every row pointing to them. New rows first (parents before
// children), then the old ones deleted (children first); each row keeps its source.
// Usage: DB_URL=https://… DB_TOKEN=adb_… (admin) node scripts/rekey-gear.ts <extras.json> [--dry]
import { argv } from 'node:process';
import { readFileSync } from 'node:fs';

const dry = argv.includes('--dry');
const [extrasFile] = argv.slice(2).filter((a) => !a.startsWith('--'));
const url = process.env.DB_URL;
const token = process.env.DB_TOKEN;
if (!url || !extrasFile || (!dry && !token)) {
  console.error('Usage: DB_URL=… DB_TOKEN=… node scripts/rekey-gear.ts <extras.json> [--dry]');
  process.exit(1);
}

type Row = Record<string, any>;
type Op = { table: string; key: Row; set?: Row; delete?: true };
const slug = (s: string) => s.replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/æ/g, 'ae')
  .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// As in the extract: a piece seen without its bonuses gets the code of its image alone.
const gearCode = (image: string) => {
  let h = 0x811c9dc5;
  for (const c of `${image}|`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return (h % 36 ** 4).toString(36).padStart(4, '0');
};

const pieces: Record<string, { code: string; image: string; gameIds: string[] }[]> = JSON.parse(readFileSync(extrasFile, 'utf8')).gear;
const live = ((await (await fetch(`${url}/v1/dump`)).json()) as any).tables as Record<string, Row[]>;
const schema: any = await (await fetch(`${url}/v1/schema`)).json();
const META = new Set(['seq', 'created_at', 'created_by', 'updated_at', 'contributor', 'deleted', 'source']);
const fieldsOf = (table: string, row: Row) => Object.fromEntries(Object.entries(row)
  .filter(([k, v]) => !schema.tables[table].key.includes(k) && !META.has(k) && v !== null)
  .map(([k, v]) => [k, schema.tables[table].fields[k]?.type === 'bool' ? v === 1 || v === true : v]));

// Old id (and old id|version) → new id.
const items = new Map(live.items.filter((r) => !r.deleted).map((r) => [r.id, r]));
const newId = new Map<string, string>();
const pieceFor = (name: string, image?: string) => {
  const list = pieces[name] ?? [];
  const p = list.find((q) => q.image === image) ?? (image ? undefined : list[0]);
  return p ? `${slug(name)}-${p.code}` : image ? `${slug(name)}-${gearCode(image)}` : undefined;
};
for (const r of items.values()) if (r.category === 'gear') newId.set(r.id, pieceFor(r.name, r.image) ?? pieceFor(r.name)!);
for (const v of live.item_variants.filter((v) => !v.deleted)) {
  const parent = items.get(v.item);
  if (parent?.category === 'gear') newId.set(`${v.item}|${v.variant}`, pieceFor(parent.name, v.image ?? parent.image)!);
}

const creates: [string, Op][] = [];
const deletes: [string, Op][] = [];
for (const table of Object.keys(schema.tables)) {
  const keyCols: string[] = schema.tables[table].key;
  for (const row of live[table] ?? []) {
    if (row.deleted) continue;
    const key = Object.fromEntries(keyCols.map((k) => [k, row[k]]));
    const src = row.source as string;
    if (table === 'items' && newId.has(row.id)) {
      creates.push([src, { table, key: { id: newId.get(row.id) }, set: fieldsOf(table, row) }]);
      deletes.push([src, { table, key, delete: true }]);
      continue;
    }
    // A version becomes an item: its parent's fields, then its own.
    if (table === 'item_variants' && newId.has(`${row.item}|${row.variant}`)) {
      const own = fieldsOf(table, row);
      const set = { ...fieldsOf('items', items.get(row.item)!), image: own.image, description: own.description, level: own.level,
        rarity: own.rarity, weight: own.weight, sell_price: own.sell_price, to_check: own.to_check ?? null };
      creates.push([src, { table: 'items', key: { id: newId.get(`${row.item}|${row.variant}`) }, set: Object.fromEntries(Object.entries(set).filter(([, v]) => v != null)) }]);
      deletes.push([src, { table, key, delete: true }]);
      continue;
    }
    const field = table === 'quest_step_needs' || table === 'quest_rewards' ? (row.kind === 'item' ? 'target' : null) : 'item' in row ? 'item' : null;
    const to = field && (newId.get(`${row[field]}|${row.variant}`) ?? newId.get(row[field]));
    if (!to) continue;
    const change: Row = { [field!]: to, ...(row.variant ? { variant: null } : {}) };
    if (keyCols.includes(field!)) {
      const next = { ...row, ...change };
      creates.push([src, { table, key: Object.fromEntries(keyCols.map((k) => [k, next[k]])), set: fieldsOf(table, next) }]);
      deletes.push([src, { table, key, delete: true }]);
    } else {
      creates.push([src, { table, key, set: change }]);
    }
  }
}
deletes.reverse();
const renamed = [...newId].filter(([a, b]) => a !== b);
console.log(`${renamed.length} pieces re-keyed; ${creates.length} rows written, ${deletes.length} deleted`);
for (const [a, b] of renamed.filter(([a]) => /armure-du-conscrit|bandeau|bouclier-leger|insigne/.test(a))) console.log(`  ${a} → ${b}`);
if (dry) {
  for (const [s, o] of creates.filter(([, o]) => o.table !== 'item_stats').slice(0, 12)) console.log(s, JSON.stringify(o));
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
