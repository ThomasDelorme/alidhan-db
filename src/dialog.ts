import { HttpError, json } from './http';

/** What a dialogue says, as stored: no tags, entities decoded, one line per paragraph. */
export const plainText = (html: string) => html.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;/g, "'")
  .split('\n').map((l) => l.replace(/[ \t\r]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

/** A dialogue's id: its words with numbers as `#` and spaces collapsed, SHA-256, 12 hex digits (docs/data-model.md). */
export async function dialogId(text: string): Promise<string> {
  const words = plainText(text).replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(words));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
}

export const MAX_DIALOG_IDS = 1000;

/** `POST /v1/dialog-ids` `{ texts }` → `{ ids }`, in the same order. */
export async function dialogIds(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { texts?: unknown } | null;
  const texts = body?.texts;
  if (!Array.isArray(texts) || texts.length > MAX_DIALOG_IDS || !texts.every((t) => typeof t === 'string' && plainText(t))) {
    throw new HttpError(400, `\`texts\`: up to ${MAX_DIALOG_IDS} non-empty strings`);
  }
  return json({ ids: await Promise.all(texts.map(dialogId)) });
}
