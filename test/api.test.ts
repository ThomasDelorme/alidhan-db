import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { admin, call, contributor, reset, write } from './helpers';

let root: string;
let alice: { id: number; token: string };
let bob: { id: number; token: string };

beforeEach(async () => {
  await reset();
  root = await admin();
  alice = await contributor(root);
  bob = await contributor(root);
});

const mob = (id: string, set: Record<string, unknown> = {}) => ({ table: 'mobs', key: { id }, set: { name: 'Ent', ...set } });
const map = (id: string) => ({ table: 'maps', key: { id }, set: { name: `Carte ${id}`, width: 25, height: 16 } });
const row = (table: string, where: string, ...args: unknown[]) =>
  env.DB.prepare(`SELECT * FROM ${table} WHERE ${where}`).bind(...args).first<Record<string, any>>();

describe('reading', () => {
  it('serves health and schema without a token', async () => {
    expect((await call('GET', '/v1/health')).body).toEqual({ ok: true });
    const schema = (await call('GET', '/v1/schema')).body;
    expect(schema.tables.mobs.key).toEqual(['id']);
    expect(schema.tables.spawns.fields.variant.type).toBe('text');
  });

  it('pages sync across tables in seq order, deleted rows included', async () => {
    await write(alice.token, [map('43'), mob('ent'), mob('loup', { name: 'Loup' })]);
    await write(alice.token, [{ table: 'mobs', key: { id: 'loup' }, delete: true }]);
    const start = (await env.DB.prepare('SELECT max(seq) AS s FROM changes WHERE contributor IS NULL').first<{ s: number }>())!.s;
    const p1 = (await call('GET', `/v1/sync?since=${start}&limit=2`)).body;
    expect(p1.more).toBe(true);
    const p2 = (await call('GET', `/v1/sync?since=${p1.next}&limit=2`)).body;
    expect(p2.more).toBe(false);
    const seen = [...Object.values(p1.tables), ...Object.values(p2.tables)].flat() as any[];
    expect(seen.map((r) => r.id).sort()).toEqual(['43', 'ent', 'loup']);
    expect(seen.find((r) => r.id === 'loup').deleted).toBe(1);
  });

  it('dump leaves out deleted rows and answers 304 when nothing changed', async () => {
    await write(alice.token, [mob('ent'), mob('loup', { name: 'Loup' })]);
    await write(alice.token, [{ table: 'mobs', key: { id: 'loup' }, delete: true }]);
    const first = await call('GET', '/v1/dump');
    expect(first.body.tables.mobs.map((m: any) => m.id)).toEqual(['ent']);
    const again = await call('GET', '/v1/dump', { headers: { 'if-none-match': first.headers.get('etag')! } });
    expect(again.status).toBe(304);
  });

  it('tells a contributor who they are, and lists contributors and recent changes', async () => {
    expect((await call('GET', '/v1/me', { token: alice.token })).body).toMatchObject({ id: alice.id, role: 'contributor' });
    const names = (await call('GET', '/v1/contributors', { token: alice.token })).body.contributors;
    expect(names.map((c: any) => c.id)).toContain(bob.id);
    await write(alice.token, [mob('ent'), mob('loup', { name: 'Loup' })]);
    const recent = (await call('GET', '/v1/history?recent=1&limit=2', { token: bob.token })).body.changes;
    expect(recent).toHaveLength(2);
    expect(recent[0].seq).toBeGreaterThan(recent[1].seq);
    const older = (await call('GET', `/v1/history?recent=1&limit=1&before=${recent[1].seq}`, { token: bob.token })).body.changes;
    expect(older[0].seq).toBeLessThan(recent[1].seq);
    await write(bob.token, [mob('loup', { name: 'Loup gris' })], 'ali-wiki');
    const others = (await call('GET', '/v1/history?recent=1&not_source=alidhan-tools', { token: bob.token })).body.changes;
    expect(others.some((c: any) => c.source === 'ali-wiki')).toBe(true);
    expect(others.some((c: any) => c.source === 'alidhan-tools')).toBe(false);
    await write(bob.token, [mob('loup', { name: 'Loup noir' })], 'aika');
    const people = (await call('GET', '/v1/history?recent=1&not_source=alidhan-tools&not_source=ali-wiki', { token: bob.token })).body.changes;
    const sources = new Set(people.map((c: any) => c.source));
    expect(sources.has('aika') && !sources.has('alidhan-tools') && !sources.has('ali-wiki')).toBe(true);
    expect(people[0].seq).toBeGreaterThan(people[people.length - 1].seq);
  });

  it('gives the changes after a seq, oldest first, with where to go on', async () => {
    await write(alice.token, [mob('ent')]);
    const tools = '&not_source=alidhan-tools';
    const all = (await call('GET', `/v1/history?recent=1&after=0&limit=1000${tools}`, { token: bob.token })).body;
    expect(all.more).toBe(false);
    expect(all.changes.some((c: any) => c.source === 'alidhan-tools')).toBe(false);
    const start = (await call('GET', `/v1/history?recent=1&after=${all.next}${tools}`, { token: bob.token })).body;
    expect(start).toEqual({ changes: [], next: all.next, more: false });
    await write(bob.token, [mob('ent', { name: 'Ent' })], 'aika');
    await write(bob.token, [mob('loup', { name: 'Loup' })], 'aika');
    await write(alice.token, [mob('ours')]);
    const first = (await call('GET', `/v1/history?recent=1&limit=1&after=${start.next}${tools}`, { token: bob.token })).body;
    expect(first.more).toBe(true);
    expect(first.changes[0].source).toBe('aika');
    const rest = (await call('GET', `/v1/history?recent=1&limit=100&after=${first.next}${tools}`, { token: bob.token })).body;
    expect(rest.more).toBe(false);
    expect(rest.changes.every((c: any) => c.source === 'aika' && c.seq > first.next)).toBe(true);
    expect(rest.changes.length).toBeGreaterThan(0);
    const none = (await call('GET', `/v1/history?recent=1&after=${rest.next}${tools}`, { token: bob.token })).body;
    expect(none).toEqual({ changes: [], next: rest.next, more: false });
  });

  it('history needs a token', async () => {
    expect((await call('GET', '/v1/history?table=mobs&key=["ent"]')).status).toBe(401);
  });
});

