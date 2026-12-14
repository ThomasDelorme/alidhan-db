import { TABLES, MAX_LONGTEXT, MAX_TEXT, writable, type Field, type Table } from './schema';
import { HttpError } from './http';
import type { Caller, Env } from './auth';

export const MAX_OPS = 200;

export type Value = string | number | null;
export interface Op {
  table: string;
  key: Record<string, unknown>;
  set?: Record<string, unknown>;
  delete?: boolean;
}

interface Prepared {
  i: number;
  name: string;
  t: Table;
  key: Value[];
  keyJson: string;
  rowId: string;
  set: Map<string, Value>;
  seenAt: Value;
}

type Row = Record<string, Value>;

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const LINE_BREAK = /[\r\n]/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DELETED: Field = { type: 'bool' };

const id = (name: string) => `"${name}"`;
const rowId = (table: string, keyJson: string) => `${table}|${keyJson}`;

function fail(i: number, message: string, field?: string): never {
  throw new HttpError(400, message, { op: i, ...(field ? { field } : {}) });
}

function normalize(i: number, name: string, f: Field, v: unknown, isKey: boolean): Value {
  if (v === null || v === undefined) {
    if (isKey) fail(i, 'Key fields cannot be empty', name);
    return null;
  }
  switch (f.type) {
    case 'text':
    case 'longtext': {
      if (typeof v !== 'string') fail(i, 'Expected a string', name);
      const max = f.type === 'text' ? MAX_TEXT : MAX_LONGTEXT;
      if (v.length > max) fail(i, `Longer than ${max} characters`, name);
      if (CONTROL.test(v) || (f.type === 'text' && LINE_BREAK.test(v))) fail(i, 'Contains control characters', name);
      if (v === '') {
        // '' is only meaningful in a key, as "none" (e.g. the base variant of a map).
        if (!isKey) return null;
        if (f.pattern || f.ref || f.list || f.enum) fail(i, 'Cannot be empty', name);
        return '';
      }
      if (f.pattern && !f.pattern.test(v)) fail(i, `Does not match ${f.pattern.source}`, name);
      if (f.enum && !f.enum.includes(v)) fail(i, `Must be one of: ${f.enum.join(', ')}`, name);
      return v;
    }
    case 'int':
      if (typeof v !== 'number' || !Number.isSafeInteger(v)) fail(i, 'Expected an integer', name);
      if (f.min !== undefined && v < f.min) fail(i, `Must be at least ${f.min}`, name);
      return v;
    case 'bool':
      if (typeof v !== 'boolean') fail(i, 'Expected true or false', name);
      return v ? 1 : 0;
    case 'date':
      if (typeof v !== 'string' || !DATE.test(v) || new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) !== v) {
        fail(i, 'Expected a date (YYYY-MM-DD)', name);
      }
      return v;
    case 'datetime': {
      const ms = typeof v === 'string' ? Date.parse(v) : NaN;
      if (!Number.isFinite(ms)) fail(i, 'Expected an ISO date-time', name);
      return new Date(ms).toISOString();
    }
  }
}

function prepare(op: unknown, i: number, caller: Caller): Prepared {
  if (!op || typeof op !== 'object') fail(i, 'Each op must be an object');
  const { table, key, set, delete: del } = op as Op;
  const t = TABLES[table];
  if (!t) fail(i, `Unknown table: ${table}`);
  if (t.write === 'admin' && caller.role !== 'admin') throw new HttpError(403, `Only admins can write to ${table}`, { op: i });

  if (!key || typeof key !== 'object') fail(i, 'Missing key');
  const extra = Object.keys(key).filter((k) => !t.key.includes(k));
  if (extra.length) fail(i, `Not a key field: ${extra[0]}`, extra[0]);
  const keyValues = t.key.map((k) => normalize(i, k, t.fields[k], key[k], true));
  const keyJson = JSON.stringify(keyValues);

  const fields = writable(t);
  const values = new Map<string, Value>();
  let seenAt: Value = null;
  if (set !== undefined) {
    if (!set || typeof set !== 'object' || Array.isArray(set)) fail(i, '`set` must be an object');
    for (const [name, v] of Object.entries(set)) {
      if (name === 'deleted') {
        values.set(name, normalize(i, name, DELETED, v, false));
        continue;
      }
      const f = fields[name];
      if (!f) fail(i, `Unknown or read-only field: ${name}`, name);
      const value = normalize(i, name, f, v, false);
      if (name === 'seen_at') seenAt = value;
      else values.set(name, value);
    }
  }
  if (del !== undefined) {
    if (del !== true) fail(i, '`delete` must be true when present');
    values.set('deleted', 1);
  }
  if (values.get('deleted') === null) fail(i, '`deleted` cannot be null', 'deleted');
  return { i, name: table, t, key: keyValues, keyJson, rowId: rowId(table, keyJson), set: values, seenAt };
}

