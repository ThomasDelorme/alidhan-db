import { HttpError } from './http';

export interface Env {
  DB: D1Database;
  WRITES?: RateLimit;
  IMAGES?: R2Bucket;
  IMAGE_QUOTA_MB?: string;
}

export type Role = 'contributor' | 'admin';
export interface Caller {
  id: number;
  name: string;
  role: Role;
}

export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return 'adb_' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function authenticate(req: Request, env: Env, need: Role = 'contributor'): Promise<Caller> {
  const m = /^Bearer (adb_[A-Za-z0-9_-]{43})$/.exec(req.headers.get('authorization') ?? '');
  if (!m) throw new HttpError(401, 'Missing or malformed token');
  const caller = await env.DB.prepare(
    `SELECT c.id, c.name, c.role FROM tokens t JOIN contributors c ON c.id = t.contributor
     WHERE t.hash = ? AND t.revoked_at IS NULL AND c.revoked_at IS NULL`,
  ).bind(await hashToken(m[1])).first<Caller>();
  if (!caller) throw new HttpError(401, 'Invalid token');
  if (need === 'admin' && caller.role !== 'admin') throw new HttpError(403, 'Admins only');
  return caller;
}

export async function rateLimit(env: Env, caller: Caller): Promise<void> {
  if (!env.WRITES) return;
  const { success } = await env.WRITES.limit({ key: String(caller.id) });
  if (!success) throw new HttpError(429, 'Too many writes, slow down');
}