describe('writing', () => {
  it('needs a valid token and a known source', async () => {
    expect((await call('POST', '/v1/changes', { body: { source: 'ali-wiki', ops: [mob('ent')] } })).status).toBe(401);
    expect((await write('adb_' + 'x'.repeat(43), [mob('ent')])).status).toBe(401);
    const r = await write(alice.token, [mob('ent')], 'unknown-tool');
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Unknown source/);
  });

  it('creates a row and logs the creation and each field', async () => {
    const r = await write(alice.token, [mob('ent', { level: 12, seen_at: '2026-12-10T10:00:00Z' })]);
    expect(r.status).toBe(200);
    expect(r.body.changes).toBe(3);
    const m = await row('mobs', 'id = ?', 'ent');
    expect(m).toMatchObject({ name: 'Ent', level: 12, created_by: alice.id, source: 'alidhan-tools', seen_at: '2026-12-10T10:00:00.000Z' });
    const h = (await call('GET', '/v1/history?table=mobs&key=["ent"]', { token: bob.token })).body.changes;
    expect(h.map((c: any) => c.field).sort()).toEqual(['*', 'level', 'name']);
  });

  it('keeps both edits when two people change different fields, and the latest on the same field', async () => {
    await write(alice.token, [mob('ent', { level: 1 })]);
    await write(alice.token, [{ table: 'mobs', key: { id: 'ent' }, set: { level: 5 } }]);
    await write(bob.token, [{ table: 'mobs', key: { id: 'ent' }, set: { hp: 300 } }], 'ali-wiki');
    await write(bob.token, [{ table: 'mobs', key: { id: 'ent' }, set: { level: 6 } }], 'ali-wiki');
    expect(await row('mobs', 'id = ?', 'ent')).toMatchObject({ level: 6, hp: 300, contributor: bob.id, source: 'ali-wiki' });
    const levels = await env.DB.prepare("SELECT old, new FROM changes WHERE tbl = 'mobs' AND field = 'level' ORDER BY seq").all();
    expect(levels.results).toEqual([{ old: null, new: 1 }, { old: 1, new: 5 }, { old: 5, new: 6 }]);
  });

  it('logs nothing and keeps seq when a write changes nothing', async () => {
    await write(alice.token, [mob('ent', { level: 1 })]);
    const before = await row('mobs', 'id = ?', 'ent');
    const r = await write(bob.token, [{ table: 'mobs', key: { id: 'ent' }, set: { level: 1, name: 'Ent' } }]);
    expect(r.body.changes).toBe(0);
    expect((await row('mobs', 'id = ?', 'ent'))!.seq).toBe(before!.seq);
  });

  it('applies nothing when one op of the request is invalid', async () => {
    const r = await write(alice.token, [mob('ent'), mob('loup', { level: -1 })]);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ op: 1, field: 'level' });
    expect(await row('mobs', 'id = ?', 'ent')).toBeNull();
  });

  it.each([
    [mob('Ent'), 'id'],
    [mob('ent', { colour: 'red' }), 'colour'],
    [mob('ent', { level: '12' }), 'level'],
    [mob('ent', { name: 'a\nb' }), 'name'],
    [mob('ent', { danger: 'APOCALYPTIC' }), 'danger'],
    [mob('ent', { seen_at: 'yesterday' }), 'seen_at'],
    [{ table: 'mobs', key: { id: 'ent' }, set: { level: 3 } }, 'name'],
    [{ table: 'npcs', key: { id: '53' }, set: { name: 'Frère Thénos' } }, 'id'],
  ])('rejects invalid values (%#)', async (op, field) => {
    const r = await write(alice.token, [op]);
    expect(r.status).toBe(400);
    expect(r.body.field).toBe(field);
  });

  it('checks references, accepting rows created earlier in the same request', async () => {
    const missing = await write(alice.token, [{ table: 'spawns', key: { mob: 'ent', map: '43', x: 1, y: 2, variant: '' } }]);
    expect(missing.status).toBe(400);
    expect(missing.body.error).toMatch(/Unknown row in mobs/);
    const ok = await write(alice.token, [mob('ent'), map('43'), { table: 'spawns', key: { mob: 'ent', map: '43', x: 1, y: 2, variant: '' }, set: { group_size: 3 } }]);
    expect(ok.status).toBe(200);
  });

  it("fills a map's zone from its image folder, when that zone exists and no zone was given", async () => {
    const img = (id: string, image: string, set: Record<string, unknown> = {}) => ({ ...map(id), set: { ...map(id).set, image, ...set } });
    await write(alice.token, [{ table: 'zones', key: { id: 'cyrosh' }, set: { name: 'Cyrosh' } }, { table: 'zones', key: { id: 'hanse' }, set: { name: 'Hanse' } },
      img('1', 'maps/cyrosh/banque.png'), img('2', 'maps/strongholds/cyrosh/salle.png'), img('3', 'maps/global/cimetiere.png'),
      img('4', 'maps/cyrosh/x.png', { zone: 'hanse' }), map('5')]);
    const zone = async (id: string) => (await row('maps', 'id = ?', id))!.zone;
    expect([await zone('1'), await zone('2'), await zone('3'), await zone('4'), await zone('5')]).toEqual(['cyrosh', 'cyrosh', null, 'hanse', null]);
    // A map written later, without its image, gets it from the image already stored.
    await write(alice.token, [{ table: 'zones', key: { id: 'global' }, set: { name: 'Global' } }, { table: 'maps', key: { id: '3' }, set: { width: 30 } }]);
    expect(await zone('3')).toBe('global');
  });

  it('checks composite references, except for an empty map variant', async () => {
    await write(alice.token, [mob('ent'), map('43')]);
    const spawn = (variant: string) => ({ table: 'spawns', key: { mob: 'ent', map: '43', x: 0, y: 0, variant } });
    expect((await write(alice.token, [spawn('hiver')])).body.error).toMatch(/Unknown row in map_variants: 43, hiver/);
    expect((await write(alice.token, [{ table: 'map_variants', key: { map: '43', variant: 'hiver' } }, spawn('hiver')])).status).toBe(200);
  });

  it('resolves references whose table depends on another field', async () => {
    await write(alice.token, [
      { table: 'quests', key: { id: '12' }, set: { name: 'Pénurie de fer' } },
      { table: 'quest_steps', key: { quest: '12', step: 0 }, set: { text: 'Apporter du fer' } },
    ]);
    const need = (kind: string, target: string) => ({ table: 'quest_step_needs', key: { quest: '12', step: 0, need: 0 }, set: { kind, target, quantity: 5 } });
    expect((await write(alice.token, [need('gold', '')])).status).toBe(200);
    expect((await write(alice.token, [need('gold', 'fer')])).body.error).toMatch(/Must be empty/);
    expect((await write(alice.token, [need('item', '')])).body.error).toMatch(/Required when kind is item/);
    expect((await write(alice.token, [need('item', 'minerai-de-fer')])).body.error).toMatch(/Unknown row in items/);
    const reward = await write(alice.token, [{ table: 'quest_rewards', key: { quest: '12', reward: 0 }, set: { kind: 'class', target: 'Moine' } }]);
    expect(reward.status).toBe(200);
  });

  it('models needs by class, item versions by faction and dialogues', async () => {
    const hello = 'Bonjour {aventurier|aventurière} !';
    const r = await write(alice.token, [
      { table: 'factions', key: { id: 'cartel-de-brumebois' }, set: { name: 'Cartel de Brumebois' } },
      { table: 'items', key: { id: 'bandeau' }, set: { name: 'Bandeau', requires_allegiance: false } },
      { table: 'item_variants', key: { item: 'bandeau', variant: 'vert' }, set: { faction: 'cartel-de-brumebois', image: 'gear/head/common/bandeau_vert.png' } },
      { table: 'npcs', key: { id: 'merchant:7' }, set: { name: 'Arliso' } },
      { table: 'shop_items', key: { npc: 'merchant:7', item: 'bandeau' }, set: { price: 10, variant: 'vert' } },
      { table: 'quests', key: { id: '40' }, set: { name: 'Le Noël d’une nouvelle ère', faction: 'cartel-de-brumebois' } },
      { table: 'quest_steps', key: { quest: '40', step: 0 }, set: { text: 'Rapporter les décorations' } },
      { table: 'quest_step_needs', key: { quest: '40', step: 0, need: 0 }, set: { kind: 'item', target: 'bandeau', quantity: 15, class: 'Moine' } },
      { table: 'quest_rewards', key: { quest: '40', reward: 0 }, set: { kind: 'item', target: 'bandeau', step: 0, faction: 'cartel-de-brumebois' } },
      { table: 'dialogs', key: { npc: 'merchant:7', dialog: { text: hello } }, set: { opens: true } },
      { table: 'dialogs', key: { npc: 'merchant:7', dialog: { text: 'Merci !' } } },
      { table: 'dialog_places', key: { npc: 'merchant:7', dialog: { text: hello }, quest: '40' } },
      { table: 'dialog_places', key: { npc: 'merchant:7', dialog: { text: 'Merci !' }, quest: '40' }, set: { step: 0 } },
      { table: 'dialog_options', key: { npc: 'merchant:7', dialog: { text: hello }, option_id: '81' }, set: { label: 'Voilà', next: { text: 'Merci !' } } },
    ]);
    expect(r.body.error ?? r.status).toBe(200);
    const [a1, b2] = r.body.keys.slice(0, 2).map((k: any) => k.key.dialog);
    expect(r.body.keys[4].key).toEqual({ npc: 'merchant:7', dialog: a1, option_id: '81' });
    expect(await row('dialogs', 'dialog = ?', a1)).toMatchObject({ text: hello, opens: 1 });
    expect(await row('dialog_options', 'dialog = ?', a1)).toMatchObject({ next: b2 });
    const more = await write(alice.token, [
      { table: 'dialogs', key: { npc: 'merchant:7', dialog: { text: 'Où sont mes 15 bandeaux ?' } }, set: { variant_of: b2, to_check: 'Place déduite' } },
      // The same words with other numbers are the same dialogue; one dialogue can serve several quests.
      { table: 'dialogs', key: { npc: 'merchant:7', dialog: { text: 'Où sont mes 20 bandeaux ?' } } },
      { table: 'quests', key: { id: '41' }, set: { name: 'Une autre quête' } },
      { table: 'dialog_places', key: { npc: 'merchant:7', dialog: b2, quest: '41' } },
    ]);
    expect(more.body.error ?? more.status).toBe(200);
    expect(more.body.keys[0].key.dialog).toBe(more.body.keys[1].key.dialog);
    expect((await env.DB.prepare('SELECT quest FROM dialog_places WHERE dialog = ? ORDER BY quest').bind(b2).all()).results).toEqual([{ quest: '40' }, { quest: '41' }]);
    const wrongId = await write(alice.token, [{ table: 'dialogs', key: { npc: 'merchant:7', dialog: 'a1' }, set: { text: 'Au revoir' } }]);
    expect(wrongId.body.error).toMatch(/id is [0-9a-f]{12}/);
    const computed = await call('POST', '/v1/dialog-ids', { body: { texts: ['<p>Il me faut 12 os.</p><p>Merci  {ami|amie} !</p>', 'Il me faut 3 os. Merci {ami|amie} !'] } });
    expect(computed.body.ids).toEqual(['b3cbe72cd1ba', 'b3cbe72cd1ba']);
    expect((await call('POST', '/v1/dialog-ids', { body: { texts: [''] } })).status).toBe(400);
    const versions = await write(alice.token, [
      { table: 'item_variants', key: { item: 'bandeau', variant: 'rouge' }, set: { level: 6 } },
      { table: 'item_variant_stats', key: { item: 'bandeau', variant: 'rouge', stat: 'vitality' }, set: { value: 1 } },
      { table: 'mobs', key: { id: 'garde' }, set: { name: 'Garde' } },
      { table: 'drops', key: { mob: 'garde', item: 'bandeau' }, set: { variant: 'rouge' } },
      { table: 'quest_rewards', key: { quest: '40', reward: 1 }, set: { kind: 'item', target: 'bandeau', variant: 'rouge' } },
    ]);
    expect(versions.body.error ?? versions.status).toBe(200);
    const letter = await write(alice.token, [{ table: 'quest_rewards', key: { quest: '40', reward: 2 }, set: { kind: 'item', target: 'bandeau', step: 0, quest_item: true } }]);
    expect(letter.body.error ?? letter.status).toBe(200);
    const notBool = await write(alice.token, [{ table: 'quest_rewards', key: { quest: '40', reward: 3 }, set: { kind: 'item', target: 'bandeau', quest_item: 'oui' } }]);
    expect(notBool.status).toBe(400);
    const noVersion = await write(alice.token, [{ table: 'item_variant_stats', key: { item: 'bandeau', variant: 'bleu', stat: 'vitality' }, set: { value: 1 } }]);
    expect(noVersion.status).toBe(400);
    const orphan = await write(alice.token, [{ table: 'dialogs', key: { npc: 'merchant:7', dialog: { text: 'x' } }, set: { variant_of: 'nope' } }]);
    expect(orphan.status).toBe(400);
    const bad = await write(alice.token, [{ table: 'shop_items', key: { npc: 'merchant:7', item: 'bandeau' }, set: { variant: 'bleu' } }]);
    expect(bad.body.error).toMatch(/item_variants/);
    const dangling = await write(alice.token, [{ table: 'dialog_options', key: { npc: 'merchant:7', dialog: a1, option_id: '82' }, set: { label: 'Non', next: 'zz' } }]);
    expect(dangling.status).toBe(400);
    const blocked = await write(alice.token, [{ table: 'maps', key: { id: '900' }, set: { name: 'Test', blocked: 'not base64!' } }]);
    expect(blocked.body.error).toMatch(/Does not match/);
    const cells = await write(alice.token, [{ table: 'maps', key: { id: '900' }, set: { name: 'Test', width: 4, height: 4, blocked: 'AgI=', free: 'ZQA=' } }]);
    expect(cells.status).toBe(200);
    const ids = await write(alice.token, [
      { table: 'quests', key: { id: 'penurie-de-fer' }, set: { name: 'Pénurie de fer', game_id: '135' } },
      { table: 'skills', key: { id: 'boule-de-feu-2' }, set: { name: 'Boule de feu II', game_id: '20' } },
      { table: 'npcs', key: { id: 'arena:16' }, set: { name: 'Krachos', person: 'krachos' } },
      { table: 'npcs', key: { id: 'arena:17' }, set: { name: 'Krachos', person: 'krachos' } },
    ]);
    expect(ids.status).toBe(200);
    const badQuest = await write(alice.token, [{ table: 'quests', key: { id: 'Pénurie' }, set: { name: 'Pénurie' } }]);
    expect(badQuest.status).toBe(400);
  });

  it('models choices, rewards by option and random rewards', async () => {
    const r = await write(alice.token, [
      { table: 'quests', key: { id: '26' }, set: { name: 'La vengeance de Golia', min_level: 20 } },
      { table: 'quest_steps', key: { quest: '26', step: 0 }, set: { text: 'Trouver Golia' } },
      { table: 'quest_choices', key: { quest: '26', choice: 0 }, set: { kind: 'pick', question: 'Quel coffre ?' } },
      { table: 'quest_options', key: { quest: '26', choice: 0, option: 0 }, set: { label: 'Le coffre à l’épée' } },
      { table: 'quest_options', key: { quest: '26', choice: 0, option: 1 }, set: { label: 'Le coffre aux énergies' } },
      { table: 'quest_steps', key: { quest: '26', step: 1 }, set: { text: 'Rapporter le coffre', choice: 0, option: 1 } },
      { table: 'quest_rewards', key: { quest: '26', reward: 0 }, set: { kind: 'xp', quantity: 7000, choice: 0, option: 1 } },
      { table: 'quest_rewards', key: { quest: '26', reward: 1 }, set: { kind: 'xp', quantity: 5000, pool: 1 } },
      { table: 'quest_rewards', key: { quest: '26', reward: 2 }, set: { kind: 'xp', quantity: 50000, pool: 1, step: 1 } },
      { table: 'quest_prereqs', key: { quest: '26', required: '26' }, set: { kind: 'excludes' } },
    ]);
    expect(r.status).toBe(200);
    const bad = (set: object) => write(alice.token, [{ table: 'quest_rewards', key: { quest: '26', reward: 9 }, set: { kind: 'xp', quantity: 1, ...set } }]);
    expect((await bad({ choice: 0, option: 5 })).body.error).toMatch(/Unknown row in quest_options/);
    expect((await bad({ step: 4 })).body.error).toMatch(/Unknown row in quest_steps/);
    expect((await bad({ target: 'x' })).body.error).toMatch(/Must be empty/);
    expect((await write(alice.token, [{ table: 'quest_choices', key: { quest: '26', choice: 1 }, set: { kind: 'vote' } }])).status).toBe(400);
  });

  it('keeps event and edition consistent', async () => {
    await write(root, [
      { table: 'events', key: { id: 'noel' }, set: { name: 'Noël', kind: 'event' } },
      { table: 'events', key: { id: 'hiver' }, set: { name: 'Hiver', kind: 'season' } },
      { table: 'event_editions', key: { id: 'noel-2026' }, set: { event: 'noel', start: '2026-12-01', end: '2027-01-05' } },
    ]);
    expect((await write(alice.token, [mob('ent', { event: 'noel', edition: 'noel-2026' })])).status).toBe(200);
    const r = await write(alice.token, [mob('loup', { event: 'hiver', edition: 'noel-2026' })]);
    expect(r.body).toMatchObject({ field: 'edition', error: 'Edition noel-2026 belongs to event noel' });
  });

  it('reserves admin tables to admins', async () => {
    const r = await write(alice.token, [{ table: 'events', key: { id: 'noel' }, set: { name: 'Noël', kind: 'event' } }]);
    expect(r.status).toBe(403);
    expect((await write(alice.token, [{ table: 'lists', key: { list: 'classes', value: 'Voleur' } }])).status).toBe(403);
  });
});