interface Ref {
  table: string;
  key: Value[];
}

/** Rows each op points to, given the values the row will have after the op. */
function refsOf(p: Prepared, values: (name: string) => Value): { ref: Ref; field: string }[] {
  const out: { ref: Ref; field: string }[] = [];
  const fields = { ...p.t.fields, ...(p.t.content ? writable(p.t) : {}) };
  for (const [name, f] of Object.entries(fields)) {
    const v = values(name);
    if (v === null || v === '') continue;
    if (f.ref) out.push({ field: name, ref: { table: f.ref, key: [v] } });
    if (f.list) out.push({ field: name, ref: { table: 'lists', key: [f.list, v] } });
    if (f.refBy) {
      const target = f.refBy.tables[String(values(f.refBy.field))];
      if (!target) fail(p.i, `Must be empty when ${f.refBy.field} is ${values(f.refBy.field)}`, name);
      out.push({
        field: name,
        ref: target.startsWith('list:') ? { table: 'lists', key: [target.slice(5), v] } : { table: target, key: [v] },
      });
    }
  }
  for (const [name, f] of Object.entries(p.t.fields)) {
    const kind = f.refBy && values(f.refBy.field);
    if (f.refBy && f.refBy.tables[String(kind)] && !values(name)) fail(p.i, `Required when ${f.refBy.field} is ${kind}`, name);
  }
  for (const parent of p.t.parents ?? []) {
    if (parent.unlessEmpty && (values(parent.unlessEmpty) ?? '') === '') continue;
    const pt = TABLES[parent.table];
    const byParent = Object.fromEntries(Object.entries(parent.cols).map(([local, remote]) => [remote, values(local)]));
    out.push({ field: Object.keys(parent.cols).join('+'), ref: { table: parent.table, key: pt.key.map((k) => byParent[k]) } });
  }
  return out;
}

function selectRow(table: string, t: Table, key: Value[], cols = '*') {
  return { sql: `SELECT ${cols} FROM ${id(table)} WHERE ${t.key.map((k) => `${id(k)} = ?`).join(' AND ')}`, args: key };
}

export interface WriteResult {
  ok: true;
  seq: number;
  changes: number;
}

