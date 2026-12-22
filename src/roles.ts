import type { Caller, Env } from './auth';
import { prepare, type Prepared, type Row, type Value } from './write';

/** A text without the names of a role's NPCs, to compare what each of them says. */
export const withoutNames = (text: string, names: string[]) =>
  [...names].sort((a, b) => b.length - a.length).reduce((t, n) => t.replaceAll(n, '@'), text).replace(/\s+/g, ' ').trim();

/**
 * A step a tool reports with the text of a known one, but for the NPC's name, is that step told by another NPC of its
 * role: its text goes to quest_step_texts, and its number is noted in same_as so that later writes follow.
 */
export async function sameSteps(env: Env, caller: Caller, ops: Prepared[], now: string): Promise<{ ops: Prepared[]; moved: [string, string][] }> {
  const told = (p: Prepared) => p.name === 'quest_steps' && typeof p.set.get('text') === 'string';
  const quests = JSON.stringify([...new Set(ops.filter(told).map((p) => p.key[0]))]);
  if (quests === '[]') return { ops, moved: [] };
  const [roleRows, stepRows] = await env.DB.batch<Row>([
    env.DB.prepare(`SELECT r.quest, r.role, r.npc, r.seen, n.name FROM quest_role_npcs r JOIN npcs n ON n.id = r.npc
      WHERE r.quest IN (SELECT value FROM json_each(?)) AND r.deleted = 0 AND r.seen IS NOT 0`).bind(quests),
    env.DB.prepare('SELECT * FROM quest_steps WHERE quest IN (SELECT value FROM json_each(?)) AND deleted = 0').bind(quests),
  ]);
  if (!roleRows.results.length) return { ops, moved: [] };
  const out: Prepared[] = [];
  const moved: [string, string][] = [];
  for (const p of ops) {
    if (!told(p)) {
      out.push(p);
      continue;
    }
    const [quest, number] = p.key;
    const text = p.set.get('text') as string;
    const steps = stepRows.results.filter((s) => s.quest === quest);
    const own = steps.find((s) => s.step === number);
    let match: { step: Row; npc: Row } | undefined;
    for (const step of own ? [own] : steps) {
      if (typeof step.text !== 'string' || step.text === text || step.role === null || step.fixed_name === 1) continue;
      const role = roleRows.results.filter((r) => r.quest === quest && r.role === step.role);
      const names = role.map((r) => r.name as string);
      const npc = role.find((r) => r.npc === p.set.get('npc')) ?? role.filter((r) => text.includes(r.name as string))
        .sort((a, b) => (b.name as string).length - (a.name as string).length)[0];
      if (npc && npc.npc !== step.npc && withoutNames(step.text, names) === withoutNames(text, names)) {
        match = { step, npc };
        break;
      }
    }
    if (!match) {
      out.push(p);
      continue;
    }
    const { step, npc } = match;
    const add = (table: string, key: Record<string, Value>, set: Record<string, unknown>) =>
      out.push(prepare({ table, key, set }, p.i, caller, now));
    const seen = p.seenAt === null ? {} : { seen_at: p.seenAt };
    if (npc.seen === null) add('quest_role_npcs', { quest, role: step.role, npc: npc.npc }, { seen: true, ...seen });
    add('quest_step_texts', { quest, step: step.step, npc: npc.npc }, { text, ...seen });
    if (!own) {
      moved.push([`quest_steps|${p.keyJson}`, JSON.stringify([quest, step.step])]);
      add('same_as', { row_table: 'quest_steps', row_key: p.keyJson, other_key: JSON.stringify([quest, step.step]) }, { verdict: 'same' });
    }
    // The step keeps its own text, NPC and place in the quest.
    for (const f of ['text', 'npc', 'position', 'outcome', 'next_step']) p.set.delete(f);
    if (p.set.size) out.push(p);
  }
  return { ops: out, moved };
}