describe('deleting', () => {
  it('lets the creator or an admin delete and restore a row, nobody else', async () => {
    await write(alice.token, [mob('ent'), mob('loup', { name: 'Loup' })]);
    expect((await write(bob.token, [{ table: 'mobs', key: { id: 'ent' }, delete: true }])).status).toBe(403);
    expect((await write(alice.token, [{ table: 'mobs', key: { id: 'ent' }, delete: true }])).status).toBe(200);
    expect((await write(root, [{ table: 'mobs', key: { id: 'loup' }, delete: true }])).status).toBe(200);
    expect((await write(bob.token, [{ table: 'mobs', key: { id: 'loup' }, set: { level: 2 } }])).body.error).toMatch(/restore/);
    expect((await write(alice.token, [{ table: 'mobs', key: { id: 'ent' }, set: { deleted: false, level: 2 } }])).status).toBe(200);
    expect(await row('mobs', 'id = ?', 'ent')).toMatchObject({ deleted: 0, level: 2 });
  });

  it('moves a row as the admin page does: created at the new key and deleted at the old one, all or nothing', async () => {
    await write(alice.token, [map('350'), map('99')]);
    const at = (x: number, y: number) => ({ map: '350', x, y, variant: '' });
    await write(alice.token, [{ table: 'warps', key: at(13, 15), set: { to_map: '99', to_x: 17, to_y: 0 } }]);
    const move = (token: string) => write(token, [{ table: 'warps', key: at(12, 0), set: { to_map: '99', to_x: 17, to_y: 0 } }, { table: 'warps', key: at(13, 15), delete: true }]);
    expect((await move(bob.token)).status).toBe(403);
    expect(await row('warps', 'map = ? AND x = 12', '350')).toBeNull();
    expect((await move(alice.token)).status).toBe(200);
    expect(await row('warps', 'map = ? AND x = 12', '350')).toMatchObject({ y: 0, to_map: '99', to_x: 17, deleted: 0 });
    expect(await row('warps', 'map = ? AND x = 13', '350')).toMatchObject({ deleted: 1 });
  });

  it('refuses references to deleted rows', async () => {
    await write(alice.token, [mob('ent'), map('43')]);
    await write(alice.token, [{ table: 'mobs', key: { id: 'ent' }, delete: true }]);
    const r = await write(alice.token, [{ table: 'spawns', key: { mob: 'ent', map: '43', x: 0, y: 0, variant: '' } }]);
    expect(r.body.error).toMatch(/Unknown row in mobs: ent/);
  });

  it('limits writes per contributor', async () => {
    const statuses = [];
    for (let i = 0; i < 31; i++) statuses.push((await write(alice.token, [mob('ent', { level: i })])).status);
    expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});

describe('imports and corrections', () => {
  const imp = (token: string, ops: unknown[], source = 'alidhan-tools') =>
    call('POST', '/v1/changes', { token, body: { source, import: true, ops } });
  const hp = (hp: number, seen_at: string) => ({ table: 'mobs', key: { id: 'ent' }, set: { hp, seen_at } });
  const fix = (hp: number) => call('POST', '/v1/changes', { token: root, body: { ops: [{ table: 'mobs', key: { id: 'ent' }, set: { hp } }] } });
  const report = (source = 'alidhan-tools') => row('game_values', "row_table = 'mobs' AND field = 'hp' AND source = ?", source);
  const later = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

  it('needs seen_at on content rows, and caps a future one at the time received', async () => {
    const r = await imp(alice.token, [mob('ent')]);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ op: 0, field: 'seen_at' });
    expect((await imp(alice.token, [mob('ent', { seen_at: '2099-01-01T00:00:00Z' })])).status).toBe(200);
    expect((await row('mobs', 'id = ?', 'ent'))!.seen_at < '2099').toBe(true);
  });

  it('keeps a correction while the tool repeats itself, and takes the value it sees change after it', async () => {
    await imp(alice.token, [mob('ent', { hp: 120, seen_at: later(0) })]);
    await fix(150);
    const again = await imp(alice.token, [hp(120, later(1))]);
    expect(again.body.kept).toEqual([{ op: 0, field: 'hp' }]);
    expect((await row('mobs', 'id = ?', 'ent'))!.hp).toBe(150);
    // The correction answered what the tool already said: nothing to review.
    expect(await report()).toMatchObject({ value: '120', open: 0 });

    const changed = await imp(alice.token, [hp(200, later(2))]);
    expect(changed.body.kept).toEqual([]);
    expect((await row('mobs', 'id = ?', 'ent'))!.hp).toBe(200);
    expect(await report()).toMatchObject({ value: '200', previous: '120', open: 0 });
    // The field follows the imports again.
    await imp(alice.token, [hp(210, later(3))]);
    expect((await row('mobs', 'id = ?', 'ent'))!.hp).toBe(210);
  });

  it('does not take a change seen before the correction', async () => {
    await imp(alice.token, [mob('ent', { hp: 120, seen_at: later(0) })]);
    await fix(150);
    await imp(alice.token, [hp(200, '2026-01-01T00:00:00Z')]);
    expect((await row('mobs', 'id = ?', 'ent'))!.hp).toBe(150);
    expect(await report()).toMatchObject({ value: '200', previous: '120', open: 1 });
  });

  it('holds a first report from another tool for review, and keeps it closed once a person kept theirs', async () => {
    await imp(alice.token, [mob('ent', { hp: 120, seen_at: later(0) })]);
    await fix(150);
    await imp(bob.token, [hp(130, later(1))], 'ali-wiki');
    expect((await row('mobs', 'id = ?', 'ent'))!.hp).toBe(150);
    expect(await report('ali-wiki')).toMatchObject({ value: '130', previous: null, open: 1 });
    await call('POST', '/v1/changes', { token: root, body: { ops: [{ table: 'game_values', key: { row_table: 'mobs', row_key: '["ent"]', field: 'hp', source: 'ali-wiki' }, set: { open: false } }] } });
    await imp(bob.token, [hp(130, later(2))], 'ali-wiki');
    expect(await report('ali-wiki')).toMatchObject({ open: 0 });
    expect((await row('mobs', 'id = ?', 'ent'))!.hp).toBe(150);
  });

  describe('cells of a corrected map', () => {
    const b64 = (...cells: number[]) => {
      const bytes = new Uint8Array(2);
      for (const c of cells) bytes[c >> 3] |= 1 << (c & 7);
      return btoa(String.fromCharCode(...bytes));
    };
    const cells = (blocked: number[], free: number[], min: number) =>
      ({ table: 'maps', key: { id: '43' }, set: { blocked: b64(...blocked), free: b64(...free), seen_at: later(min) } });
    const start = async () => {
      await imp(alice.token, [{ table: 'maps', key: { id: '43' }, set: { name: 'Clairière', width: 4, height: 4, blocked: b64(1), free: b64(2, 3), seen_at: later(0) } }]);
      await write(root, [{ table: 'maps', key: { id: '43' }, set: { blocked: b64(1, 3), free: b64(2) } }], 'admin');
    };
    const now = () => row('maps', 'id = ?', '43');
    const open = async () => (await env.DB.prepare("SELECT field FROM game_values WHERE row_table = 'maps' AND open = 1").all()).results.length;

    it('adds the cells not seen yet, without review, and still keeps the corrected ones after', async () => {
      await start();
      expect((await imp(bob.token, [cells([1, 3, 9], [2, 10], 1)], 'aika')).body.kept).toEqual([]);
      expect(await now()).toMatchObject({ blocked: b64(1, 3, 9), free: b64(2, 10) });
      expect(await open()).toBe(0);
      // Cell 3, corrected to blocked: the first tool repeats that it is free.
      await imp(alice.token, [cells([1], [2, 3, 11], 2)]);
      expect(await now()).toMatchObject({ blocked: b64(1, 3, 9), free: b64(2, 10, 11) });
      expect(await open()).toBe(0);
    });

    it('holds a contradiction for review once, whatever else the tool adds', async () => {
      await start();
      const r = await imp(bob.token, [cells([], [1, 9], 1)], 'aika');
      expect(r.body.kept.map((k: any) => k.field)).toEqual(['blocked', 'free']);
      expect(await now()).toMatchObject({ blocked: b64(1, 3), free: b64(2, 9) });
      expect(await open()).toBe(2);
      await write(root, ['blocked', 'free'].map((field) => ({ table: 'game_values', key: { row_table: 'maps', row_key: '["43"]', field, source: 'aika' }, set: { open: false } })), 'admin');
      await imp(bob.token, [cells([], [1, 9, 12], 2)], 'aika');
      expect(await now()).toMatchObject({ blocked: b64(1, 3), free: b64(2, 9, 12) });
      expect(await open()).toBe(0);
    });

    it('takes a cell the tool saw change after the correction', async () => {
      await start();
      await imp(alice.token, [cells([1, 2], [3], 1)]);
      expect(await now()).toMatchObject({ blocked: b64(1, 2, 3) });
      expect(await open()).toBe(0);
    });

    it('closes a waiting review that no longer contradicts the map', async () => {
      await start();
      await imp(bob.token, [cells([], [1], 1)], 'aika');
      expect(await open()).toBe(2);
      await imp(bob.token, [cells([1], [2], 2)], 'aika');
      expect(await open()).toBe(0);
    });
  });

  it('does not recreate a row a person deleted', async () => {
    await imp(alice.token, [mob('ent', { seen_at: later(0) })]);
    await call('POST', '/v1/changes', { token: root, body: { ops: [{ table: 'mobs', key: { id: 'ent' }, delete: true }] } });
    const r = await imp(alice.token, [mob('ent', { hp: 5, seen_at: later(1) })]);
    expect(r.body.kept).toEqual([{ op: 0, field: 'deleted' }]);
    expect(await row('mobs', 'id = ?', 'ent')).toMatchObject({ deleted: 1, hp: null });
  });

  it('lets only the server write game_values for a contributor', async () => {
    const r = await write(alice.token, [{ table: 'game_values', key: { row_table: 'mobs', row_key: '["ent"]', field: 'hp', source: 'x' }, set: { value: '1' } }]);
    expect(r.status).toBe(403);
  });

  it('undoing a correction lets the field follow the imports again', async () => {
    await imp(alice.token, [mob('ent', { hp: 120, seen_at: later(0) })]);
    await fix(150);
    const { seq } = (await env.DB.prepare("SELECT seq FROM changes WHERE field = 'hp' AND new = 150").first<{ seq: number }>())!;
    await call('POST', '/v1/admin/undo', { token: root, body: { seq } });
    await imp(alice.token, [hp(125, later(1))]);
    expect((await row('mobs', 'id = ?', 'ent'))!.hp).toBe(125);
  });

  it('undoing an import is a correction', async () => {
    await imp(alice.token, [mob('ent', { hp: 120, seen_at: later(0) })]);
    await imp(alice.token, [hp(999, later(1))]);
    const { seq } = (await env.DB.prepare("SELECT seq FROM changes WHERE field = 'hp' AND new = 999").first<{ seq: number }>())!;
    await call('POST', '/v1/admin/undo', { token: root, body: { seq } });
    await imp(alice.token, [hp(999, later(2))]);
    expect((await row('mobs', 'id = ?', 'ent'))!.hp).toBe(120);
  });
});