export async function applyOps(env: Env, caller: Caller, source: string, rawOps: unknown, opts: { bypassOwnership?: boolean } = {}): Promise<WriteResult> {
  if (!Array.isArray(rawOps) || !rawOps.length) throw new HttpError(400, '`ops` must be a non-empty array');
  if (rawOps.length > MAX_OPS) throw new HttpError(400, `At most ${MAX_OPS} ops per request`);
  const ops = rawOps.map((op, i) => prepare(op, i, caller));

  // 1. Current state of every row the ops touch, in one round trip.
  const rowIds = [...new Set(ops.map((p) => p.rowId))];
  const byRowId = new Map(ops.map((p) => [p.rowId, p]));
  const rowReads = rowIds.map((r) => {
    const p = byRowId.get(r)!;
    const s = selectRow(p.name, p.t, p.key);
    return env.DB.prepare(s.sql).bind(...s.args);
  });
  const current = new Map<string, Row | null>();
  (await env.DB.batch<Row>(rowReads)).forEach((res, n) => current.set(rowIds[n], res.results[0] ?? null));

  // 2. Simulate the ops in order: permissions, required fields, and what each one references.
  const state = new Map(current);
  const refs: { p: Prepared; field: string; ref: Ref }[] = [];
  const editions: { p: Prepared; edition: Value; event: Value }[] = [];
  const plans: { p: Prepared; creating: boolean }[] = [];
  for (const p of ops) {
    const before = state.get(p.rowId) ?? null;
    if (!before) {
      if (p.set.get('deleted') === 1) fail(p.i, 'Cannot delete a row that does not exist');
      for (const [name, f] of Object.entries(p.t.fields)) {
        if (f.required && !p.t.key.includes(name) && p.set.get(name) == null) fail(p.i, 'Required to create the row', name);
      }
    } else {
      if (p.set.has('deleted') && p.set.get('deleted') !== before.deleted && caller.role !== 'admin' && !opts.bypassOwnership && before.created_by !== caller.id) {
        throw new HttpError(403, 'Only the row creator or an admin can delete or restore it', { op: p.i });
      }
      if (before.deleted === 1 && p.set.get('deleted') !== 0 && [...p.set.keys()].some((k) => k !== 'deleted')) {
        fail(p.i, 'The row is deleted; restore it with `set: { deleted: false }` first');
      }
      for (const [name, f] of Object.entries(p.t.fields)) {
        if (f.required && p.set.has(name) && p.set.get(name) === null) fail(p.i, 'Cannot be emptied', name);
      }
    }
    const after: Row = { ...(before ?? { deleted: 0, created_by: caller.id }) };
    p.t.key.forEach((k, n) => (after[k] = p.key[n]));
    for (const [k, v] of p.set) after[k] = v;
    state.set(p.rowId, after);
    plans.push({ p, creating: !before });

    if (after.deleted === 1) continue;
    const touched = (name: string) => p.set.has(name) || p.t.key.includes(name) || !before;
    for (const r of refsOf(p, (name) => after[name] ?? null)) {
      if (r.field.split('+').some(touched) || p.set.has(r.field)) refs.push({ p, ...r });
    }
    if (p.t.content && (p.set.has('edition') || p.set.has('event')) && after.edition != null) {
      editions.push({ p, edition: after.edition, event: after.event ?? null });
    }
  }

  // 3. Referenced rows must exist and not be deleted, in the database or earlier in this request.
  const pendingRefs = refs.filter(({ ref }) => {
    const s = state.get(rowId(ref.table, JSON.stringify(ref.key)));
    return !s || s.deleted === 1;
  });
  const checks = [
    ...pendingRefs.map(({ ref }) => {
      const s = selectRow(ref.table, TABLES[ref.table], ref.key, 'deleted');
      return env.DB.prepare(s.sql).bind(...s.args);
    }),
    ...editions.map(({ edition }) => env.DB.prepare('SELECT event, deleted FROM event_editions WHERE id = ?').bind(edition)),
    env.DB.prepare("SELECT deleted FROM lists WHERE list = 'sources' AND value = ?").bind(source),
  ];
  const results = await env.DB.batch<Row>(checks);
  const src = results[results.length - 1].results[0];
  if (!src || src.deleted === 1) throw new HttpError(400, `Unknown source: ${source}`);
  pendingRefs.forEach(({ p, field, ref }, n) => {
    const s = state.get(rowId(ref.table, JSON.stringify(ref.key)));
    const row = results[n].results[0];
    if (s?.deleted === 1 || !row || row.deleted === 1) {
      fail(p.i, `Unknown ${ref.table === 'lists' ? `value in list ${ref.key[0]}` : `row in ${ref.table}`}: ${ref.key.join(', ')}`, field);
    }
  });
  editions.forEach(({ p, edition, event }, n) => {
    const row = results[pendingRefs.length + n].results[0] ?? state.get(rowId('event_editions', JSON.stringify([edition])));
    if (row && row.event !== event) fail(p.i, `Edition ${edition} belongs to event ${row.event}`, 'edition');
  });

  // 4. Write: each field change is logged before the row changes, so `old` is read in the same transaction.
  const now = new Date().toISOString();
  const batch = crypto.randomUUID();
  const stmts: D1PreparedStatement[] = [];
  const logIdx: number[] = [];
  const log = (p: Prepared, field: string, oldSql: string, oldArgs: Value[], value: Value, where = { sql: '', args: [] as Value[] }) => {
    logIdx.push(stmts.length);
    stmts.push(env.DB.prepare(
      `INSERT INTO changes (tbl, key, field, old, new, contributor, source, at, batch)
       SELECT ?, ?, ?, ${oldSql}, ?, ?, ?, ?, ? ${where.sql}`,
    ).bind(p.name, p.keyJson, field, ...oldArgs, value, caller.id, source, now, batch, ...where.args));
  };
  const keyWhere = (p: Prepared) => p.t.key.map((k) => `${id(k)} = ?`).join(' AND ');
  const lastSeq = (p: Prepared) => ({ sql: '(SELECT max(seq) FROM changes WHERE tbl = ? AND key = ?)', args: [p.name, p.keyJson] });

  for (const { p, creating } of plans) {
    const fields = [...p.set].filter(([k, v]) => !(creating && (v === null || k === 'deleted')));
    if (creating) {
      log(p, '*', 'NULL', [], 'created');
      for (const [k, v] of fields) log(p, k, 'NULL', [], v);
      const cols = [...p.t.key, ...fields.map(([k]) => k), 'created_at', 'created_by', 'updated_at', 'contributor', 'seq'];
      const args: Value[] = [...p.key, ...fields.map(([, v]) => v), now, caller.id, now, caller.id];
      if (p.t.content) {
        cols.push('source', 'seen_at');
        args.push(source, p.seenAt);
      }
      const seq = lastSeq(p);
      const placeholders = cols.map((c) => (c === 'seq' ? seq.sql : '?'));
      const seqAt = cols.indexOf('seq');
      args.splice(seqAt, 0, ...seq.args);
      stmts.push(env.DB.prepare(`INSERT INTO ${id(p.name)} (${cols.map(id).join(', ')}) VALUES (${placeholders.join(', ')})`).bind(...args));
      continue;
    }
    if (!fields.length) continue;
    const where = keyWhere(p);
    for (const [k, v] of fields) {
      log(p, k, `(SELECT ${id(k)} FROM ${id(p.name)} WHERE ${where})`, p.key, v,
        { sql: `WHERE EXISTS (SELECT 1 FROM ${id(p.name)} WHERE ${where} AND ${id(k)} IS NOT ?)`, args: [...p.key, v] });
    }
    const sets = [...fields.map(([k]) => `${id(k)} = ?`), 'updated_at = ?', 'contributor = ?'];
    const args: Value[] = [...fields.map(([, v]) => v), now, caller.id];
    if (p.t.content) {
      sets.push('source = ?', 'seen_at = COALESCE(?, seen_at)');
      args.push(source, p.seenAt);
    }
    const seq = lastSeq(p);
    sets.push(`seq = ${seq.sql}`);
    args.push(...seq.args, ...p.key, ...fields.map(([, v]) => v));
    stmts.push(env.DB.prepare(
      `UPDATE ${id(p.name)} SET ${sets.join(', ')} WHERE ${where} AND (${fields.map(([k]) => `${id(k)} IS NOT ?`).join(' OR ')})`,
    ).bind(...args));
  }
  stmts.push(env.DB.prepare('SELECT max(seq) AS seq FROM changes'));

  let out: D1Result[];
  try {
    out = await env.DB.batch(stmts);
  } catch (e) {
    if (/UNIQUE constraint failed/.test(String(e))) throw new HttpError(409, 'Another write created the same row; retry');
    throw e;
  }
  const changes = logIdx.reduce((n, i) => n + (out[i].meta.changes ?? 0), 0);
  return { ok: true, seq: (out[out.length - 1].results[0] as { seq: number }).seq, changes };
}
