// Copies of the game's images, kept in R2: the game serves them only to its own page.
import { HttpError, json } from './http';
import type { Env } from './auth';

const GAME = 'https://data.alidhan-renaissance.fr/img/';
const PATH = /^(?:[\w-]+\/)*[\w.-]+\.(?:png|jpe?g|webp|gif)$/i;
const MAX_BYTES = 5_000_000;
export const MAX_COPIES = 25;
const MB = 1_000_000;

const valid = (p: unknown): p is string => typeof p === 'string' && p.length <= 300 && PATH.test(p) && !p.includes('..');
const quota = (env: Env) => (Number(env.IMAGE_QUOTA_MB) || 1000) * MB;

export async function serveImage(env: Env, path: string, req: Request, ctx?: ExecutionContext): Promise<Response> {
  if (!env.IMAGES || !valid(path)) return new Response('Not found', { status: 404 });
  // The edge cache spares R2 reads (free up to 10 million a month).
  const cache = (globalThis as any).caches?.default as Cache | undefined;
  const hit = await cache?.match(req);
  if (hit) return hit;
  const obj = await env.IMAGES.get(path);
  if (!obj) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  const res = new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
      etag: obj.httpEtag,
    },
  });
  if (cache && ctx && req.method === 'GET') ctx.waitUntil(cache.put(req, res.clone()));
  return res;
}

/** Every key in the bucket, and the bytes they take. */
async function usage(bucket: R2Bucket) {
  const keys = new Set<string>();
  let bytes = 0;
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ cursor, limit: 1000 });
    for (const o of page.objects) {
      keys.add(o.key);
      bytes += o.size;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return { keys, bytes };
}

/** Copies the given paths that are not in R2 yet, as the game page would fetch them, and never past the quota. */
export async function copyImages(env: Env, body: any): Promise<Response> {
  if (!env.IMAGES) throw new HttpError(503, 'Image storage is not set up');
  const paths = body?.paths;
  if (!Array.isArray(paths) || !paths.length || paths.length > MAX_COPIES || !paths.every(valid)) {
    throw new HttpError(400, `paths: 1 to ${MAX_COPIES} image paths like monsters/ent.png`);
  }
  return json({ ok: true, ...(await copyPaths(env, env.IMAGES, paths)) });
}

const IMAGE_FIELDS = ['image', 'map_icon', 'portrait'];
/** The image paths a batch of write ops sets. */
export const imagePathsOf = (ops: unknown): string[] =>
  Array.isArray(ops) ? ops.flatMap((op) => IMAGE_FIELDS.map((f) => op?.set?.[f])).filter(valid) : [];

/** Copies the paths a write names that R2 lacks, without delaying its answer. */
export async function copyNew(env: Env, paths: string[]): Promise<void> {
  const bucket = env.IMAGES;
  if (!bucket) return;
  const todo: string[] = [];
  for (const p of new Set(paths)) if (!(await bucket.head(p))) todo.push(p);
  for (let i = 0; i < todo.length; i += MAX_COPIES) await copyPaths(env, bucket, todo.slice(i, i + MAX_COPIES));
}

async function copyPaths(env: Env, bucket: R2Bucket, paths: string[]) {
  const { keys, bytes } = await usage(bucket);
  let used = bytes;
  const limit = quota(env);
  const out = { copied: [] as string[], present: [] as string[], failed: [] as { path: string; error: string }[] };
  const todo = [...new Set<string>(paths)].filter((p) => (keys.has(p) ? !out.present.push(p) : true));
  // Fetched together, stored one by one so the quota check sees each write.
  const fetched = await Promise.all(todo.map(async (path) => {
    try {
      const res = await fetch(GAME + path, { headers: { referer: 'https://alidhan-renaissance.fr/' } });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok) throw new Error(`game answered ${res.status}`);
      if (!type.startsWith('image/')) throw new Error(`not an image (${type})`);
      const data = await res.arrayBuffer();
      if (data.byteLength > MAX_BYTES) throw new Error(`larger than ${MAX_BYTES / MB} MB`);
      return { path, type, data };
    } catch (e) {
      out.failed.push({ path, error: String((e as Error).message ?? e) });
      return null;
    }
  }));
  for (const f of fetched) {
    if (!f) continue;
    if (used + f.data.byteLength > limit) {
      out.failed.push({ path: f.path, error: `quota of ${limit / MB} MB reached` });
      continue;
    }
    await bucket.put(f.path, f.data, { httpMetadata: { contentType: f.type } });
    used += f.data.byteLength;
    out.copied.push(f.path);
  }
  return { ...out, used_bytes: used, quota_bytes: limit };
}

/** Stores one image sent as the raw body, as read from a player's browser by the image extension. Keeps an existing copy. */
export async function putImage(env: Env, path: string, req: Request): Promise<Response> {
  const bucket = env.IMAGES;
  if (!bucket) throw new HttpError(503, 'Image storage is not set up');
  if (!valid(path)) throw new HttpError(400, 'Not an image path like monsters/ent.png');
  const type = (req.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!/^image\/(png|jpeg|webp|gif)$/.test(type)) throw new HttpError(415, 'content-type must be an image type');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) throw new HttpError(413, `larger than ${MAX_BYTES / MB} MB`);
  const data = await req.arrayBuffer();
  if (!data.byteLength || data.byteLength > MAX_BYTES) throw new HttpError(413, `empty or larger than ${MAX_BYTES / MB} MB`);
  if (await bucket.head(path)) return json({ ok: true, present: true });
  const { bytes } = await usage(bucket);
  if (bytes + data.byteLength > quota(env)) throw new HttpError(507, `quota of ${quota(env) / MB} MB reached`);
  await bucket.put(path, data, { httpMetadata: { contentType: type } });
  return json({ ok: true, stored: true, used_bytes: bytes + data.byteLength });
}

/** Which of the given paths are already copied, and how much of the quota is used. */
export async function imageStatus(env: Env, body: any): Promise<Response> {
  if (!env.IMAGES) return json({ ok: true, enabled: false, present: [] });
  const paths: string[] = Array.isArray(body?.paths) ? body.paths.filter(valid).slice(0, 5000) : [];
  const { keys, bytes } = await usage(env.IMAGES);
  return json({ ok: true, enabled: true, present: paths.filter((p) => keys.has(p)), used_bytes: bytes, objects: keys.size, quota_bytes: quota(env) });
}
