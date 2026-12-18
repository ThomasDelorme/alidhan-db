// Sends what the alidhan-tools sync server records to the shared database. When its records change, a copy of its
// base goes through the encyclopedia export (build.mjs), the extract and the import, the same steps as by hand;
// then the images the database names are copied from the game.
import { DatabaseSync, backup } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const SOURCE = '/sync-data/alidhan.db';
const SCRIPT = '/tools/alidhan-recorder.user.js';
const WORK = '/tmp/work';
const EVERY = Number(process.env.EVERY_MIN || 10) * 60_000;
const log = (...a) => console.log(new Date().toISOString(), ...a);
const node = (...args) => execFileSync('node', args, { stdio: ['ignore', 'pipe', 'inherit'], env: process.env, maxBuffer: 64 << 20 }).toString();

// Images the database names but has no copy of: the Worker fetches them from the game. It copies a new path as
// soon as a write names it; this catches the rest. A path the game refuses is tried again a day later.
const IMAGE_FIELDS = ['image', 'map_icon', 'portrait'];
const PATH = /^(?:[\w-]+\/)*[\w.-]+\.(?:png|jpe?g|webp|gif)$/i;
const refused = new Map();
const api = async (method, path, body) => {
  const r = await fetch(process.env.DB_URL + path, {
    method, headers: { authorization: `Bearer ${process.env.DB_TOKEN}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
// Only when the database changed since the last look: an unchanged dump answers 304 without reading the tables.
let seen = null;
async function copyImages() {
  const r = await fetch(`${process.env.DB_URL}/v1/dump`, { headers: seen ? { 'if-none-match': seen } : {} });
  if (r.status === 304) return;
  if (!r.ok) throw new Error(`/v1/dump: ${r.status}`);
  const { tables } = await r.json();
  const paths = new Set();
  for (const rows of Object.values(tables)) for (const r of rows) for (const f of IMAGE_FIELDS) if (typeof r[f] === 'string' && r[f].length <= 300 && PATH.test(r[f])) paths.add(r[f]);
  const { present } = await api('POST', '/v1/admin/images/status', { paths: [...paths] });
  const have = new Set(present);
  const todo = [...paths].filter((p) => !have.has(p) && !(Date.now() - (refused.get(p) ?? 0) < 86_400_000));
  let copied = 0;
  for (let i = 0; i < todo.length; i += 25) {
    const res = await api('POST', '/v1/admin/images/copy', { paths: todo.slice(i, i + 25) });
    copied += res.copied.length;
    for (const f of res.failed) refused.set(f.path, Date.now());
  }
  if (todo.length) log(`images: ${copied} copied, ${todo.length - copied} refused by the game`);
  seen = r.headers.get('etag');
}

let sent = null;
async function tick() {
  const src = new DatabaseSync(SOURCE, { readOnly: true });
  let seq, at;
  try {
    ({ seq, at } = src.prepare('SELECT max(seq) AS seq, max(updated_at) AS at FROM records').get());
    if (seq === sent) return;
    fs.rmSync(WORK, { recursive: true, force: true });
    fs.mkdirSync(WORK);
    await backup(src, `${WORK}/alidhan.db`);
  } finally {
    src.close();
  }
  node('/app/build.mjs', WORK, SCRIPT, `${WORK}/data.json`);
  node('/app/scripts/extract-alidhan-tools.ts', `${WORK}/alidhan.db`, `${WORK}/extras.json`);
  // The newest record's arrival: what the export shows was seen by then.
  const out = node('/app/scripts/import-alidhan-tools.ts', `${WORK}/data.json`, `${WORK}/extras.json`, `--seen-at=${new Date(at).toISOString()}`);
  log(`records up to ${seq}:`, out.split('\n').filter((l) => /rows to write|changes, seq|Refused/.test(l)).join(' | '));
  sent = seq;
}

for (;;) {
  try {
    await tick();
    await copyImages();
  } catch (e) {
    log('failed, retried next time:', e.message);
  }
  await new Promise((ok) => setTimeout(ok, EVERY));
}