describe('undoing a merge', () => {
  it('restores the merged row and what pointed to it', async () => {
    await write(alice.token, [map('43'), map('98'), { table: 'npcs', key: { id: 'guard:7' }, set: { name: 'Garde', map: '98' } }]);
    const { seq } = (await write(root, [
      { table: 'npcs', key: { id: 'guard:7' }, set: { map: '43' } },
      { table: 'maps', key: { id: '98' }, delete: true },
      { table: 'same_as', key: { row_table: 'maps', row_key: '["98"]', other_key: '["43"]' }, set: { verdict: 'same' } },
    ], 'admin')).body;
    const me = (await call('GET', '/v1/me', { token: root })).body;
    const r = await call('POST', '/v1/admin/undo', { token: root, body: { contributor: me.id, since: seq - 4 } });
    expect(r.body).toMatchObject({ reverted: 3, skipped: [] });
    expect(await row('maps', 'id = ?', '98')).toMatchObject({ deleted: 0 });
    expect(await row('npcs', 'id = ?', 'guard:7')).toMatchObject({ map: '98' });
  });
});

describe('moving a row to a new key', () => {
  const item = (id: string, set: Record<string, unknown> = {}) => ({ table: 'items', key: { id }, set: { name: 'Bottillons', ...set } });
  const move = (from: string, to: string, token = root) =>
    call('POST', '/v1/admin/move', { token, body: { source: 'alidhan-tools', moves: [{ table: 'items', from: { id: from }, to: { id: to } }] } });
  const live = (table: string, where: string, ...args: unknown[]) =>
    env.DB.prepare(`SELECT * FROM ${table} WHERE deleted = 0 AND ${where}`).bind(...args).all<Record<string, any>>().then((r) => r.results);

  it('moves the row, its links and the references to it; the old key goes to the new one', async () => {
    await write(alice.token, [
      item('bottillons', { level: 5 }), mob('ent'),
      { table: 'item_stats', key: { item: 'bottillons', stat: 'vitality' }, set: { value: 3 } },
      { table: 'drops', key: { mob: 'ent', item: 'bottillons' } },
      { table: 'quests', key: { id: 'q' }, set: { name: 'Q' } },
      { table: 'quest_rewards', key: { quest: 'q', reward: 0 }, set: { kind: 'item', target: 'bottillons', quantity: 1 } },
    ]);
    const r = await move('bottillons', 'gear:242');
    expect(r.body.moved).toEqual([{ table: 'items', from: { id: 'bottillons' }, to: { id: 'gear:242' }, merged: false, links: 2, references: 1 }]);
    expect(await row('items', 'id = ?', 'gear:242')).toMatchObject({ name: 'Bottillons', level: 5, deleted: 0, source: 'alidhan-tools' });
    expect(await row('items', 'id = ?', 'bottillons')).toMatchObject({ deleted: 1 });
    expect(await live('item_stats', 'item = ?', 'gear:242')).toHaveLength(1);
    expect(await live('drops', 'item = ?', 'gear:242')).toHaveLength(1);
    expect(await live('drops', 'item = ?', 'bottillons')).toHaveLength(0);
    expect((await row('quest_rewards', 'quest = ?', 'q'))!.target).toBe('gear:242');
    // A tool still writing the old key lands on the new one, references included.
    await write(alice.token, [item('bottillons', { level: 6 }), { table: 'drops', key: { mob: 'ent', item: 'bottillons' }, set: { tier: null } }]);
    expect((await row('items', 'id = ?', 'gear:242'))!.level).toBe(6);
    expect(await row('items', 'id = ?', 'bottillons')).toMatchObject({ deleted: 1, level: 5 });
  });

  it('keeps a correction a correction', async () => {
    await call('POST', '/v1/changes', { token: alice.token, body: { source: 'alidhan-tools', import: true, ops: [item('bottillons', { level: 5, seen_at: '2026-12-01T00:00:00Z' })] } });
    await call('POST', '/v1/changes', { token: root, body: { ops: [{ table: 'items', key: { id: 'bottillons' }, set: { level: 9 } }] } });
    await move('bottillons', 'gear:242');
    const again = await call('POST', '/v1/changes', { token: alice.token, body: { source: 'alidhan-tools', import: true, ops: [item('gear:242', { level: 5, seen_at: new Date().toISOString() })] } });
    expect(again.body.kept).toEqual([{ op: 0, field: 'level' }]);
    expect((await row('items', 'id = ?', 'gear:242'))!.level).toBe(9);
  });

  it('merges into a key already taken, and is for admins only', async () => {
    await write(alice.token, [item('bottillons'), item('gear:242'), mob('ent'), { table: 'drops', key: { mob: 'ent', item: 'bottillons' } }]);
    expect((await move('bottillons', 'gear:242', alice.token)).status).toBe(403);
    const r = await move('bottillons', 'gear:242');
    expect(r.body.moved[0]).toMatchObject({ merged: true, links: 1 });
    expect(await live('drops', 'item = ?', 'gear:242')).toHaveLength(1);
    expect(await live('items', 'id = ?', 'bottillons')).toHaveLength(0);
  });
  it('moves a dialogue (npc + dialog), its answers and the answers leading to it', async () => {
    const at = { npc: 'questNpc:1' };
    const answer = (dialog: unknown, option_id: string, label: string, next?: unknown) =>
      ({ table: 'dialog_options', key: { ...at, dialog, option_id }, set: { label, ...(next ? { next } : {}) } });
    const r0 = await write(alice.token, [{ table: 'npcs', key: { id: 'questNpc:1' }, set: { name: 'Lynus' } },
      { table: 'quests', key: { id: 'une-quete' }, set: { name: 'Une quête' } }, { table: 'dialogs', key: { ...at, dialog: { text: 'Bonjour' } } }, { table: 'dialogs', key: { ...at, dialog: { text: 'Suite' } } },
      { table: 'dialog_places', key: { ...at, dialog: { text: 'Bonjour' }, quest: 'une-quete' } },
      answer({ text: 'Bonjour' }, '1', 'Oui', { text: 'Suite' }), answer({ text: 'Suite' }, '2', 'Retour', { text: 'Bonjour' })]);
    expect(r0.body.error ?? r0.status).toBe(200);
    const [old, other] = r0.body.keys.map((k: any) => k.key.dialog);
    const r = await call('POST', '/v1/admin/move', { token: root, body: { source: 'alidhan-tools',
      moves: [{ table: 'dialogs', from: { ...at, dialog: old }, to: { ...at, dialog: 'abcdef123456' } }] } });
    expect(r.body.moved[0]).toMatchObject({ merged: false, links: 2, references: 1 });
    expect(await live('dialogs', 'dialog = ?', old)).toHaveLength(0);
    expect(await live('dialog_options', 'dialog = ?', 'abcdef123456')).toHaveLength(1);
    expect(await live('dialog_places', 'dialog = ?', 'abcdef123456')).toHaveLength(1);
    expect((await row('dialog_options', 'dialog = ?', other))!.next).toBe('abcdef123456');
    // A tool still naming the old dialogue lands on the new one, as the answer's own key or as where an answer leads.
    await write(alice.token, [answer(old, '3', 'Non'), answer(other, '4', 'Encore', old)]);
    expect(await live('dialog_options', 'dialog = ?', 'abcdef123456')).toHaveLength(2);
    expect((await row('dialog_options', "option_id = '4'"))!.next).toBe('abcdef123456');
  });

  it('keeps a correction on a reference to a moved row: the old and new keys are the same report', async () => {
    const at = { npc: 'questNpc:1', dialog: { text: 'Bonjour' } };
    const imp = (quest: string, seen_at: string) => call('POST', '/v1/changes', { token: alice.token, body: { source: 'alidhan-tools', import: true,
      ops: [{ table: 'quests', key: { id: quest }, set: { name: 'Une invasion', seen_at } }, { table: 'dialogs', key: at, set: { seen_at } },
        { table: 'dialog_places', key: { ...at, quest }, set: { step: null, seen_at } }] } });
    await write(alice.token, [{ table: 'npcs', key: { id: 'questNpc:1' }, set: { name: 'Lynus' } }]);
    const first = await imp('une-invasion', '2026-12-01T00:00:00Z');
    await call('POST', '/v1/changes', { token: root, body: { ops: [{ table: 'dialog_places', key: first.body.keys[1].key, delete: true }] } });
    await call('POST', '/v1/admin/move', { token: root, body: { source: 'alidhan-tools', moves: [{ table: 'quests', from: { id: 'une-invasion' }, to: { id: '23' } }] } });
    const again = await imp('23', new Date().toISOString());
    expect(again.body.kept).toEqual([{ op: 2, field: 'deleted' }]);
    expect(await row('dialog_places', "quest = '23'")).toMatchObject({ deleted: 1 });
  });

  it('moves a recipe to its game id, with its ingredients and teachers', async () => {
    const to = '50fc2982-1e39-11ee-a8b0-0242ac1b0002';
    await write(alice.token, [item('bottillons'), { table: 'npcs', key: { id: 'craftsman:3' }, set: { name: 'Burk' } },
      { table: 'recipes', key: { id: 'tanner-bottillons' }, set: { item: 'bottillons', level: 2 } },
      { table: 'recipe_ingredients', key: { recipe: 'tanner-bottillons', item: 'bottillons' }, set: { quantity: 2 } },
      { table: 'recipe_teachers', key: { recipe: 'tanner-bottillons', npc: 'craftsman:3' }, set: { price: 10 } }]);
    const r = await call('POST', '/v1/admin/move', { token: root, body: { source: 'alidhan-tools',
      moves: [{ table: 'recipes', from: { id: 'tanner-bottillons' }, to: { id: to } }] } });
    expect(r.body.moved[0]).toMatchObject({ merged: false, links: 2 });
    expect(await row('recipes', 'id = ?', to)).toMatchObject({ item: 'bottillons', level: 2, deleted: 0 });
    expect(await live('recipe_ingredients', 'recipe = ?', to)).toHaveLength(1);
    expect(await live('recipe_teachers', 'recipe = ?', to)).toHaveLength(1);
    expect(await live('recipes', 'id = ?', 'tanner-bottillons')).toHaveLength(0);
  });
});

