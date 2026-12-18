import { describe } from './schema';
import { HttpError, errorResponse, json, preflight, readJson } from './http';
import { authenticate, rateLimit, type Env } from './auth';
import { applyOps } from './write';
import { contributors, dump, history, sync, table } from './read';
import { createContributor, listContributors, revokeContributor, rotateToken, undo } from './admin';
import { moveRows } from './move';
import { dialogIds } from './dialog';
import { copyImages, copyNew, imagePathsOf, imageStatus, putImage, serveImage } from './images';

async function route(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  const m = req.method;
  if (m === 'OPTIONS') return preflight();

  if ((m === 'GET' || m === 'HEAD') && path.startsWith('/img/')) return serveImage(env, decodeURIComponent(path.slice(5)), req, ctx);
  if (m === 'GET') {
    if (path === '/v1/health') return json({ ok: true });
    if (path === '/v1/schema') return json(describe(), 200, { 'cache-control': 'public, max-age=300' });
    if (path === '/v1/sync') return sync(env, url);
    if (path === '/v1/dump') return dump(env, req);
    const t = /^\/v1\/tables\/([a-z_]+)$/.exec(path);
    if (t) return table(env, url, t[1]);
    if (path === '/v1/history') {
      await authenticate(req, env);
      return history(env, url);
    }
    if (path === '/v1/me') return json(await authenticate(req, env));
    if (path === '/v1/contributors') {
      await authenticate(req, env);
      return contributors(env);
    }
    if (path === '/v1/admin/contributors') {
      await authenticate(req, env, 'admin');
      return listContributors(env);
    }
  }

  if (m === 'POST') {
    if (path === '/v1/dialog-ids') return dialogIds(req);
    if (path === '/v1/changes') {
      const caller = await authenticate(req, env);
      await rateLimit(env, caller);
      const body = await readJson(req);
      const source = body?.source ?? (caller.role === 'admin' ? 'admin' : undefined);
      if (typeof source !== 'string') throw new HttpError(400, '`source` is required: the tool sending the changes');
      if (body?.import !== undefined && typeof body.import !== 'boolean') throw new HttpError(400, '`import` must be true or false');
      const res = await applyOps(env, caller, source, body?.ops, { import: body?.import === true });
      const images = imagePathsOf(body.ops);
      if (images.length) ctx?.waitUntil(copyNew(env, images).catch((e) => console.error('image copy:', e)));
      return json(res);
    }
    const caller = await authenticate(req, env, 'admin');
    if (path === '/v1/admin/contributors') return createContributor(env, await readJson(req));
    if (path === '/v1/admin/undo') return undo(env, await readJson(req), caller);
    if (path === '/v1/admin/move') return moveRows(env, caller, await readJson(req));
    if (path === '/v1/admin/images/copy') return copyImages(env, await readJson(req));
    if (path === '/v1/admin/images/status') return imageStatus(env, await readJson(req));
    const c = /^\/v1\/admin\/contributors\/(\d+)\/(token|revoke)$/.exec(path);
    if (c) return c[2] === 'token' ? rotateToken(env, c[1]) : revokeContributor(env, c[1], caller);
  }

  if (m === 'PUT' && path.startsWith('/v1/admin/images/')) {
    await authenticate(req, env, 'admin');
    return putImage(env, decodeURIComponent(path.slice('/v1/admin/images/'.length)), req);
  }

  throw new HttpError(404, 'Not found');
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await route(req, env, ctx);
    } catch (e) {
      return errorResponse(e);
    }
  },
} satisfies ExportedHandler<Env>;
