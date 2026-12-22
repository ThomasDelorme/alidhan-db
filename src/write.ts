import { TABLES, MAX_LONGTEXT, MAX_TEXT, writable, type Field, type Table } from './schema';
import { HttpError } from './http';
import type { Caller, Env } from './auth';
import { dialogId, plainText } from './dialog';
import { sameSteps } from './roles';

export const MAX_OPS = 200;

export type Value = string | number | null;
export interface Op {
  table: string;
  key: Record<string, unknown>;
  set?: Record<string, unknown>;
  delete?: boolean;
}

export interface Prepared {
  /** Fields merged with a correction: logged as one, so the corrected cells stay kept. */
  merged?: Set<string>;
  i: number;
  name: string;
  t: Table;
  key: Value[];
  keyJson: string;
  rowId: string;
  set: Map<string, Value>;
  seenAt: Value;
}

export type Row = Record<string, Value>;

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const LINE_BREAK = /[\r\n]/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DELETED: Field = { type: 'bool' };

const id = (name: string) => `"${name}"`;
// A map's zone is the folder of its image: `maps/cyrosh/…`, `maps/strongholds/borgovil/…`.
const zoneOf = (image: Value) => /^maps\/(?:strongholds\/)?([^/]+)\//.exec(String(image ?? ''))?.[1] ?? null;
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

export function prepare(op: unknown, i: number, caller: Caller, now: string, internal = false): Prepared {
  if (!op || typeof op !== 'object') fail(i, 'Each op must be an object');
  const { table, key, set, delete: del } = op as Op;
  const t = TABLES[table];
  if (!t) fail(i, `Unknown table: ${table}`);
  if (t.write === 'admin' && caller.role !== 'admin' && !internal) throw new HttpError(403, `Only admins can write to ${table}`, { op: i });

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
      // A date in the future is a wrong clock.
      if (name === 'seen_at' && t.content) seenAt = value !== null && value > now ? now : value;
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
  /** Import only: fields left as a person corrected them. */
  kept?: { op: number; field: string }[];
  /** Ops that named a dialogue by its text: their key, with the id the database gave it. */
  keys?: { op: number; key: Record<string, unknown> }[];
}

export interface WriteOptions {
  bypassOwnership?: boolean;
  /** What a tool saw in the game: a field a person corrected is only replaced by a new sighting (see keepCorrections). */
  import?: boolean;
  /** Whether a field's change counts as an import, when it differs by field (undo). */
  importOf?: (table: string, keyJson: string, field: string) => boolean;
}

// The latest change of each field of the rows, and the last import before it: [source, value, seq].
const LAST_CHANGES = `
  WITH r(tbl, key) AS (SELECT value ->> 0, value ->> 1 FROM json_each(?)),
  l AS (SELECT c.tbl, c.key, c.field, max(c.seq) AS seq FROM r JOIN changes c ON c.tbl = r.tbl AND c.key = r.key GROUP BY 1, 2, 3)
  SELECT c.tbl, c.key, c.field, c.seq, c.at, c.import,
    (SELECT json_array(p.source, p.new, p.seq) FROM changes p WHERE p.tbl = c.tbl AND p.key = c.key AND p.field = c.field
      AND p.seq < c.seq AND p.import = 1 ORDER BY p.seq DESC LIMIT 1) AS prev
  FROM l JOIN changes c ON c.seq = l.seq`;
const REPORTS = `
  SELECT g.* FROM json_each(?) j JOIN game_values g ON g.row_table = j.value ->> 0 AND g.row_key = j.value ->> 1
  WHERE g.source = ?`;