describe('admin', () => {
  it('rotates and revokes tokens', async () => {
    expect((await call('POST', `/v1/admin/contributors/${alice.id}/token`, { token: alice.token })).status).toBe(403);
    const rotated = (await call('POST', `/v1/admin/contributors/${alice.id}/token`, { token: root })).body.token;
    expect((await write(alice.token, [mob('ent')])).status).toBe(401);
    expect((await write(rotated, [mob('ent')])).status).toBe(200);
    await call('POST', `/v1/admin/contributors/${alice.id}/revoke`, { token: root });
    expect((await write(rotated, [mob('loup')])).status).toBe(401);
    const list = (await call('GET', '/v1/admin/contributors', { token: root })).body.contributors;
    expect(list.find((c: any) => c.id === alice.id)).toMatchObject({ change_count: 2 });
  });

  it('refuses duplicate names', async () => {
    expect((await call('POST', '/v1/admin/contributors', { token: root, body: { name: 'dup' } })).status).toBe(201);
    expect((await call('POST', '/v1/admin/contributors', { token: root, body: { name: 'dup' } })).status).toBe(409);
  });

  it('undoes one change', async () => {
    await write(alice.token, [mob('ent', { level: 1 })]);
    await write(bob.token, [{ table: 'mobs', key: { id: 'ent' }, set: { level: 99 } }]);
    const { seq } = (await env.DB.prepare("SELECT seq FROM changes WHERE field = 'level' AND new = 99").first<{ seq: number }>())!;
    const r = await call('POST', '/v1/admin/undo', { token: root, body: { seq } });
    expect(r.body).toMatchObject({ ok: true, reverted: 1, skipped: [] });
    expect((await row('mobs', 'id = ?', 'ent'))!.level).toBe(1);
  });

  it('undoes everything a contributor sent, except what others changed since', async () => {
    await write(alice.token, [mob('ent', { level: 1 }), map('43')]);
    await write(bob.token, [
      mob('troll', { name: 'Troll' }),
      { table: 'mobs', key: { id: 'ent' }, set: { level: 50, hp: 10 } },
      { table: 'maps', key: { id: '43' }, set: { width: 99 } },
    ]);
    await write(alice.token, [{ table: 'maps', key: { id: '43' }, set: { width: 30 } }]);
    const r = await call('POST', '/v1/admin/undo', { token: root, body: { contributor: bob.id } });
    expect(r.body.skipped).toEqual([expect.objectContaining({ reason: 'changed since' })]);
    expect(await row('mobs', 'id = ?', 'troll')).toMatchObject({ deleted: 1 });
    expect(await row('mobs', 'id = ?', 'ent')).toMatchObject({ level: 1, hp: null });
    expect((await row('maps', 'id = ?', '43'))!.width).toBe(30);
  });
});

