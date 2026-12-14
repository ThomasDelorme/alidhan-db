import { env } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { hashToken, newToken } from '../src/auth';
import { TABLES } from '../src/schema';

export const BASE = 'https://db.test';

export async function call(method: string, path: string, opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await (exports as any).default.fetch(new Request(BASE + path, {
    method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  }));
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

let n = 0;
/** An admin inserted straight into the database, as scripts/create-admin.ts does in production. */
export async function admin(): Promise<string> {
  const token = newToken();
  const now = new Date().toISOString();
  const name = `admin${++n}`;
  const { meta } = await env.DB.prepare("INSERT INTO contributors (name, role, created_at) VALUES (?, 'admin', ?)").bind(name, now).run();
  await env.DB.prepare('INSERT INTO tokens (hash, contributor, created_at) VALUES (?, ?, ?)')
    .bind(await hashToken(token), meta.last_row_id, now).run();
  return token;
}

export async function contributor(adminToken: string, name = `c${++n}`): Promise<{ id: number; token: string }> {
  const r = await call('POST', '/v1/admin/contributors', { token: adminToken, body: { name } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return r.body;
}

export const write = (token: string, ops: unknown[], source = 'alidhan-tools') =>
  call('POST', '/v1/changes', { token, body: { source, ops } });

/** Back to the migrated state: storage is shared by the tests of a file. */
export async function reset() {
  await env.DB.batch([
    ...Object.keys(TABLES).map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE created_by IS NOT NULL OR seq > (SELECT max(seq) FROM changes WHERE contributor IS NULL)`)),
    env.DB.prepare('DELETE FROM changes WHERE contributor IS NOT NULL'),
  ]);
  // Contributors stay: new ids for each test keep the per-contributor rate limit apart.
}
