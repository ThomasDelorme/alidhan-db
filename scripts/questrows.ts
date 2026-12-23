// Gives the quest rows of an import the numbers their content already has in the database: a choice or a reward the
// tool finds later must not shift the others onto rows a person arranged.
type Fields = Record<string, any>;
export interface Op { table: string; key: Fields; set: Fields }
type Tables = Record<string, Fields[] | undefined>;

const CHOICE_OF: Record<string, string> = {
  quest_choices: 'key', quest_options: 'key', quest_steps: 'set', quest_step_needs: 'set', quest_rewards: 'set', dialog_options: 'set',
};
const REWARD_KEYS = [
  ['kind', 'target', 'step', 'class', 'choice', 'option', 'quantity'], ['kind', 'target', 'step', 'class', 'quantity'],
  ['kind', 'target', 'step', 'class'], ['kind', 'target', 'class'],
];
const TARGETS: Record<string, string> = { item: 'items', skill: 'skills', quest: 'quests', map: 'maps' };

/**
 * `live`: the database's rows, with the deleted `quest_rewards`, `quest_choices` and `quest_options`.
 * `giverOf`: the NPC whose dialogue gives a reward op. `moved`: the key a row goes to.
 */
export function numberQuestRows(ops: Op[], live: Tables, source: string, giverOf: (op: Op) => string | undefined, moved: (table: string, id: string) => string): Op[] {
  const of = (list: Fields[] | undefined, quest: unknown) => (list ?? []).filter((r) => r.quest === quest);
  const out: Op[] = ops.map((o) => ({ ...o, key: { ...o.key }, set: { ...o.set } }));

  // What the tool last reported for a corrected field: its reward is recognised by it.
  const reports = new Map<string, any>();
  for (const g of [...(live.game_values ?? [])].sort((a, b) => a.seq - b.seq)) {
    if (g.row_table !== 'quest_rewards' || g.source !== source || g.deleted || g.value == null || g.value.startsWith('#')) continue;
    const [quest, reward] = JSON.parse(g.row_key);
    reports.set(`${moved('quests', quest)}|${reward}|${g.field}`, JSON.parse(g.value));
  }

  for (const quest of new Set(out.filter((o) => 'quest' in o.key || 'quest' in o.set).map((o) => o.key.quest ?? o.set.quest))) {
    const mine = out.filter((o) => (o.key.quest ?? o.set.quest) === quest);

    // Choices: the same one shares an answer.
    const liveChoices = of(live.quest_choices, quest);
    const labels = (choice: number) => new Set(of(live.quest_options, quest).filter((o) => o.choice === choice).map((o) => o.label));
    const wanted = mine.filter((o) => o.table === 'quest_choices').map((o) => o.key.choice as number);
    const number = new Map<number, number>();
    const taken = new Set<number>();
    const take = (from: number, to: number) => { number.set(from, to); taken.add(to); };
    for (const c of wanted) {
      const said = mine.filter((o) => o.table === 'quest_options' && o.key.choice === c).map((o) => o.set.label);
      const same = liveChoices.filter((r) => !taken.has(r.choice) && said.some((l) => labels(r.choice).has(l)));
      const found = same.find((r) => r.choice === c) ?? same[0];
      if (found) take(c, found.choice);
    }
    for (const o of mine) {
      if (o.table !== 'quest_choices' || number.has(o.key.choice)) continue;
      const r = liveChoices.find((x) => x.choice === o.key.choice && !taken.has(x.choice) && (x.step ?? null) === (o.set.step ?? null));
      if (r && !of(live.quest_options, quest).some((p) => p.choice === r.choice && p.npc)) take(o.key.choice, r.choice);
    }
    const nextChoice = () => Math.max(-1, ...wanted, ...liveChoices.map((r) => r.choice), ...taken) + 1;
    for (const c of wanted) if (!number.has(c)) take(c, taken.has(c) || liveChoices.some((r) => r.choice === c) ? nextChoice() : c);
    for (const o of mine) {
      const at = CHOICE_OF[o.table] as 'key' | 'set' | undefined;
      if (at && o[at].choice != null) o[at].choice = number.get(o[at].choice) ?? o[at].choice;
    }

    // A reward given by an NPC that is an option of the step comes with that option.
    const stepOf = new Map(liveChoices.filter((c) => !c.deleted).map((c) => [c.choice, c.step ?? null]));
    const npcOptions = of(live.quest_options, quest).filter((o) => o.npc && !o.deleted && stepOf.has(o.choice));
    const rewards = mine.filter((o) => o.table === 'quest_rewards');
    for (const o of rewards) {
      const npc = giverOf(o);
      const option = npc && o.set.choice == null && npcOptions.find((p) => p.npc === npc && stepOf.get(p.choice) === (o.set.step ?? null));
      if (option) Object.assign(o.set, { choice: option.choice, option: option.option });
    }

    const rows = of(live.quest_rewards, quest).sort((a, b) => (a.deleted ?? 0) - (b.deleted ?? 0)).map((r) => {
      const seen: Fields = { ...r };
      for (const f of ['kind', 'target', 'step', 'class', 'quantity']) if (reports.has(`${quest}|${r.reward}|${f}`)) seen[f] = reports.get(`${quest}|${r.reward}|${f}`);
      if (seen.target && TARGETS[seen.kind]) seen.target = moved(TARGETS[seen.kind], seen.target);
      return seen;
    });
    const free = new Set(rows);
    const numbered = new Map<Op, number>();
    const otherOption = (o: Op, r: Fields) => o.set.option != null && r.option != null && (o.set.choice !== r.choice || o.set.option !== r.option);
    const claim = (o: Op, r: Fields) => { free.delete(r); numbered.set(o, r.reward); };
    for (const keys of REWARD_KEYS) for (const o of rewards) {
      if (numbered.has(o)) continue;
      const same = [...free].filter((r) => !otherOption(o, r) && keys.every((k) => (r[k] ?? null) === (o.set[k] ?? null)));
      const found = same.find((r) => r.reward === o.key.reward) ?? same[0];
      if (found) claim(o, found);
    }
    // Still the tool's row at that number: its content changed, or a correction the tool has not reported on yet.
    for (const o of rewards) {
      if (numbered.has(o)) continue;
      const r = [...free].find((x) => x.reward === o.key.reward);
      if (r && !otherOption(o, r) && (r.step ?? null) === (o.set.step ?? null) && r.kind === o.set.kind) claim(o, r);
    }
    const used = new Set([...rows.map((r) => r.reward), ...numbered.values()]);
    for (const o of rewards) {
      if (numbered.has(o)) continue;
      const n = used.has(o.key.reward) ? Math.max(...used, ...rewards.map((r) => r.key.reward)) + 1 : o.key.reward;
      used.add(n);
      numbered.set(o, n);
    }
    for (const [o, n] of numbered) o.key.reward = n;
  }
  return out;
}