describe('images', () => {
  it('serves copies from R2 and refuses odd paths', async () => {
    await env.IMAGES.put('monsters/ent.png', new Uint8Array([137, 80, 78, 71]), { httpMetadata: { contentType: 'image/png' } });
    const { exports } = await import('cloudflare:workers');
    const ok = await (exports as any).default.fetch('https://db.test/img/monsters/ent.png');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect((await (exports as any).default.fetch('https://db.test/img/monsters/absent.png')).status).toBe(404);
    expect((await (exports as any).default.fetch('https://db.test/img/..%2Fsecret.png')).status).toBe(404);
  });

  it('reserves copying to admins and checks the paths', async () => {
    expect((await call('POST', '/v1/admin/images/copy', { token: alice.token, body: { paths: ['monsters/ent.png'] } })).status).toBe(403);
    expect((await call('POST', '/v1/admin/images/copy', { token: root, body: { paths: ['../x.png'] } })).status).toBe(400);
    const r = await call('POST', '/v1/admin/images/copy', { token: root, body: { paths: ['monsters/ent.png'] } });
    expect(r.body).toMatchObject({ present: ['monsters/ent.png'], copied: [], failed: [] });
    const s = await call('POST', '/v1/admin/images/status', { token: root, body: { paths: ['monsters/ent.png', 'items/x.png'] } });
    expect(s.body).toMatchObject({ enabled: true, present: ['monsters/ent.png'], used_bytes: 4, objects: 1 });
  });

  it('copies the new image a write names, right away', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } }));
    expect((await write(alice.token, [mob('ent', { image: 'monsters/fresh.png' })])).status).toBe(200);
    for (let i = 0; i < 50 && !(await env.IMAGES.head('monsters/fresh.png')); i++) await new Promise((ok) => setTimeout(ok, 20));
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    fetchMock.mockRestore();
    expect(await env.IMAGES.head('monsters/fresh.png')).not.toBeNull();
    expect(urls).toEqual(['https://data.alidhan-renaissance.fr/img/monsters/fresh.png']);
  });
});