/** A value as game_values stores it: JSON, or a hash when too long to store. */
async function report(v: unknown): Promise<string> {
  const s = JSON.stringify(v ?? null);
  if (s.length <= MAX_LONGTEXT) return s;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return '#' + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const CELLS = ['blocked', 'free'] as const;
type Cell = 'blocked' | 'free' | undefined;

/** A map's cells from its two bitmaps. */
function cellsOf(blocked: unknown, free: unknown): Cell[] {
  const [b, f] = [blocked, free].map((v) => (typeof v === 'string' ? Uint8Array.from(atob(v), (c) => c.charCodeAt(0)) : new Uint8Array(0)));
  const has = (a: Uint8Array, i: number) => ((a[i >> 3] ?? 0) >> (i & 7)) & 1;
  return Array.from({ length: Math.max(b.length, f.length) * 8 }, (_, i) => (has(b, i) ? 'blocked' : has(f, i) ? 'free' : undefined));
}
function bitmap(cells: Cell[], state: Cell): string | null {
  const bytes = new Uint8Array(Math.ceil(cells.length / 8));
  cells.forEach((c, i) => { if (c === state) bytes[i >> 3] |= 1 << (i & 7); });
  return bytes.some((v) => v) ? btoa(String.fromCharCode(...bytes)) : null;
}

/**
 * Cells of a corrected map: those not seen yet are added. One that contradicts the map follows the same rule as a
 * corrected field: taken when the tool saw it change after the correction, else kept as it is and, if new, to review.
 */
function mergeCells(row: Row, seen: Cell[], before: Cell[], newer: boolean) {
  const cells = cellsOf(row.blocked, row.free);
  let kept = false;
  let news = false;
  for (let i = 0; i < Math.max(cells.length, seen.length); i++) {
    if (!seen[i] || seen[i] === cells[i]) continue;
    if (!cells[i] || (newer && before[i] && before[i] !== seen[i])) cells[i] = seen[i];
    else {
      kept = true;
      if (before[i] !== seen[i]) news = true;
    }
  }
  return { blocked: bitmap(cells, 'blocked'), free: bitmap(cells, 'free'), kept, news };
}

/**
 * A field a person changed last is a correction. An import replaces it only when the tool's report differs from its
 * previous one and was seen after the correction: a tool repeating an old value never undoes it. Otherwise the field
 * is left out and the report noted in game_values, open for review when it differs from the correction.
 */
async function keepCorrections(env: Env, caller: Caller, source: string, ops: Prepared[], current: Map<string, Row | null>, now: string,
  follow: (p: Prepared, name: string, v: Value) => Value) {
  const targets = ops.filter((p) => p.name !== 'game_values' && current.get(p.rowId));
  const kept: { op: number; field: string }[] = [];
  if (!targets.length) return { ops, kept };
  const rows = JSON.stringify([...new Set(targets.map((p) => p.rowId))].map((r) => [r.slice(0, r.indexOf('|')), r.slice(r.indexOf('|') + 1)]));
  const [last, reports] = await env.DB.batch<Row>([
    env.DB.prepare(LAST_CHANGES).bind(rows),
    env.DB.prepare(REPORTS).bind(rows, source),
  ]);
  const lastOf = new Map(last.results.map((c) => [`${c.tbl}|${c.key}|${c.field}`, c]));
  const reportOf = new Map(reports.results.map((g) => [`${g.row_table}|${g.row_key}|${g.field}`, g]));
  const out: Prepared[] = [];
  const noted: Prepared[] = [];
  for (const p of ops) {
    const row = p.name === 'game_values' ? null : current.get(p.rowId);
    if (!row) {
      out.push(p);
      continue;
    }
    const correction = (f: string) => {
      const c = lastOf.get(`${p.rowId}|${f}`);
      return c && c.import !== 1 ? c : null;
    };
    // A row a person deleted stays deleted.
    if (row.deleted === 1 && correction('deleted')) {
      kept.push({ op: p.i, field: 'deleted' });
      continue;
    }
    // The tool's previous report: noted since the correction, or else the value it imported before it.
    const reported = async (f: string) => {
      const g = reportOf.get(`${p.rowId}|${f}`);
      const c = lastOf.get(`${p.rowId}|${f}`);
      const prev = c?.import === 1 ? [c.source, c.new, c.seq] as [string, Value, number]
        : c?.prev ? (JSON.parse(c.prev as string) as [string, Value, number]) : null;
      return g && (!prev || prev[0] !== source || (g.seq as number) > prev[2]) ? (g.value as string)
        : prev && prev[0] === source ? await report(prev[1]) : null;
    };
    const note = (f: string, value: string, previous: string | null, open: boolean) => {
      const g = reportOf.get(`${p.rowId}|${f}`);
      if (g && g.value === value && g.previous === previous && (g.open === 1) === open) return;
      noted.push(prepare({
        table: 'game_values', key: { row_table: p.name, row_key: p.keyJson, field: f, source },
        set: { value, previous, open, seen_at: p.seenAt },
      }, p.i, caller, now, true));
    };
    const cellFields = p.name === 'maps' ? CELLS.filter((f) => p.set.has(f)) : [];
    const cellFixes = cellFields.length ? CELLS.map(correction).filter((c) => c !== null) : [];
    if (cellFixes.length) {
      const [bb, bf] = await Promise.all(CELLS.map(async (f) => {
        const v = await reported(f);
        return v && !v.startsWith('#') ? JSON.parse(v) : null;
      }));
      const newer = p.seenAt !== null && cellFixes.every((c) => (p.seenAt as string) > (c.at as string));
      const m = mergeCells(row, cellsOf(p.set.get('blocked'), p.set.get('free')), cellsOf(bb, bf), newer);
      const wasOpen = CELLS.some((f) => reportOf.get(`${p.rowId}|${f}`)?.open === 1);
      for (const f of CELLS) {
        const g = reportOf.get(`${p.rowId}|${f}`);
        if (p.set.has(f)) {
          const value = await report(p.set.get(f));
          const changed = g && g.value !== value;
          note(f, value, changed ? (g.value as string) : ((g?.previous as string | undefined) ?? null), m.kept && (m.news || wasOpen));
        } else if (!m.kept && g?.open === 1) note(f, g.value as string, g.previous as string | null, false);
        p.set.delete(f);
        if (m[f] !== (row[f] ?? null)) {
          p.set.set(f, m[f]);
          (p.merged ??= new Set()).add(f);
        }
      }
      if (m.kept) for (const f of cellFields) kept.push({ op: p.i, field: f });
    }
    for (const [f, v] of [...p.set]) {
      const c = correction(f);
      if (!c || p.merged?.has(f)) continue;
      const value = await report(v);
      const g = reportOf.get(`${p.rowId}|${f}`);
      let before = await reported(f);
      // A report naming a row since moved names its new key.
      if (before !== null && !before.startsWith('#')) before = await report(follow(p, f, JSON.parse(before)));
      const changed = before !== null && before !== value;
      let open: boolean;
      if (row[f] === v || (changed && p.seenAt !== null && (p.seenAt as string) > (c.at as string))) open = false;
      else {
        p.set.delete(f);
        kept.push({ op: p.i, field: f });
        // Unchanged: as it was (a person may have closed it).
        open = before === null ? true : changed || (before === value && g?.open === 1);
      }
      const previous = changed ? before : ((g?.previous as string | undefined) ?? null);
      note(f, value, previous, open);
    }
    out.push(p);
  }
  for (const n of noted) current.set(n.rowId, reportOf.get(`${n.key[0]}|${n.key[1]}|${n.key[2]}`) ?? null);
  return { ops: [...out, ...noted], kept };
}

/** A row moved or merged into another (same_as `same`) is written at the key it went to, and so are references to it. */
/** Ops on a moved row or naming one go to its new key. Returns how to follow a reference of an op the same way. */
async function redirect(env: Env, ops: Prepared[], more: [string, string][] = []): Promise<(p: Prepared, name: string, v: Value) => Value> {
  const { results } = await env.DB.prepare("SELECT row_table, row_key, other_key FROM same_as WHERE verdict = 'same' AND deleted = 0").all<Row>();
  if (!results.length && !more.length) return (_p, _name, v) => v;
  const to = new Map([...results.map((r) => [`${r.row_table}|${r.row_key}`, r.other_key as string] as [string, string]), ...more]);
  // A merge undone in this request no longer redirects.
  for (const p of ops) if (p.name === 'same_as' && p.set.get('deleted') === 1) to.delete(`${p.key[0]}|${p.key[1]}`);
  const follow = (table: string, keyJson: string) => {
    for (let n = 0; n < 5 && to.has(`${table}|${keyJson}`); n++) keyJson = to.get(`${table}|${keyJson}`)!;
    return keyJson;
  };
  const one = (table: string | undefined, v: Value) =>
    table && typeof v === 'string' && v !== '' ? (JSON.parse(follow(table, JSON.stringify([v]))) as Value[])[0] : v;
  const value = (p: Prepared, name: string) => (p.set.has(name) ? p.set.get(name)! : p.t.key.includes(name) ? p.key[p.t.key.indexOf(name)] : null);
  const targetOf = (p: Prepared, name: string) => {
    const f = p.t.fields[name];
    const by = f?.refBy?.tables[String(value(p, f.refBy.field))];
    return f?.ref ?? (by && !by.startsWith('list:') ? by : undefined);
  };
  for (const p of ops) {
    const value = (name: string) => (p.set.has(name) ? p.set.get(name)! : p.t.key.includes(name) ? p.key[p.t.key.indexOf(name)] : null);
    const target = (name: string) => targetOf(p, name);
    for (const [name, v] of p.set) p.set.set(name, one(target(name), v));
    p.key = JSON.parse(follow(p.name, JSON.stringify(p.key)));
    if (p.t.key.length > 1) p.key = p.key.map((v, n) => one(target(p.t.key[n]), v));
    // A row with a wider key (npc + dialog) is followed through the links that name it.
    for (const pr of p.t.parents ?? []) {
      const pk = TABLES[pr.table].key;
      if (pk.length < 2) continue;
      const local = Object.fromEntries(Object.entries(pr.cols).map(([l, parent]) => [parent, l]));
      if (!pk.every((k) => k in local)) continue;
      const cur = pk.map((k) => value(local[k]));
      if (cur.some((v) => v === null || v === '')) continue;
      const next = JSON.parse(follow(pr.table, JSON.stringify(cur))) as Value[];
      pk.forEach((k, n) => {
        if (next[n] === cur[n]) return;
        const c = local[k];
        if (p.t.key.includes(c)) p.key[p.t.key.indexOf(c)] = next[n];
        else p.set.set(c, next[n]);
      });
    }
    p.keyJson = JSON.stringify(p.key);
    p.rowId = rowId(p.name, p.keyJson);
  }
  return (p, name, v) => one(targetOf(p, name), v);
}

/**
 * A dialogue named `{ text }` in a key or a field gets the id the database computes from it; a dialogue given only by
 * its text in the key takes that text. `textIds`: the id each dialogue op's text gives, to check a new row's id.
 */
async function resolveDialogs(rawOps: unknown[]) {
  const keys: { op: number; key: Record<string, unknown> }[] = [];
  const textIds = new Map<number, string>();
  const ops = await Promise.all(rawOps.map(async (op, i) => {
    if (!op || typeof op !== 'object') return op;
    const { table, key, set } = op as Op;
    const t = TABLES[table];
    if (!t || !Object.values(t.fields).some((f) => f.dialog)) return op;
    const swap = async (o: Record<string, unknown> | undefined) => {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return { o, texts: {} as Record<string, string> };
      const out = { ...o };
      const texts: Record<string, string> = {};
      for (const [name, v] of Object.entries(o)) {
        if (!t.fields[name]?.dialog || !v || typeof v !== 'object') continue;
        const text = (v as { text?: unknown }).text;
        if (typeof text !== 'string' || !plainText(text)) fail(i, 'A dialogue is named by its id or as { text }', name);
        texts[name] = text;
        out[name] = await dialogId(text);
      }
      return { o: out, texts };
    };
    const k = await swap(key);
    const s = await swap(set);
    let newSet = s.o;
    if (table === 'dialogs') {
      if (k.texts.dialog !== undefined && (newSet as Op['set'])?.text === undefined) newSet = { ...newSet, text: plainText(k.texts.dialog) };
      const text = (newSet as Op['set'])?.text;
      if (typeof text === 'string' && plainText(text)) textIds.set(i, await dialogId(text));
    }
    if (Object.keys(k.texts).length) keys.push({ op: i, key: k.o! });
    return { ...(op as Op), key: k.o, ...(newSet !== undefined ? { set: newSet } : {}) };
  }));
  return { ops, keys: keys.sort((a, b) => a.op - b.op), textIds };
}

export async function applyOps(env: Env, caller: Caller, source: string, rawOps: unknown, opts: WriteOptions = {}): Promise<WriteResult> {
  if (!Array.isArray(rawOps) || !rawOps.length) throw new HttpError(400, '`ops` must be a non-empty array');
  if (rawOps.length > MAX_OPS) throw new HttpError(400, `At most ${MAX_OPS} ops per request`);
  const now = new Date().toISOString();
  const named = await resolveDialogs(rawOps);
  let ops = named.ops.map((op, i) => prepare(op, i, caller, now));
  if (opts.import || caller.role !== 'admin' || (source !== 'admin' && !opts.bypassOwnership)) {
    for (const p of ops) for (const name of p.set.keys()) if (p.t.fields[name]?.manual) fail(p.i, 'Set by hand by an admin only', name);
  }
  const givenId = new Map(ops.filter((p) => p.name === 'dialogs').map((p) => [p.i, p.key[1]]));
  let follow = await redirect(env, ops);
  // Undo and the admin page write rows as given.
  if (opts.import || (source !== 'admin' && !opts.bypassOwnership)) {
    const found = await sameSteps(env, caller, ops, now);
    ops = found.ops;
    if (found.moved.length) follow = await redirect(env, ops, found.moved);
  }
  if (opts.import) {
    for (const p of ops) if (p.t.content && p.seenAt === null) fail(p.i, 'An import must say when the value was seen', 'seen_at');
  }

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
  let kept: WriteResult['kept'];
  if (opts.import) ({ ops, kept } = await keepCorrections(env, caller, source, ops, current, now, follow));

  const zones = ops.some((p) => p.name === 'maps')
    ? new Set((await env.DB.prepare('SELECT id FROM zones WHERE deleted = 0').all<{ id: string }>()).results.map((r) => r.id))
    : new Set<string>();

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
    // A new dialogue's id is the one its text gives, so every tool lands on the same row.
    const want = !before && p.name === 'dialogs' ? named.textIds.get(p.i) : undefined;
    if (want && want !== givenId.get(p.i)) fail(p.i, `This text's id is ${want}: give it, or name the dialogue as { text }`, 'dialog');
    const after: Row = { ...(before ?? { deleted: 0, created_by: caller.id }) };
    p.t.key.forEach((k, n) => (after[k] = p.key[n]));
    for (const [k, v] of p.set) after[k] = v;
    if (p.name === 'maps' && after.zone == null && !p.set.has('zone')) {
      const z = zoneOf(after.image);
      const zone = z && state.get(rowId('zones', JSON.stringify([z])));
      if (z && (zone ? zone.deleted !== 1 : zones.has(z))) p.set.set('zone', after.zone = z);
    }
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
  const batch = crypto.randomUUID();
  const stmts: D1PreparedStatement[] = [];
  const logIdx: number[] = [];
  const imported = (p: Prepared, field: string) => (opts.importOf ? opts.importOf(p.name, p.keyJson, field) : !!opts.import && !p.merged?.has(field)) ? 1 : 0;
  const log = (p: Prepared, field: string, oldSql: string, oldArgs: Value[], value: Value, where = { sql: '', args: [] as Value[] }) => {
    logIdx.push(stmts.length);
    stmts.push(env.DB.prepare(
      `INSERT INTO changes (tbl, key, field, old, new, contributor, source, at, batch, import)
       SELECT ?, ?, ?, ${oldSql}, ?, ?, ?, ?, ?, ? ${where.sql}`,
    ).bind(p.name, p.keyJson, field, ...oldArgs, value, caller.id, source, now, batch, imported(p, field), ...where.args));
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
  return { ok: true, seq: (out[out.length - 1].results[0] as { seq: number }).seq, changes, ...(kept ? { kept } : {}),
    ...(named.keys.length ? { keys: named.keys } : {}) };
}
