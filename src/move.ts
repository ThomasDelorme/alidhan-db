import { CONTENT_META, CONTENT, META, TABLES, type Table } from './schema';
import { HttpError, json } from './http';
import type { Caller, Env } from './auth';
import { applyOps, type Value } from './write';

export const MAX_MOVES = 50;

type Row = Record<string, Value>;

const id = (name: string) => `"${name}"`;
const columns = (t: Table) => [...t.key, ...Object.keys(t.fields).filter((f) => !t.key.includes(f)),
  ...(t.content ? [...Object.keys(CONTENT), ...CONTENT_META] : []), ...META];
const keyWhere = (t: Table) => t.key.map((k) => `${id(k)} = ?`).join(' AND ');

/** What points to a row of `table`: `cols` maps each of its key columns to the pointing table's column. A reference
 * whose table depends on another field names it: [field, value]. */
type Pointer = { name: string; cols: Record<string, string>; when?: [string, string] };
function pointersTo(table: string): Pointer[] {
  const t = TABLES[table];
  const out = new Map<string, Pointer>();
  const add = (p: Pointer) => out.set(JSON.stringify(p), p);
  for (const [name, pt] of Object.entries(TABLES)) {
    if (t.key.length === 1) {
      for (const [field, def] of Object.entries(pt.fields)) {
        if (def.ref === table) add({ name, cols: { [t.key[0]]: field } });
        for (const [v, target] of Object.entries(def.refBy?.tables ?? {})) if (target === table) add({ name, cols: { [t.key[0]]: field }, when: [def.refBy!.field, v] });
      }
    }
    for (const pr of pt.parents ?? []) {
      const cols = Object.fromEntries(Object.entries(pr.cols).map(([local, parent]) => [parent, local]));
      if (pr.table === table && t.key.every((k) => k in cols)) add({ name, cols: Object.fromEntries(t.key.map((k) => [k, cols[k]])) });
    }
  }
  return [...out.values()];
}

/**
 * Gives a row a new key (`{ table, from, to }`, each with every key column) and makes every row pointing to it
 * follow: a row keyed by it moves too, any other reference is rewritten. A moved row keeps its history, so what a
 * person corrected stays a correction; the old row is deleted and noted in same_as, so writes to the old key land on
 * the new one. A new key already taken merges: the links move to it, the old row is deleted.
 */
export async function moveRows(env: Env, caller: Caller, body: any): Promise<Response> {
  const moves = body?.moves;
  const source = body?.source ?? 'admin';
  if (!Array.isArray(moves) || !moves.length || moves.length > MAX_MOVES) throw new HttpError(400, `\`moves\`: 1 to ${MAX_MOVES} moves`);
  const src = await env.DB.prepare("SELECT deleted FROM lists WHERE list = 'sources' AND value = ?").bind(source).first<Row>();
  if (!src || src.deleted === 1) throw new HttpError(400, `Unknown source: ${source}`);
  const done = [];
  for (const [i, m] of moves.entries()) {
    const t = TABLES[m?.table];
    if (!t) throw new HttpError(400, `Unknown table: ${m?.table}`, { move: i });
    const ok = (v: unknown) => (typeof v === 'string' && v !== '') || Number.isInteger(v);
    const from = t.key.map((k) => m.from?.[k]);
    const to = t.key.map((k) => m.to?.[k]);
    if (![...from, ...to].every(ok) || from.every((v, n) => v === to[n])) {
      throw new HttpError(400, `Give from and to as { ${t.key.join(', ')} }`, { move: i });
    }
    for (const [n, k] of t.key.entries()) {
      const f = t.fields[k];
      if (from[n] !== to[n] && f.pattern && !f.pattern.test(String(to[n]))) throw new HttpError(400, `Does not match ${f.pattern.source}`, { move: i, field: k });
    }
    done.push({ ...(await moveOne(env, caller, source, m.table, from, to, i)), from: m.from, to: m.to, fromKey: from, toKey: to });
  }
  // Writes to an old key go to the new one from now on.
  await applyOps(env, caller, source, done.map((d) => ({
    table: 'same_as', key: { row_table: d.table, row_key: JSON.stringify(d.fromKey), other_key: JSON.stringify(d.toKey) }, set: { verdict: 'same' },
  })));
  return json({ ok: true, moved: done.map(({ fromKey, toKey, ...d }) => d) });
}