describe('image upload', () => {
  const put = (path: string, token: string | undefined, body: BodyInit, type = 'image/png') =>
    (exports_ as any).default.fetch(new Request('https://db.test/v1/admin/images/' + path, {
      method: 'PUT', body, headers: { 'content-type': type, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    }));
  let exports_: unknown;
  beforeEach(async () => { exports_ = (await import('cloudflare:workers')).exports; });

  it('stores an image sent by an admin, then keeps it', async () => {
    const path = 'maps/cyrosh/vallee_ceth2-395e55c4a4f82cd8.png';
    const r = await put(path, root, new Uint8Array([137, 80, 78, 71]));
    expect(await r.json()).toMatchObject({ ok: true, stored: true });
    expect((await env.IMAGES.get(path))?.httpMetadata?.contentType).toBe('image/png');
    expect(await (await put(path, root, new Uint8Array([1, 2]))).json()).toMatchObject({ present: true });
    expect((await env.IMAGES.get(path))?.size).toBe(4);
  });

  it('refuses contributors, odd paths and non-images', async () => {
    expect((await put('maps/a.png', alice.token, new Uint8Array([1]))).status).toBe(403);
    expect((await put('maps/a.png', undefined, new Uint8Array([1]))).status).toBe(401);
    expect((await put('..%2Fa.png', root, new Uint8Array([1]))).status).toBe(400);
    expect((await put('maps/a.png', root, '<svg/>', 'image/svg+xml')).status).toBe(415);
    expect((await put('maps/a.png', root, new Uint8Array(0))).status).toBe(413);
  });
});

it('refuses copies past the quota', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new Uint8Array(600_000), { headers: { 'content-type': 'image/png' } }));
  const quotaEnv = { ...env, IMAGE_QUOTA_MB: '1' };
  const { copyImages } = await import('../src/images');
  const r: any = await (await copyImages(quotaEnv as any, { paths: ['a/one.png', 'a/two.png'] })).json();
  fetchMock.mockRestore();
  expect(r.copied).toHaveLength(1);
  expect(r.failed[0].error).toMatch(/quota/);
  expect(r.used_bytes).toBeLessThanOrEqual(1_000_000);
});
