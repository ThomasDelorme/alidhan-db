import { TABLES } from './schema';
import { HttpError, json } from './http';
import type { Env } from './auth';

const NAMES = Object.keys(TABLES);
const intParam = (url: URL, name: string, def: number, max: number) => {
  const raw = url.searchParams.get(name);
  if (raw === null) return def;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0) throw new HttpError(400, `${name} must be a non-negative integer`);
  return Math.min(n, max);
};

/** Every row changed after `since`, deleted ones included, in seq order across tables. */
export async function sync(env: Env, url: URL): Promise<Response> {
  const since = intParam(url, 'since', 0, Number.MAX_SAFE_INTEGER);
  const limit = intParam(url, 'limit', 1000, 5000) || 1;
  const res = await env.DB.batch(NAMES.map((t) => env.DB.prepare(`SELECT * FROM "${t}" WHERE seq > ? ORDER BY seq LIMIT ?`).bind(since, limit + 1)));
  const all = res.flatMap((r, n) => (r.results as Record<string, unknown>[]).map((row) => ({ table: NAMES[n], row })));
  all.sort((a, b) => (a.row.seq as number) - (b.row.seq as number));
  const page = all.slice(0, limit);
  const tables: Record<string, unknown[]> = {};
  for (const { table, row } of page) (tables[table] ??= []).push(row);
  return json({ since, next: page.length ? page[page.length - 1].row.seq : since, more: all.length > limit, tables });
}

/** The whole live database. Cached by its last change number. */
export async function dump(env: Env, req: Request): Promise<Response> {
  const head = await env.DB.prepare('SELECT COALESCE(max(seq), 0) AS seq FROM changes').first<{ seq: number }>();
  const etag = `"${head!.seq}"`;
  const headers = { etag, 'cache-control': 'public, max-age=60' };
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const res = await env.DB.batch(NAMES.map((t) => env.DB.prepare(`SELECT * FROM "${t}" WHERE deleted = 0 ORDER BY seq`)));
  const tables = Object.fromEntries(NAMES.map((t, n) => [t, res[n].results]));
  return json({ seq: head!.seq, tables }, 200, headers);
}

/** One table, paged by seq. `?deleted=1` includes deleted rows. */
export async function table(env: Env, url: URL, name: string): Promise<Response> {
  if (!TABLES[name]) throw new HttpError(404, `Unknown table: ${name}`);
  const after = intParam(url, 'after', 0, Number.MAX_SAFE_INTEGER);
  const limit = intParam(url, 'limit', 500, 5000) || 1;
  const withDeleted = url.searchParams.get('deleted') === '1';
  const { results } = await env.DB.prepare(
    `SELECT * FROM "${name}" WHERE seq > ? ${withDeleted ? '' : 'AND deleted = 0'} ORDER BY seq LIMIT ?`,
  ).bind(after, limit + 1).all<Record<string, unknown>>();
  const rows = results.slice(0, limit);
  return json({ rows, next: rows.length ? rows[rows.length - 1].seq : after, more: results.length > limit });
}

/** Change history of one row (`?table=&key=` with key as a JSON array) or of one contributor. */
export async function history(env: Env, url: URL): Promise<Response> {
  const tbl = url.searchParams.get('table');
  const key = url.searchParams.get('key');
  const contributor = url.searchParams.get('contributor');
  const limit = intParam(url, 'limit', 200, 1000) || 1;
  const before = intParam(url, 'before', Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  let stmt: D1PreparedStatement;
  // `not_source` (repeatable) leaves out what those tools sent: what people and partners changed.
  const notSources = url.searchParams.getAll('not_source');
  if (url.searchParams.get('recent') === '1' && url.searchParams.has('after')) {
    // Oldest first, reading only rows past `after` through the primary key. `next` is the head at read time:
    // pass it as `after` next time, even when no change came back.
    const after = intParam(url, 'after', 0, Number.MAX_SAFE_INTEGER);
    const ex = [...new Set(notSources)];
    const [head, page] = await env.DB.batch([
      env.DB.prepare('SELECT max(seq) AS seq FROM changes'),
      env.DB.prepare(`SELECT * FROM changes NOT INDEXED WHERE seq > ? AND seq <= (SELECT max(seq) FROM changes)
        ${ex.length ? `AND source NOT IN (${ex.map(() => '?').join(', ')})` : ''} ORDER BY seq LIMIT ?`).bind(after, ...ex, limit + 1),
    ]);
    const changes = (page.results as { seq: number }[]).slice(0, limit);
    const more = page.results.length > limit;
    const next = more ? changes[changes.length - 1].seq : Math.max(after, (head.results[0] as { seq: number | null }).seq ?? 0);
    return json({ changes, next, more });
  }
  if (url.searchParams.get('recent') === '1') {
    // Every source but those, as ranges between them: read through changes_source_seq, not by scanning the table.
    const ex = [...new Set(notSources)].sort();
    const ranges = ex.length
      ? ['source < ?', ...ex.slice(1).map(() => '(source > ? AND source < ?)'), 'source > ?'].join(' OR ') : '';
    const bounds = ex.length ? [ex[0], ...ex.slice(1).flatMap((e, i) => [ex[i], e]), ex[ex.length - 1]] : [];
    stmt = ex.length
      ? env.DB.prepare(`SELECT * FROM changes INDEXED BY changes_source_seq WHERE seq < ? AND (${ranges}) ORDER BY seq DESC LIMIT ?`)
        .bind(before, ...bounds, limit)
      : env.DB.prepare('SELECT * FROM changes WHERE seq < ? ORDER BY seq DESC LIMIT ?').bind(before, limit);
  } else if (tbl && key) {
    if (!TABLES[tbl]) throw new HttpError(404, `Unknown table: ${tbl}`);
    stmt = env.DB.prepare('SELECT * FROM changes WHERE tbl = ? AND key = ? ORDER BY seq DESC LIMIT ?').bind(tbl, key, limit);
  } else if (contributor) {
    stmt = env.DB.prepare('SELECT * FROM changes WHERE contributor = ? AND seq < ? ORDER BY seq DESC LIMIT ?')
      .bind(Number(contributor), before, limit);
  } else {
    throw new HttpError(400, 'Give table and key, contributor, or recent=1');
  }
  return json({ changes: (await stmt.all()).results });
}

/** Names of contributors, to show who changed what. */
export async function contributors(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT id, name, role FROM contributors ORDER BY id').all();
  return json({ contributors: results });
}