async function moveOne(env: Env, caller: Caller, source: string, table: string, from: Value[], to: Value[], i: number) {
  const t = TABLES[table];
  const read = (name: string, keys: Value[]) =>
    env.DB.prepare(`SELECT * FROM ${id(name)} WHERE ${keyWhere(TABLES[name])}`).bind(...keys).first<Row>();
  const row = await read(table, from);
  if (!row || row.deleted === 1) throw new HttpError(404, `No live row in ${table}: ${JSON.stringify(from)}`, { move: i });

  // The rows pointing to it: one keyed by it moves, deleted ones too (a removal a person made stays one), any other
  // live one is rewritten.
  const changed = t.key.filter((_, n) => from[n] !== to[n]);
  const newOf = (k: string) => to[t.key.indexOf(k)];
  const pointers = pointersTo(table);
  const found = await env.DB.batch<Row>(pointers.map(({ name, cols, when }) =>
    env.DB.prepare(`SELECT * FROM ${id(name)} WHERE ${t.key.map((k) => `${id(cols[k])} = ?`).join(' AND ')} ${when ? ` AND ${id(when[0])} = ?` : ''}`)
      .bind(...from, ...(when ? [when[1]] : []))));
  const moving: { name: string; old: Value[]; next: Value[]; deleted?: boolean }[] = [{ name: table, old: from, next: to }];
  const seen = new Set([`${table}|${JSON.stringify(from)}`]);
  const rewriting: { name: string; key: Value[]; field: string; old: Value; value: Value }[] = [];
  pointers.forEach(({ name, cols }, n) => {
    const pt = TABLES[name];
    for (const r of found[n].results) {
      const key = pt.key.map((c) => r[c]);
      const set = new Map(changed.map((k) => [cols[k], newOf(k)]));
      if ([...set.keys()].some((c) => pt.key.includes(c))) {
        if (seen.has(`${name}|${JSON.stringify(key)}`)) continue;
        seen.add(`${name}|${JSON.stringify(key)}`);
        moving.push({ name, old: key, next: pt.key.map((c) => (set.has(c) ? set.get(c)! : r[c])), deleted: r.deleted === 1 });
      } else if (r.deleted !== 1) for (const [field, value] of set) rewriting.push({ name, key, field, old: r[field], value });
    }
  });
  // A reference on a row that moves is rewritten on its new row.
  const movedTo = new Map(moving.map((mv) => [`${mv.name}|${JSON.stringify(mv.old)}`, mv.next]));
  for (const rw of rewriting) rw.key = movedTo.get(`${rw.name}|${JSON.stringify(rw.key)}`) ?? rw.key;
  const targets = await env.DB.batch<Row>(moving.map((mv) =>
    env.DB.prepare(`SELECT deleted FROM ${id(mv.name)} WHERE ${keyWhere(TABLES[mv.name])}`).bind(...mv.next)));

  const now = new Date().toISOString();
  const batch = crypto.randomUUID();
  const stmts: D1PreparedStatement[] = [];
  const log = (name: string, keyJson: string, field: string, old: Value, value: Value, imported: string | number = 1, args: Value[] = []) =>
    stmts.push(env.DB.prepare(`INSERT INTO changes (tbl, key, field, old, new, contributor, source, at, batch, import)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${typeof imported === 'string' ? imported : '?'})`)
      .bind(name, keyJson, field, old, value, caller.id, source, now, batch, ...(typeof imported === 'string' ? args : [imported])));
  const lastSeq = '(SELECT max(seq) FROM changes WHERE tbl = ? AND key = ?)';

  moving.forEach((mv, n) => {
    const mt = TABLES[mv.name];
    const oldJson = JSON.stringify(mv.old);
    const newJson = JSON.stringify(mv.next);
    const target = targets[n].results[0];
    if (!target || target.deleted === 1) {
      if (target) stmts.push(env.DB.prepare(`DELETE FROM ${id(mv.name)} WHERE ${keyWhere(mt)}`).bind(...mv.next));
      // Its history comes along: the last change of each field says who set it.
      stmts.push(env.DB.prepare(`INSERT INTO changes (tbl, key, field, old, new, contributor, source, at, batch, import)
        SELECT tbl, ?, field, old, new, contributor, source, at, batch, import FROM changes WHERE tbl = ? AND key = ? ORDER BY seq`)
        .bind(newJson, mv.name, oldJson));
      log(mv.name, newJson, '*', oldJson, 'moved');
      const cols = columns(mt);
      const exprs = cols.map((c) => (mt.key.includes(c) ? '?' : c === 'seq' ? lastSeq : c === 'updated_at' ? '?' : id(c)));
      const args: Value[] = [];
      for (const c of cols) {
        if (mt.key.includes(c)) args.push(mv.next[mt.key.indexOf(c)]);
        else if (c === 'seq') args.push(mv.name, newJson);
        else if (c === 'updated_at') args.push(now);
      }
      stmts.push(env.DB.prepare(`INSERT INTO ${id(mv.name)} (${cols.map(id).join(', ')}) SELECT ${exprs.join(', ')} FROM ${id(mv.name)} WHERE ${keyWhere(mt)}`)
        .bind(...args, ...mv.old));
    }
    if (mv.deleted) return;
    log(mv.name, oldJson, 'deleted', 0, 1);
    stmts.push(env.DB.prepare(`UPDATE ${id(mv.name)} SET deleted = 1, updated_at = ?, contributor = ?, seq = ${lastSeq} WHERE ${keyWhere(mt)}`)
      .bind(now, caller.id, mv.name, oldJson, ...mv.old));
  });
  for (const rw of rewriting) {
    const rt = TABLES[rw.name];
    const keyJson = JSON.stringify(rw.key);
    // The reference keeps who set it: an import stays an import, a correction a correction.
    log(rw.name, keyJson, rw.field, rw.old, rw.value, `COALESCE((SELECT import FROM changes WHERE tbl = ? AND key = ? AND field = ? ORDER BY seq DESC LIMIT 1), 1)`,
      [rw.name, keyJson, rw.field]);
    stmts.push(env.DB.prepare(`UPDATE ${id(rw.name)} SET ${id(rw.field)} = ?, updated_at = ?, contributor = ?, seq = ${lastSeq} WHERE ${keyWhere(rt)}`)
      .bind(rw.value, now, caller.id, rw.name, keyJson, ...rw.key));
  }
  await env.DB.batch(stmts);
  return { table, merged: !!targets[0].results[0] && targets[0].results[0].deleted !== 1, links: moving.filter((mv) => !mv.deleted).length - 1, references: rewriting.length };
}
