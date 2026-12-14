export class HttpError extends Error {
  constructor(public status: number, message: string, public detail?: Record<string, unknown>) {
    super(message);
  }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '86400',
};

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', ...CORS, ...headers },
  });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return json({ ok: false, error: e.message, ...e.detail }, e.status);
  console.error(e);
  return json({ ok: false, error: 'Internal error' }, 500);
}

export const MAX_BODY = 1_000_000;

export async function readJson(req: Request): Promise<any> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw new HttpError(413, 'Body too large');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'Body too large');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Body is not valid JSON');
  }
}
