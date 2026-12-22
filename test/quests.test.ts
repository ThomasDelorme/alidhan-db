import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { TABLES } from '../src/schema';
import { admin, call, contributor, reset, write } from './helpers';
// @ts-expect-error plain JS, shared with the admin page
import * as M from '../public/admin/questmodel.js';

let root: string;
let tool: { id: number; token: string };
const T0 = '2026-12-20T10:00:00.000Z';

beforeEach(async () => {
  await reset();
  root = await admin();
  tool = await contributor(root);
});

const npc = (id: string, name: string, person = M.slug(name)) => ({ table: 'npcs', key: { id }, set: { name, person } });
const step = (quest: string, n: number, set: Record<string, unknown>) => ({ table: 'quest_steps', key: { quest, step: n }, set });
const row = (table: string, where: string, ...args: unknown[]) =>
  env.DB.prepare(`SELECT * FROM ${table} WHERE ${where}`).bind(...args).first<Record<string, any>>();
const ok = async (ops: unknown[], source = 'admin') => {
  const r = await write(root, ops, source);
  expect(r.body).toMatchObject({ ok: true });
  return r.body;
};
const imported = async (ops: { set?: object; [k: string]: unknown }[], source = 'aika', seen_at = T0) => {
  const r = await call('POST', '/v1/changes', { token: tool.token, body: { source, import: true, ops: ops.map((o) => ({ ...o, set: { ...o.set, seen_at } })) } });
  expect(r.body).toMatchObject({ ok: true });
  return r.body;
};
async function database() {
  const rows: Record<string, any[]> = {};
  for (const t of Object.keys(TABLES)) rows[t] = (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results;
  return { rows: (t: string) => rows[t] };
}
/** Saves an edited quest, then reads it back: nothing may be left to save. */
async function save(db: any, base: any, Q: any) {
  const { quest, ops } = M.changes(db, base, Q);
  await ok(ops);
  const after = await database();
  const next = M.load(after, quest);
  expect(M.changes(after, next.base, next.Q).ops).toEqual([]);
  return { db: after, quest, ops, ...next };
}
const open = async (quest: string | null) => { const db = await database(); return { db, ...M.load(db, quest) }; };
const paths = (Q: any) => M.routes(Q).map((r: any) => ({
  names: r.names, steps: r.steps, needs: M.total(r.needs).map((g: any) => [g.quantity, g.target ?? g.kind]), gains: M.total(r.gains).map((g: any) => [g.quantity, g.target ?? g.kind]),
}));
const item = (o: any, key: string, set: object) => o[key].push({ id: M.uid(), n: null, old: false, kind: 'item', target: null, quantity: null, class: null, ...set });

describe('a step told by another NPC of its role', () => {
  beforeEach(async () => {
    await ok([npc('questNpc:1', 'Nicen'), npc('questNpc:2', 'Beorthvell'), npc('questNpc:3', 'Leofnald'), { table: 'quests', key: { id: 'q' }, set: { name: 'Portes' } },
      { table: 'quest_roles', key: { quest: 'q', role: 0 }, set: { name: 'Le garde', gives: true } },
      { table: 'quest_role_npcs', key: { quest: 'q', role: 0, npc: 'questNpc:1' }, set: { seen: true } },
      { table: 'quest_role_npcs', key: { quest: 'q', role: 0, npc: 'questNpc:2' }, set: { seen: true } },
      { table: 'quest_role_npcs', key: { quest: 'q', role: 0, npc: 'questNpc:3' }, set: {} },
      step('q', 1, { text: 'Écouter Nicen parler.', npc: 'questNpc:1', role: 0 })]);
  });

  it('joins the known step, with its text kept, and what comes with it follows', async () => {
    await imported([step('q', 4, { text: 'Écouter Beorthvell parler.', npc: 'questNpc:2' }),
      { table: 'quest_step_needs', key: { quest: 'q', step: 4, need: 0 }, set: { kind: 'gold', quantity: 5 } }]);
    expect(await row('quest_steps', 'quest = ? AND step = 4', 'q')).toBeNull();
    expect(await row('quest_steps', 'quest = ? AND step = 1', 'q')).toMatchObject({ text: 'Écouter Nicen parler.', npc: 'questNpc:1' });
    expect(await row('quest_step_texts', 'quest = ? AND step = 1', 'q')).toMatchObject({ npc: 'questNpc:2', text: 'Écouter Beorthvell parler.' });
    expect(await row('quest_step_needs', 'quest = ? AND step = 1', 'q')).toMatchObject({ kind: 'gold', quantity: 5 });
    // Later writes to that number too, whoever sends them without `import`.
    expect((await write(tool.token, [step('q', 4, { text: 'Écouter Beorthvell parler.' })], 'aika')).status).toBe(200);
    expect(await row('quest_steps', 'quest = ? AND step = 1', 'q')).toMatchObject({ text: 'Écouter Nicen parler.' });
    expect(await env.DB.prepare('SELECT count(*) AS n FROM quest_steps WHERE quest = ?').bind('q').first()).toEqual({ n: 1 });
  });

  it('confirms an NPC of the role seen for the first time', async () => {
    await imported([step('q', 7, { text: 'Écouter Leofnald parler.' })]);
    expect(await row('quest_role_npcs', 'npc = ?', 'questNpc:3')).toMatchObject({ seen: 1 });
  });

  it('leaves other steps alone', async () => {
    await imported([step('q', 5, { text: 'Écouter Nicen parler.' }), step('q', 6, { text: 'Répondre à Beorthvell.' }), step('q', 8, { text: 'Écouter Foulque parler.' })]);
    expect((await env.DB.prepare('SELECT step FROM quest_steps WHERE quest = ? ORDER BY step').bind('q').all()).results.map((r) => r.step)).toEqual([1, 5, 6, 8]);
    await ok([step('q', 1, { fixed_name: true })]);
    await imported([step('q', 9, { text: 'Écouter Beorthvell parler.' })]);
    expect(await row('quest_steps', 'quest = ? AND step = 9', 'q')).not.toBeNull();
  });
});

describe('the quest graph', () => {
  it('writes a quest whose refusal costs more, then reads it back', async () => {
    await ok([npc('questNpc:86', 'HildesWinth'), ...['hure', 'minerai', 'hache', 'viande'].map((id) => ({ table: 'items', key: { id }, set: { name: id } }))]);
    const { db, base, Q } = await open(null);
    Q.name = 'Charité contre Légende';
    Q.roles.push({ id: 'r', role: null, name: 'HildesWinth', gives: true, was: null, held: '[]', npcs: [{ id: 'h', npc: 'questNpc:86', seen: 1, faction: null }] });
    const start = M.start(Q);
    start.role = 'r';
    const last = M.newStep(Q);
    last.text = 'Apporter les hures et le minerai.';
    item(last, 'needs', { target: 'hure', quantity: 30 });
    item(last, 'needs', { target: 'minerai', quantity: 79 });
    Q.creates.push({ id: 'noir-et-blanc', name: 'Noir et blanc' });
    item(last, 'gains', { kind: 'quest', target: 'noir-et-blanc' });
    M.insertStep(Q, start.outs[0].id, last);
    const yes = M.ask(start);
    const no = start.outs[1];
    yes.label = 'D’accord';
    item(yes, 'needs', { kind: 'gold', quantity: 1000 });
    no.label = 'Je vais réfléchir';
    no.to = last.id;
    for (const [text, needs] of [['Donner la hache et la viande.', [['item', 'hache', 1], ['item', 'viande', 5]]], ['Revenir avec 3 000 pièces.', [['gold', null, 3000]]]] as const) {
      const x = M.newStep(Q);
      x.text = text;
      for (const [kind, target, quantity] of needs) item(x, 'needs', { kind, target, quantity });
      M.insertStep(Q, no.id, x);
    }
    const saved = await save(db, base, Q);
    expect(saved.quest).toBe('charite-contre-legende');
    expect(paths(saved.Q)).toEqual([
      { names: ['D’accord'], steps: 1, needs: [[1000, 'gold'], [30, 'hure'], [79, 'minerai']], gains: [[null, 'noir-et-blanc']] },
      { names: ['Je vais réfléchir'], steps: 3, needs: [[3000, 'gold'], [1, 'hache'], [5, 'viande'], [30, 'hure'], [79, 'minerai']], gains: [[null, 'noir-et-blanc']] },
    ]);
    expect(await row('quest_givers', 'quest = ?', saved.quest)).toMatchObject({ npc: 'questNpc:86' });
    expect(await row('quest_option_needs', 'quest = ?', saved.quest)).toMatchObject({ kind: 'gold', quantity: 1000 });
  });

  it('does not count an answer that changes nothing as a path', async () => {
    await ok([npc('questNpc:203', 'Zelandra'), { table: 'quests', key: { id: 'z' }, set: { name: 'Allégeance' } }, { table: 'quest_givers', key: { quest: 'z', npc: 'questNpc:203' } },
      step('z', 0, { text: 'Apporter les restes.' }), { table: 'quest_choices', key: { quest: 'z', choice: 0 }, set: { kind: 'path' } },
      { table: 'quest_options', key: { quest: 'z', choice: 0, option: 0 }, set: { label: 'Oui' } }, { table: 'quest_options', key: { quest: 'z', choice: 0, option: 1 }, set: { label: 'Non' } },
      { table: 'quest_rewards', key: { quest: 'z', reward: 0 }, set: { step: 0, kind: 'ap', quantity: 200 } }, { table: 'quest_rewards', key: { quest: 'z', reward: 1 }, set: { choice: 0, option: 0, kind: 'ap', quantity: 300 } }]);
    const { db, base, Q } = await open('z');
    expect(M.start(Q).outs.map((o: any) => o.to)).toEqual(['', '']);
    M.start(Q).outs[0].to = Q.nodes[1].id;
    M.start(Q).outs[1].to = 'stay';
    const saved = await save(db, base, Q);
    expect(paths(saved.Q)).toEqual([{ names: [], steps: 1, needs: [], gains: [[500, 'ap']] }]);
    expect(await row('quest_options', 'quest = ? AND option = 1', 'z')).toMatchObject({ outcome: 'stay' });
  });

  it('reads a quiz: a wrong answer asks again', async () => {
    await ok([{ table: 'quests', key: { id: 'k' }, set: { name: 'Quiz' } }, step('k', 0, { text: 'Répondre.' }), step('k', 3, { text: 'Revenir.' }),
      { table: 'quest_choices', key: { quest: 'k', choice: 0 }, set: { kind: 'quiz', step: 0 } },
      { table: 'quest_options', key: { quest: 'k', choice: 0, option: 0 }, set: { label: 'Faux', correct: false } }, { table: 'quest_options', key: { quest: 'k', choice: 0, option: 1 }, set: { label: 'Vrai', correct: true } }]);
    const { db, base, Q } = await open('k');
    expect(M.changes(db, base, Q).ops).toEqual([]);
    expect(Q.nodes[1].outs.map((o: any) => o.to)).toEqual(['stay', Q.nodes[2].id]);
  });

  it('keeps step numbers when a step is inserted, moved, sent back or deleted', async () => {
    await ok([{ table: 'quests', key: { id: 's' }, set: { name: 'Suite' } }, step('s', 2, { text: 'A' }), step('s', 5, { text: 'B' }), step('s', 6, { text: 'C' })]);
    let s: any = await open('s');
    const added = M.newStep(s.Q);
    added.text = 'A bis';
    M.insertStep(s.Q, s.Q.nodes[1].outs[0].id, added);
    s = await save(s.db, s.base, s.Q);
    const order = (Q: any) => M.reading(Q).list.slice(1).map((x: any) => [x.step, x.text]);
    expect(order(s.Q)).toEqual([[2, 'A'], [7, 'A bis'], [5, 'B'], [6, 'C']]);
    const c = s.Q.nodes.find((x: any) => x.text === 'C');
    M.removeStep(s.Q, c);
    M.insertStep(s.Q, M.start(s.Q).outs[0].id, c);
    s = await save(s.db, s.base, s.Q);
    expect(order(s.Q)).toEqual([[6, 'C'], [2, 'A'], [7, 'A bis'], [5, 'B']]);
    const b = s.Q.nodes.find((x: any) => x.text === 'B');
    const again = M.ask(b);
    again.label = 'Encore';
    again.to = s.Q.nodes.find((x: any) => x.text === 'A').id;
    b.outs[1].label = 'Assez';
    b.outs[1].to = 'end';
    s = await save(s.db, s.base, s.Q);
    expect(paths(s.Q)).toHaveLength(1);
    M.removeStep(s.Q, s.Q.nodes.find((x: any) => x.text === 'A bis'));
    s = await save(s.db, s.base, s.Q);
    expect(order(s.Q)).toEqual([[6, 'C'], [2, 'A'], [5, 'B']]);
    const back = M.newStep(s.Q);
    back.text = 'D';
    M.insertStep(s.Q, M.start(s.Q).outs[0].id, back);
    s = await save(s.db, s.base, s.Q);
    expect(order(s.Q)[0]).toEqual([8, 'D']);
  });

  it('joins the steps two guards tell, so that the import no longer brings them back', async () => {
    await ok([npc('questNpc:1', 'Nicen'), npc('questNpc:2', 'Beorthvell'), { table: 'quests', key: { id: 'm' }, set: { name: 'Portes' } }, { table: 'quest_givers', key: { quest: 'm', npc: 'questNpc:1' } },
      step('m', 0, { text: 'Répondre à Nicen.', npc: 'questNpc:1' }), step('m', 4, { text: 'Répondre à Beorthvell.' }),
      ...['Bonjour, je suis Nicen.', 'Bonjour, je suis Beorthvell.'].map((text, i) => ({ table: 'dialogs', key: { npc: `questNpc:${i + 1}`, dialog: { text } } })),
      { table: 'dialog_places', key: { npc: 'questNpc:1', dialog: { text: 'Bonjour, je suis Nicen.' }, quest: 'm' }, set: { step: 0 } }]);
    const { db, base, Q } = await open('m');
    const [same] = M.sameTold(db, Q);
    expect(same).toMatchObject({ keep: Q.nodes[1].id, drop: Q.nodes[2].id, name: 'Beorthvell' });
    M.mergeSteps(db, Q, same.keep, same.drop, same.name);
    const role = M.roleOf(Q, Q.nodes[1].role);
    const [talk] = M.sameDialogs(db, Q, role, 'questNpc:2');
    M.node(Q, talk.x).says.push({ id: M.uid(), npc: 'questNpc:2', dialog: talk.dialog, text: talk.text });
    const s = await save(db, base, Q);
    expect(s.Q.nodes).toHaveLength(2);
    expect(M.textWith(s.db, s.Q, s.Q.nodes[1], 'questNpc:2')).toEqual({ text: 'Répondre à Beorthvell.', seen: true });
    expect(s.db.rows('quest_givers').filter((r: any) => !r.deleted).map((r: any) => r.npc).sort()).toEqual(['questNpc:1', 'questNpc:2']);
    expect(await row('quest_steps', 'quest = ? AND step = 0', 'm')).toMatchObject({ npc: 'questNpc:1', text: 'Répondre à Nicen.' });
    await imported([step('m', 4, { text: 'Répondre à Beorthvell.' })]);
    expect(await row('quest_steps', 'quest = ? AND step = 4', 'm')).toMatchObject({ deleted: 1 });
    expect(await row('quest_steps', 'quest = ? AND step = 0', 'm')).toMatchObject({ text: 'Répondre à Nicen.' });
  });

  it('lists an NPC to confirm without making it a giver, and changes the name in the text only on request', async () => {
    await ok([npc('questNpc:1', 'Nicen'), npc('questNpc:3', 'Leofnald'), { table: 'quests', key: { id: 'g' }, set: { name: 'Garde' } }, { table: 'quest_givers', key: { quest: 'g', npc: 'questNpc:1' } }, step('g', 0, { text: 'Voir Nicen.', npc: 'questNpc:1' })]);
    let s: any = await open('g');
    M.roleOf(s.Q, M.start(s.Q).role).npcs.push({ id: 'l', npc: 'questNpc:3', seen: null, faction: null });
    s = await save(s.db, s.base, s.Q);
    expect(s.db.rows('quest_givers')).toHaveLength(1);
    expect(M.issues(s.db, s.Q).map((i: any) => i[1])).toEqual(['Leofnald (Nicen) : à confirmer']);
    expect(M.textWith(s.db, s.Q, s.Q.nodes[1], 'questNpc:3')).toEqual({ text: 'Voir Leofnald.', seen: false });
    s.Q.nodes[1].fixed = true;
    s = await save(s.db, s.base, s.Q);
    expect(M.textWith(s.db, s.Q, s.Q.nodes[1], 'questNpc:3')).toEqual({ text: 'Voir Nicen.', seen: true });
    expect(await row('quest_steps', 'quest = ?', 'g')).toMatchObject({ text: 'Voir Nicen.' });
  });

  it('links existing dialogues to a step, and moves one already placed in the quest', async () => {
    const text = 'Tiens.\n\nVous recevez 2 500 points d’expérience.\nVous recevez Pierre précieuse x1. Vous recevez une médaille.';
    await ok([npc('questNpc:1', 'Lynus'), npc('questNpc:9', 'Alice'), { table: 'items', key: { id: 'pierre' }, set: { name: 'Pierre précieuse' } }, { table: 'quests', key: { id: 'd' }, set: { name: 'Collection' } },
      { table: 'quest_givers', key: { quest: 'd', npc: 'questNpc:1' } }, step('d', 0, { text: 'A' }), step('d', 1, { text: 'B' }),
      { table: 'dialogs', key: { npc: 'questNpc:1', dialog: { text } } }, { table: 'dialogs', key: { npc: 'questNpc:9', dialog: { text: 'Bonjour.' } } },
      { table: 'dialog_places', key: { npc: 'questNpc:9', dialog: { text: 'Bonjour.' }, quest: 'd' }, set: { step: 0 } }]);
    let s: any = await open('d');
    const b = s.Q.nodes[2];
    M.linkDialogs(s.Q, b, s.db.rows('dialogs'));
    expect(s.Q.nodes[1].says).toEqual([]);
    const gains = M.missingGains(s.db, b, text);
    expect(gains).toEqual([{ kind: 'xp', target: null, quantity: 2500 }, { kind: 'item', target: 'pierre', quantity: 1 }]);
    for (const g of gains) item(b, 'gains', g);
    expect(M.missingGains(s.db, b, text)).toEqual([]);
    s = await save(s.db, s.base, s.Q);
    expect(s.db.rows('dialog_places').filter((p: any) => !p.deleted).map((p: any) => [p.npc, p.step]).sort()).toEqual([['questNpc:1', 1], ['questNpc:9', 1]]);
    M.linkDialogs(s.Q, M.start(s.Q), s.db.rows('dialogs').filter((d: any) => d.npc === 'questNpc:9'));
    s = await save(s.db, s.base, s.Q);
    expect(await row('dialog_places', 'npc = ?', 'questNpc:9')).toMatchObject({ step: null, deleted: 0 });
  });

  it('is marked fully mapped by hand only', async () => {
    await ok([{ table: 'quests', key: { id: 'w' }, set: { name: 'Charité' } }]);
    const mark = [{ table: 'quests', key: { id: 'w' }, set: { mapped: true } }];
    const refused = { status: 400, body: { field: 'mapped' } };
    expect(await write(tool.token, mark, 'aika')).toMatchObject(refused);
    expect(await write(root, mark, 'aika')).toMatchObject(refused);
    expect(await call('POST', '/v1/changes', { token: root, body: { source: 'admin', import: true, ops: [{ ...mark[0], set: { mapped: true, seen_at: T0 } }] } })).toMatchObject(refused);
    let s: any = await open('w');
    expect(s.Q.mapped).toBeNull();
    s.Q.mapped = 1;
    s = await save(s.db, s.base, s.Q);
    expect(await row('quests', 'id = ?', 'w')).toMatchObject({ mapped: 1 });
    await imported([{ table: 'quests', key: { id: 'w' }, set: { name: 'Charité contre Légende' } }, step('w', 0, { text: 'Encore une étape.' })]);
    expect(await row('quests', 'id = ?', 'w')).toMatchObject({ mapped: 1 });
    s = await open('w');
    s.Q.mapped = null;
    await save(s.db, s.base, s.Q);
    expect(await row('quests', 'id = ?', 'w')).toMatchObject({ mapped: null });
  });
});
