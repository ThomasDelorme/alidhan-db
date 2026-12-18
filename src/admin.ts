import { TABLES } from './schema';
import { HttpError, json } from './http';
import { hashToken, newToken, type Caller, type Env } from './auth';
import { applyOps, MAX_OPS, type Op, type Value } from './write';

const NAME = /^[\p{L}\p{N} _.-]{2,40}$/u;

export async function listContributors(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.name, c.role, c.created_at, c.revoked_at,
            (SELECT max(at) FROM changes WHERE contributor = c.id) AS last_change,
            (SELECT count(*) FROM changes WHERE contributor = c.id) AS change_count
     FROM contributors c ORDER BY c.id`,
  ).all();
  return json({ contributors: results });
}

/** Replaces the contributor's token. Only its hash is stored: the token is shown once. */
async function issueToken(env: Env, contributor: number, now: string): Promise<string> {
  const token = newToken();
  await env.DB.batch([
    env.DB.prepare('UPDATE tokens SET revoked_at = ? WHERE contributor = ? AND revoked_at IS NULL').bind(now, contributor),
    env.DB.prepare('INSERT INTO tokens (hash, contributor, created_at) VALUES (?, ?, ?)').bind(await hashToken(token), contributor, now),
  ]);
  return token;
}

export async function createContributor(env: Env, body: any): Promise<Response> {
  const name = body?.name;
  const role = body?.role ?? 'contributor';
  if (typeof name !== 'string' || !NAME.test(name)) throw new HttpError(400, 'Name: 2 to 40 letters, digits, spaces, _ . -');
  if (role !== 'contributor' && role !== 'admin') throw new HttpError(400, 'Role: contributor or admin');
  const now = new Date().toISOString();
  const row = await env.DB.prepare('INSERT INTO contributors (name, role, created_at) VALUES (?, ?, ?) ON CONFLICT (name) DO NOTHING RETURNING id')
    .bind(name, role, now).first<{ id: number }>();
  if (!row) throw new HttpError(409, 'A contributor with this name already exists');
  const token = await issueToken(env, row.id, now);
  return json({ ok: true, id: row.id, name, role, token }, 201);
}

async function contributorById(env: Env, raw: string) {
  const row = await env.DB.prepare('SELECT id, revoked_at FROM contributors WHERE id = ?').bind(Number(raw)).first<{ id: number; revoked_at: string | null }>();
  if (!row) throw new HttpError(404, 'Unknown contributor');
  return row;
}

/** A new token for a contributor; their previous token stops working. */
export async function rotateToken(env: Env, rawId: string): Promise<Response> {
  const c = await contributorById(env, rawId);
  if (c.revoked_at) throw new HttpError(409, 'Contributor is revoked');
  const token = await issueToken(env, c.id, new Date().toISOString());
  return json({ ok: true, id: c.id, token });
}

export async function revokeContributor(env: Env, rawId: string, caller: Caller): Promise<Response> {
  const c = await contributorById(env, rawId);
  if (c.id === caller.id) throw new HttpError(400, 'You cannot revoke yourself');
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE contributors SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?').bind(now, c.id),
    env.DB.prepare('UPDATE tokens SET revoked_at = ? WHERE contributor = ? AND revoked_at IS NULL').bind(now, c.id),
  ]);
  return json({ ok: true });
}

interface Change {
  seq: number;
  tbl: string;
  key: string;
  field: string;
  old: Value;
  new: Value;
  import: number | null;
}

/**
 * Reverts one change (`{ seq }`) or everything a contributor sent (`{ contributor, since? }`), newest first.
 * A field is only put back if nobody changed it since; a creation is undone by deleting the row.
 */
export async function undo(env: Env, body: any, caller: Caller): Promise<Response> {
  let changes: Change[];
  if (Number.isSafeInteger(body?.seq)) {
    changes = (await env.DB.prepare('SELECT * FROM changes WHERE seq = ?').bind(body.seq).all<Change>()).results;
    if (!changes.length) throw new HttpError(404, 'Unknown change');
  } else if (Number.isSafeInteger(body?.contributor)) {
    const since = Number.isSafeInteger(body.since) ? body.since : 0;
    changes = (await env.DB.prepare('SELECT * FROM changes WHERE contributor = ? AND seq > ? ORDER BY seq DESC')
      .bind(body.contributor, since).all<Change>()).results;
  } else {
    throw new HttpError(400, 'Give seq, or contributor (and optionally since)');
  }

  const rows = new Map<string, { tbl: string; key: Value[]; state: Record<string, Value> | null; set: Record<string, Value> }>();
  for (const c of changes) {
    const id = `${c.tbl}|${c.key}`;
    if (!rows.has(id)) rows.set(id, { tbl: c.tbl, key: JSON.parse(c.key), state: null, set: {} });
  }
  const list = [...rows.values()];
  if (list.length) {
    const res = await env.DB.batch(list.map((r) => {
      const t = TABLES[r.tbl];
      return env.DB.prepare(`SELECT * FROM "${r.tbl}" WHERE ${t.key.map((k) => `"${k}" = ?`).join(' AND ')}`).bind(...r.key);
    }));
    list.forEach((r, n) => (r.state = (res[n].results[0] as Record<string, Value>) ?? null));
  }

  // A row created by these changes is deleted rather than reverted field by field.
  const created = new Set(changes.filter((c) => c.field === '*').map((c) => `${c.tbl}|${c.key}`));
  const skipped: { seq: number; reason: string }[] = [];
  for (const c of changes) {
    const id = `${c.tbl}|${c.key}`;
    const r = rows.get(id)!;
    if (!r.state) {
      skipped.push({ seq: c.seq, reason: 'row not found' });
      continue;
    }
    if (created.has(id)) {
      if (r.state.deleted !== 1) r.state.deleted = r.set.deleted = 1;
      continue;
    }
    if (r.state[c.field] !== c.new) {
      skipped.push({ seq: c.seq, reason: 'changed since' });
      continue;
    }
    if (c.old === null && TABLES[c.tbl].fields[c.field]?.required) {
      skipped.push({ seq: c.seq, reason: 'required field' });
      continue;
    }
    r.state[c.field] = r.set[c.field] = c.old;
  }

  const ops: Op[] = list.filter((r) => Object.keys(r.set).length).map((r) => {
    const t = TABLES[r.tbl];
    const set: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r.set)) {
      const f = t.fields[k];
      set[k] = (k === 'deleted' || f?.type === 'bool') && v !== null ? v === 1 : v;
    }
    return { table: r.tbl, key: Object.fromEntries(t.key.map((k, n) => [k, r.key[n]])), set };
  });
  if (!ops.length) return json({ ok: true, reverted: 0, skipped });
  if (ops.length > MAX_OPS) throw new HttpError(400, `More than ${MAX_OPS} rows to revert; undo in smaller ranges with since`);
  // Undoing a correction lets the field follow the imports again; undoing an import is a person's decision.
  const undone = new Map<string, boolean>();
  for (const c of changes) undone.set(`${c.tbl}|${c.key}|${c.field === '*' ? 'deleted' : c.field}`, c.import === 1);
  const result = await applyOps(env, caller, 'admin', ops, {
    bypassOwnership: true, importOf: (tbl, key, field) => undone.get(`${tbl}|${key}|${field}`) === false,
  });
  return json({ ...result, reverted: ops.length, skipped });
}
