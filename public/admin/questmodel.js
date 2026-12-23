// Une quête en graphe : lue depuis les tables, vérifiée, puis rendue en modifications. Sans affichage.
// `db.rows(table)` donne toutes les lignes, supprimées comprises.
// Un bloc a des sorties (`outs`) ; `to` : l'id d'un bloc, 'end', 'stay' (rien ne change) ou '' (pas encore vu).

let n = 0;
export const uid = () => `n${++n}`;
export const copy = (x) => JSON.parse(JSON.stringify(x));
const KEYS = {
  quests: ['id'], quest_roles: ['quest', 'role'], quest_role_npcs: ['quest', 'role', 'npc'], quest_givers: ['quest', 'npc'],
  quest_steps: ['quest', 'step'], quest_step_npcs: ['quest', 'step', 'npc'], quest_step_texts: ['quest', 'step', 'npc'],
  quest_step_needs: ['quest', 'step', 'need'], quest_choices: ['quest', 'choice'], quest_options: ['quest', 'choice', 'option'],
  quest_option_needs: ['quest', 'choice', 'option', 'need'], quest_rewards: ['quest', 'reward'], dialogs: ['npc', 'dialog'],
  dialog_places: ['npc', 'dialog', 'quest'], dialog_options: ['npc', 'dialog', 'option_id'],
};
const BOOLS = new Set(['gives', 'seen', 'fixed_name', 'correct', 'quest_item', 'mapped', 'deleted']);
const keyOf = (table, r) => JSON.stringify((KEYS[table] ?? ['id']).map((k) => r[k]));
const live = (db, table) => db.rows(table).filter((r) => !r.deleted);
const find = (db, table, key) => (db.get ? db.get(table, key) : db.rows(table).find((r) => keyOf(table, r) === JSON.stringify(key)));

export const node = (Q, id) => Q.nodes.find((x) => x.id === id);
export const start = (Q) => Q.nodes[0];
export const ownerOf = (Q, out) => Q.nodes.find((x) => x.outs.some((o) => o.id === out));
export const goes = (o) => o.to !== '' && o.to !== 'stay';
export const newOut = (to, label = '') => ({ id: uid(), option: null, label, npc: null, to, needs: [], gains: [], says: [] });
export const newStep = (Q, to = 'end') => ({
  id: uid(), t: 'step', step: null, text: '', fixed: false, role: start(Q).role, also: [], needs: [], gains: [], says: [], texts: [], checks: [],
  choice: null, kind: null, question: null, ask: false, outs: [newOut(to)],
});

// ── Où mènent les lignes ──
const byOrder = (a, b) => (a.position ?? a.step) - (b.position ?? b.step) || a.step - b.step;
const following = (s, sorted) => {
  const i = s ? sorted.indexOf(s) : -1;
  const next = sorted.slice(i + 1).find((x) => x.option == null || (s && x.choice === s.choice && x.option === s.option));
  return next ? next.step : 'end';
};
const stepDest = (s, sorted) => (s.outcome === 'end' ? 'end' : sorted.some((x) => x.step === s.next_step) ? s.next_step : following(s, sorted));
function optionDest(o, c, s, sorted) {
  if (o.outcome === 'end' || o.outcome === 'stay') return o.outcome;
  if (sorted.some((x) => x.step === o.next_step)) return o.next_step;
  if (o.outcome === 'next') return following(s, sorted);
  if (o.correct === 0) return 'stay';
  const own = sorted.find((x) => x.option != null && x.choice === c.choice && x.option === o.option);
  if (own) return own.step;
  return o.correct === 1 || c.kind !== 'path' ? following(s, sorted) : '';
}

// ── Lecture ──
/** `{ base, Q }` : la quête, et ce qui en a été lu (`base`), pour ne supprimer que ce qui y était. */
export function load(db, quest) {
  const base = { managed: {}, checks: [], links: [] };
  const of = (t) => live(db, t).filter((r) => r.quest === quest);
  const took = (table, r) => { (base.managed[table] ??= []).push(keyOf(table, r)); return r; };
  const row = quest == null ? null : find(db, 'quests', [quest]);
  const Q = { id: row ? row.id : null, name: row?.name ?? '', level: row?.min_level ?? null, mapped: row?.mapped ?? null, roles: [], nodes: [], merged: [], creates: [] };
  const npcs = new Map(live(db, 'npcs').map((x) => [x.id, x]));

  for (const r of of('quest_roles').sort((a, b) => a.role - b.role)) {
    Q.roles.push({ id: uid(), role: r.role, name: r.name ?? '', gives: r.gives === 1, npcs: of('quest_role_npcs').filter((x) => x.role === r.role)
      .map((x) => ({ id: uid(), npc: took('quest_role_npcs', x).npc, seen: x.seen, faction: x.faction })) });
    took('quest_roles', r);
  }
  const role = (list, gives) => {
    let r = Q.roles.find((x) => (gives ? x.gives : true) && list.every((i) => x.npcs.some((y) => y.npc === i && y.seen !== 0)));
    if (!r) {
      const name = npcs.get(list[0])?.name ?? list[0];
      const same = Q.roles.filter((x) => x.name === name).length;
      r = { id: uid(), role: null, name: same ? `${name} (${same + 1})` : name, gives, npcs: list.map((npc) => ({ id: uid(), npc, seen: 1, faction: null })) };
      Q.roles.push(r);
    }
    return r.id;
  };
  const givers = of('quest_givers').map((r) => took('quest_givers', r).npc);
  const giver = Q.roles.find((r) => r.gives)?.id ?? (givers.length ? role(givers, true) : '');

  const steps = of('quest_steps').sort(byOrder);
  const choices = of('quest_choices').sort((a, b) => a.choice - b.choice);
  const options = of('quest_options').sort((a, b) => a.option - b.option);
  const needs = of('quest_step_needs').sort((a, b) => a.need - b.need);
  const optionNeeds = of('quest_option_needs').sort((a, b) => a.need - b.need);
  const rewards = of('quest_rewards').sort((a, b) => a.reward - b.reward);
  const places = of('dialog_places');
  const need = (table) => (r) => { took(table, r); return { id: uid(), n: r.need, old: table === 'quest_step_needs', kind: r.kind, target: r.target, quantity: r.quantity, class: r.class }; };
  const gain = (r) => { took('quest_rewards', r); return { id: uid(), n: r.reward, kind: r.kind, target: r.target, quantity: r.quantity, class: r.class, faction: r.faction, pool: r.pool, variant: r.variant, quest_item: r.quest_item }; };
  const at = (r, s) => (r.step ?? null) === (s ? s.step : null);
  const ids = new Map(steps.map((s) => [s.step, uid()]));
  const to = (d) => ids.get(d) ?? d;

  const build = (s) => {
    const checks = [];
    const check = (table, r) => { if (r.to_check) checks.push({ id: uid(), table, key: keyOf(table, r), why: r.to_check }); return r; };
    const x = {
      id: s ? ids.get(s.step) : uid(), t: s ? 'step' : 'start', step: s ? took('quest_steps', check('quest_steps', s)).step : null, text: s?.text ?? '',
      fixed: s?.fixed_name === 1, role: giver, also: [], checks,
      needs: s ? needs.filter((r) => r.step === s.step && r.option == null).map((r) => need('quest_step_needs')(check('quest_step_needs', r))) : [],
      gains: rewards.filter((r) => at(r, s) && r.choice == null).map((r) => gain(check('quest_rewards', r))),
      says: places.filter((p) => at(p, s)).map((p) => [p, find(db, 'dialogs', [p.npc, p.dialog])]).filter(([, d]) => d && !d.deleted).map(([p, d]) => {
        took('dialog_places', check('dialog_places', p));
        check('dialogs', d);
        return { id: uid(), npc: p.npc, dialog: p.dialog, text: d.text };
      }),
      texts: s ? of('quest_step_texts').filter((r) => r.step === s.step).map((r) => ({ id: uid(), npc: took('quest_step_texts', r).npc, text: r.text })) : [],
      choice: null, kind: null, question: null, ask: false, outs: [],
    };
    if (s) {
      const extra = of('quest_step_npcs').filter((r) => r.step === s.step).map((r) => took('quest_step_npcs', r).npc);
      const held = Q.roles.find((r) => s.role !== null && r.role === s.role);
      const lead = s.npc ?? extra[0];
      const person = (i) => npcs.get(i)?.person ?? i;
      const same = extra.filter((i) => i !== lead && person(i) === person(lead));
      x.role = held ? held.id : lead ? role([lead, ...same], false) : '';
      const inRole = new Set(Q.roles.find((r) => r.id === x.role)?.npcs.map((y) => y.npc));
      x.also = extra.filter((i) => !inRole.has(i));
    }
    const c = choices.find((r) => at(r, s));
    if (c) {
      took('quest_choices', c);
      Object.assign(x, { choice: c.choice, kind: c.kind, question: c.question, ask: true });
      const mine = (o) => (r) => r.choice === c.choice && r.option === o.option;
      x.outs = options.filter((o) => o.choice === c.choice).map((o) => {
        took('quest_options', check('quest_options', o));
        const replies = live(db, 'dialog_options').filter((r) => r.quest === quest && r.choice === c.choice && r.quest_option === o.option);
        replies.forEach((r) => base.links.push(keyOf('dialog_options', r)));
        return {
          id: uid(), option: o.option, label: o.label, npc: o.npc ?? null, to: to(optionDest(o, c, s, steps)),
          needs: [...needs.filter(mine(o)).map(need('quest_step_needs')), ...optionNeeds.filter(mine(o)).map(need('quest_option_needs'))],
          gains: rewards.filter(mine(o)).map((r) => gain(check('quest_rewards', r))),
          says: replies.map((r) => reaction(db, r)),
        };
      });
    } else x.outs = [newOut(to(s ? stepDest(s, steps) : following(null, steps)))];
    Q.nodes.push(x);
  };
  [null, ...steps].forEach(build);
  // Une réponse relevée sans être reliée à la quête se reconnaît à son texte.
  for (const x of Q.nodes) for (const s of repliesSeen(db, Q, x, true)) {
    const o = x.outs.find((y) => x.ask && y.label === s.label && !y.says.some((z) => z.npc === s.npc));
    if (o) o.says.push(reaction(db, s));
  }
  for (const r of Q.roles) r.was = r.role === null ? null : JSON.stringify([r.name, r.gives]);
  for (const r of Q.roles) r.held = JSON.stringify(r.npcs.map((x) => [x.npc, x.seen, x.faction]));
  for (const x of Q.nodes) {
    x.roleWas = x.role;
    x.alsoWas = x.also.join();
    base.checks.push(...x.checks);
  }
  return { base, Q };
}
const reaction = (db, r) => {
  const d = r.next && find(db, 'dialogs', [r.npc, r.next]);
  return { id: uid(), npc: r.npc, from: r.dialog, option_id: r.option_id, dialog: d && !d.deleted ? r.next : null, text: d && !d.deleted ? d.text : '' };
};

/** Les réponses vues dans le jeu à ce moment de la quête, pas encore reliées à un choix. */
export function repliesSeen(db, Q, x, all = false) {
  const here = new Set(x.says.map((s) => `${s.npc}|${s.dialog}`));
  if (!here.size) return [];
  const free = live(db, 'dialog_options').filter((o) => o.quest == null);
  const lines = new Set(free.filter((o) => here.has(`${o.npc}|${o.dialog}`) || (o.next && here.has(`${o.npc}|${o.next}`))).map((o) => `${o.npc}|${o.dialog}`));
  return free.filter((o) => lines.has(`${o.npc}|${o.dialog}`) && (all || !x.ask || !x.outs.some((y) => y.label === o.label)));
}

// ── Rôles ──
export const roleOf = (Q, id) => Q.roles.find((r) => r.id === id);
export const holders = (r) => (r ? r.npcs.filter((x) => x.seen !== 0) : []);
const factionOf = (db, x) => x.faction ?? find(db, 'maps', [find(db, 'npcs', [x.npc])?.map])?.faction ?? null;
/** Le PNJ du rôle pour cette version de la quête (celle d'un PNJ qui la donne). */
export function speaker(db, Q, roleId, version) {
  const list = holders(roleOf(Q, roleId)).filter((x) => x.seen === 1);
  const given = holders(roleOf(Q, start(Q).role)).find((x) => x.npc === version);
  return (list.find((x) => x.npc === version) ?? (given && list.find((x) => factionOf(db, x) && factionOf(db, x) === factionOf(db, given))) ?? list[0])?.npc ?? null;
}
const nameOf = (db, npc) => find(db, 'npcs', [npc])?.name ?? npc;
export const withoutNames = (text, names) => [...names].sort((a, b) => b.length - a.length).reduce((t, x) => t.replaceAll(x, '@'), text ?? '').replace(/\s+/g, ' ').trim();
const roleNames = (db, Q, x) => [...new Set(holders(roleOf(Q, x.role)).map((y) => nameOf(db, y.npc)))];
/** Le nom de PNJ que le texte de l'étape porte et qui change avec le PNJ, s'il y en a un. */
export function changingName(db, Q, x) {
  const names = roleNames(db, Q, x);
  return names.length < 2 ? null : names.sort((a, b) => b.length - a.length).find((name) => x.text.includes(name)) ?? null;
}
/** Le texte de l'étape avec ce PNJ ; `seen` : relevé tel quel dans le jeu avec lui. */
export function textWith(db, Q, x, npc) {
  const own = x.texts.find((t) => t.npc === npc);
  if (own) return { text: own.text, seen: true };
  const name = x.fixed ? null : changingName(db, Q, x);
  const mine = npc && nameOf(db, npc);
  return name && mine && name !== mine ? { text: x.text.replaceAll(name, mine), seen: false } : { text: x.text, seen: true };
}
/** Les dialogues de ce PNJ, encore sans place, qu'un autre PNJ du rôle dit déjà dans la quête (au nom près). */
export function sameDialogs(db, Q, role, npc) {
  const names = [...new Set(holders(role).map((y) => nameOf(db, y.npc)))];
  const mine = live(db, 'dialogs').filter((d) => d.npc === npc && !Q.nodes.some((x) => x.says.some((s) => s.npc === npc && s.dialog === d.dialog)));
  return Q.nodes.filter((x) => x.role === role.id).flatMap((x) => {
    const said = new Set(x.says.filter((s) => s.npc !== npc).map((s) => withoutNames(s.text, names).replace(/\s/g, '')));
    return mine.filter((d) => said.has(withoutNames(d.text, names).replace(/\s/g, ''))).map((d) => ({ x: x.id, dialog: d.dialog, text: d.text }));
  });
}

// ── Lier un dialogue ──
/** Lie des dialogues existants à un bloc. Un dialogue n'a qu'une place par quête : il quitte l'autre bloc. */
export function linkDialogs(Q, x, list) {
  for (const { npc, dialog, text } of list) {
    if (x.says.some((s) => s.npc === npc && s.dialog === dialog)) continue;
    let say = { id: uid(), npc, dialog, text };
    for (const y of Q.nodes) {
      const i = y.says.findIndex((s) => s.npc === npc && s.dialog === dialog);
      if (i >= 0) [say] = y.says.splice(i, 1);
    }
    x.says.push(say);
  }
}
const plainName = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim();
const singular = (s) => s.replace(/s\b/g, '');
const UNITS = [[/^points? d'experience$/, 'xp'], [/^pieces? d'or$/, 'gold'], [/^points? d'honneur$/, 'honor'], [/^pm$/, 'mp'], [/^pa$/, 'ap']];
/** Les gains que le texte d'un dialogue annonce (« Vous recevez Lettre pour Glator x1. ») ; un nom inconnu est ignoré. */
export function gainsIn(db, text) {
  const out = [];
  for (const [, said] of text.matchAll(/Vous (?:recevez|gagnez|obtenez) ([^.!\n]+)/gi)) {
    for (const part of said.split(/ et (?=\d)/)) {
      const after = part.match(/^(.*) x(\d+)$/);
      const before = part.match(/^(\d[\d\s]*)\s(.*)$/);
      const quantity = after ? Number(after[2]) : before ? Number(before[1].replace(/\s/g, '')) : null;
      const name = plainName(after ? after[1] : before ? before[2] : part);
      const gain = (kind, target = null) => out.push({ kind, target, quantity });
      const unit = UNITS.find(([re]) => re.test(name));
      if (unit) {
        if (quantity !== null) gain(unit[1]);
        continue;
      }
      const skill = name.startsWith('la competence ') && live(db, 'skills').filter((s) => plainName(s.name) === name.slice(14));
      if (skill) {
        if (skill.length === 1) gain('skill', skill[0].id);
        continue;
      }
      const items = live(db, 'items');
      const exact = items.filter((i) => plainName(i.name) === name);
      const near = exact.length ? exact : items.filter((i) => singular(plainName(i.name)) === singular(name));
      if (near.length === 1) gain('item', near[0].id);
    }
  }
  return out;
}
/** Ceux que le bloc et ses réponses ne donnent pas encore. */
export function missingGains(db, x, text) {
  const has = [x, ...x.outs].flatMap((o) => o.gains);
  return gainsIn(db, text).filter((g) => !has.some((y) => y.kind === g.kind && y.target === g.target && (y.quantity ?? 1) === (g.quantity ?? 1)));
}

// ── Le graphe ──
/** Les blocs dans l'ordre de lecture ; ceux qu'aucun chemin n'atteint à la fin. */
export function reading(Q) {
  const seen = new Set();
  const list = [];
  const visit = (x) => {
    if (seen.has(x.id)) return;
    seen.add(x.id);
    [...x.outs].reverse().forEach((o) => node(Q, o.to) && visit(node(Q, o.to)));
    list.unshift(x);
  };
  visit(start(Q));
  return { list: [...list, ...Q.nodes.filter((x) => !seen.has(x.id))], reached: seen };
}
export function numbers(Q) {
  const m = {};
  reading(Q).list.filter((x) => x.t === 'step').forEach((x, i) => { m[x.id] = i + 1; });
  return m;
}
/** Chaque façon d'arriver au bout : réponses données, coûts, gains. Une réponse qui ne change rien n'en est pas une. */
export function routes(Q) {
  const out = [];
  const visit = (x, r) => {
    if (out.length >= 40) return;
    const here = { steps: r.steps + (x.t === 'step' ? 1 : 0), needs: [...r.needs, ...x.needs], gains: [...r.gains, ...x.gains], ids: [...r.ids, x.id] };
    const open = x.outs.filter(goes);
    for (const o of open) {
      if (here.ids.includes(o.to)) continue;
      const next = {
        steps: here.steps, names: x.ask && open.length > 1 ? [...r.names, o.label || 'Option sans texte'] : r.names,
        needs: [...here.needs, ...o.needs], gains: [...here.gains, ...o.gains], ids: [...here.ids, o.id],
      };
      if (o.to === 'end') out.push(next);
      else visit(node(Q, o.to), next);
    }
  };
  visit(start(Q), { steps: 0, names: [], needs: [], gains: [], ids: [] });
  return out;
}
/** Quantités de même sorte additionnées ; les tirages au sort restent à part. */
export function total(items) {
  const m = new Map();
  for (const g of items) {
    const k = JSON.stringify([g.kind, g.target, g.class, g.faction, g.pool != null ? g.id : null]);
    if (m.has(k)) m.get(k).quantity = (m.get(k).quantity ?? 0) + (g.quantity ?? 0);
    else m.set(k, { ...g });
  }
  return [...m.values()];
}
/** Deux étapes au même texte, au nom du PNJ près : la même, dite par un autre PNJ. */
export function sameTold(db, Q) {
  const names = [...new Set(live(db, 'npcs').map((x) => x.name))].filter((x) => x.length > 2);
  const steps = reading(Q).list.filter((x) => x.t === 'step' && x.text && !x.fixed)
    .map((x) => ({ x, name: names.filter((y) => x.text.includes(y)).sort((a, b) => b.length - a.length)[0] })).filter((s) => s.name);
  const out = [];
  steps.forEach((a, i) => steps.slice(i + 1).forEach((b) => {
    if (a.name !== b.name && !out.some((o) => o.drop === b.x.id) && withoutNames(a.x.text, [a.name]) === withoutNames(b.x.text, [b.name])) out.push({ keep: a.x.id, drop: b.x.id, name: b.name });
  }));
  return out;
}
/** Ce qui manque ou semble faux : `[id du bloc ou de la réponse, texte]`. */
export function issues(db, Q) {
  const out = [];
  const all = reading(Q);
  const nums = numbers(Q);
  if (!Q.name.trim()) out.push(['', 'La quête n’a pas de nom']);
  if (!holders(roleOf(Q, start(Q).role)).some((x) => x.seen === 1)) out.push(['', 'Personne ne donne la quête']);
  for (const r of Q.roles) for (const x of r.npcs) if (x.seen === null) out.push(['', `${nameOf(db, x.npc)} (${r.name || 'rôle sans nom'}) : à confirmer`]);
  if (!routes(Q).length) out.push([start(Q).id, 'Aucun chemin n’arrive à la fin']);
  for (const { keep, drop, name } of sameTold(db, Q)) out.push([drop, `L’étape ${nums[drop]} est l’étape ${nums[keep]} dite par ${name}`, keep]);
  for (const x of all.list) {
    if (!all.reached.has(x.id)) out.push([x.id, `L’étape ${nums[x.id]} n’est jamais atteinte`]);
    if (x.t === 'step' && !x.text) out.push([x.id, `L’étape ${nums[x.id]} n’a pas de texte`]);
    for (const c of x.checks) out.push([x.id, `À vérifier : ${c.why}`]);
    if (!x.ask) continue;
    if (x.outs.length < 2) out.push([x.id, 'Un choix n’a pas deux options']);
    if (x.outs.length && !x.outs.some(goes)) out.push([x.id, 'Aucune option ne fait avancer la quête']);
    for (const o of x.outs) {
      const label = `« ${o.label || 'Option'} »`;
      if (!o.label) out.push([o.id, 'Une option n’a pas de texte']);
      if (o.npc && x.outs.find((p) => p.npc === o.npc) !== o) out.push([o.id, `${label} : ce PNJ est déjà une autre option`]);
      if (o.to === '') out.push([o.id, `${label} : effet pas encore vu`]);
      if (goes(o) && !o.gains.length && !o.needs.length && x.outs.some((p) => p !== o && p.to === o.to && p.gains.length)) out.push([o.id, `${label} ne donne rien, contrairement aux autres`]);
    }
  }
  return out;
}

// ── Modifier ──
export function insertStep(Q, out, x) {
  const o = ownerOf(Q, out).outs.find((y) => y.id === out);
  if (x.ask) x.outs.forEach((y) => { if (goes(y)) y.to = o.to; });
  else x.outs[0].to = o.to;
  o.to = x.id;
  Q.nodes.push(x);
}
export function removeStep(Q, x) {
  const to = x.outs.find(goes)?.to ?? 'end';
  for (const y of Q.nodes) for (const o of y.outs) if (o.to === x.id) o.to = to === x.id ? 'end' : to;
  Q.nodes.splice(Q.nodes.indexOf(x), 1);
}
export function removeOut(Q, id) {
  const x = ownerOf(Q, id);
  const [o] = x.outs.splice(x.outs.findIndex((y) => y.id === id), 1);
  if (x.outs.length) return x;
  x.ask = false;
  x.outs.push(newOut(goes(o) ? o.to : 'end'));
  return x;
}
export function ask(x) {
  if (x.ask) return x.outs[x.outs.push(newOut('')) - 1];
  x.ask = true;
  x.outs = [newOut(x.outs[0].to), newOut('stay')];
  return x.outs[0];
}
/** Une option qui n'est pas une réponse : aller voir un PNJ (ou ouvrir un coffre), faire autre chose. */
export function addOption(x) {
  if (x.ask) return x.outs[x.outs.push(newOut('')) - 1];
  x.ask = true;
  x.outs = [newOut(x.outs[0].to)];
  return x.outs[0];
}
export function setNpc(db, o, npc) {
  if (npc && (!o.label.trim() || (o.npc && o.label === nameOf(db, o.npc)))) o.label = nameOf(db, npc);
  o.npc = npc;
}
/** Ce que disent à cette étape les PNJ qui en sont les options, ou les autres. */
export const optionLines = (x, o) => (o.npc ? x.says.filter((s) => s.npc === o.npc) : []);
export const stepLines = (x) => x.says.filter((s) => !x.ask || !x.outs.some((o) => o.npc === s.npc));
/** Les PNJ qui parlent à cette étape ; ceux d'un même rôle ou d'un même nom comptent pour un. */
export function talkers(db, Q, x) {
  const by = new Map();
  for (const s of x.says) {
    const who = Q.roles.find((r) => r.npcs.length > 1 && holders(r).some((y) => y.npc === s.npc))?.id ?? nameOf(db, s.npc);
    if (!by.has(who)) by.set(who, s.npc);
  }
  return [...by.values()];
}
/** Chaque PNJ qui parle à cette étape devient une option, avec les gains que son dialogue annonce (seul : tous). */
export function toChoice(db, Q, x) {
  const { to } = x.outs[0];
  const npcs = talkers(db, Q, x);
  x.ask = true;
  x.outs = npcs.map((npc) => {
    const o = newOut(to);
    setNpc(db, o, npc);
    const said = optionLines(x, o).flatMap((s) => gainsIn(db, s.text));
    const own = x.gains.filter((g) => npcs.length === 1 || said.some((y) => y.kind === g.kind && y.target === g.target && (y.quantity ?? 1) === (g.quantity ?? 1)));
    o.gains = own;
    x.gains = x.gains.filter((g) => !own.includes(g));
    return o;
  });
  return x.outs[0];
}
/** Copie sans identité : une nouvelle ligne à l'enregistrement. */
export function duplicate(x) {
  const c = copy(x);
  const list = [c, ...c.needs, ...c.gains, ...c.says, ...(c.texts ?? []), ...(c.outs ?? []).flatMap((o) => [o, ...o.needs, ...o.gains])];
  for (const y of list) { y.id = uid(); if ('n' in y) { y.n = null; y.old = false; } }
  if (c.outs) { Object.assign(c, { step: null, choice: null, says: [], checks: [] }); c.outs.forEach((o) => { o.option = null; o.says = []; }); } else Object.assign(c, { option: null, npc: null, says: [] });
  return c;
}
/** Réunit deux étapes dites par deux PNJ : la seconde disparaît, son texte et ses dialogues passent sur la première. */
export function mergeSteps(db, Q, keepId, dropId, name) {
  const keep = node(Q, keepId);
  const drop = node(Q, dropId);
  const said = roleOf(Q, drop.role);
  const ids = said && said.id !== keep.role && holders(said).some((x) => nameOf(db, x.npc) === name)
    ? holders(said).map((x) => x.npc) : live(db, 'npcs').filter((x) => x.name === name).map((x) => x.id);
  if (!keep.role) {
    const own = live(db, 'npcs').filter((x) => keep.text.includes(x.name)).map((x) => x.id);
    const r = { id: uid(), role: null, name: '', gives: false, was: null, held: '', npcs: own.map((npc) => ({ id: uid(), npc, seen: own.length === 1 ? 1 : null, faction: null })) };
    Q.roles.push(r);
    keep.role = r.id;
  }
  const r = roleOf(Q, keep.role);
  for (const npc of ids) {
    const x = r.npcs.find((y) => y.npc === npc);
    if (!x) r.npcs.push({ id: uid(), npc, seen: ids.length === 1 ? 1 : null, faction: null });
    else if (ids.length === 1) x.seen = 1;
    if (!keep.texts.some((t) => t.npc === npc)) keep.texts.push({ id: uid(), npc, text: drop.text });
  }
  keep.says.push(...drop.says);
  if (!keep.needs.length) keep.needs = drop.needs;
  if (!keep.gains.length) keep.gains = drop.gains;
  if (!keep.ask && drop.ask) Object.assign(keep, { ask: true, kind: drop.kind, question: drop.question, choice: drop.choice, outs: drop.outs.map((o) => ({ ...o, to: o.to === keep.id ? 'stay' : o.to })) });
  if (drop.step !== null && keep.step !== null) Q.merged.push({ from: drop.step, to: keep.step });
  removeStep(Q, drop);
}

// ── Enregistrer ──
export const slug = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export function questId(db, name) {
  const taken = new Set(db.rows('quests').map((r) => r.id));
  const s = slug(name) || 'quete';
  for (let i = 1; ; i++) if (!taken.has(i === 1 ? s : `${s}-${i}`)) return i === 1 ? s : `${s}-${i}`;
}

/** Les modifications à envoyer : seulement ce qui diffère de la base. */
export function changes(db, base, Q0) {
  const Q = copy(Q0);
  const quest = Q.id ?? questId(db, Q.name);
  const want = {};
  const put = (table, key, set) => { (want[table] ??= new Map()).set(JSON.stringify(key), set); };
  const next = (table, field, used, where = () => true) => {
    let max = Math.max(-1, ...db.rows(table).filter((r) => r.quest === quest && where(r)).map((r) => r[field]), ...used.filter((v) => v !== null));
    return () => ++max;
  };
  const steps = reading(Q).list.filter((x) => x.t === 'step');
  const nextStep = next('quest_steps', 'step', steps.map((x) => x.step));
  for (const x of steps) x.step ??= nextStep();
  const nextChoice = next('quest_choices', 'choice', Q.nodes.map((x) => x.choice));
  const nextNeed = {};
  const nextReward = next('quest_rewards', 'reward', Q.nodes.flatMap((x) => [...x.gains, ...x.outs.flatMap((o) => o.gains)]).map((g) => g.n));

  put('quests', [quest], { name: Q.name.trim(), min_level: Q.level, mapped: Q.mapped });
  for (const c of Q.creates) if (Q.nodes.some((x) => [x, ...x.outs].some((y) => y.gains.some((g) => g.kind === 'quest' && g.target === c.id)))) put('quests', [c.id], { name: c.name });

  // Rôles : une ligne seulement pour ceux que les donneurs et les PNJ des étapes ne suffisent pas à dire.
  const nextRole = next('quest_roles', 'role', Q.roles.map((r) => r.role));
  const giver = roleOf(Q, start(Q).role);
  const touched = new Set();
  for (const r of Q.roles) {
    const held = JSON.stringify(r.npcs.map((x) => [x.npc, x.seen, x.faction]));
    if (r.held !== held) touched.add(r.id);
    const gives = r === giver;
    if (r.was === null && r.held === held && r.role === null && gives === r.gives) continue;
    if (r.role === null && !r.npcs.length && !r.name) continue;
    r.role ??= nextRole();
    put('quest_roles', [quest, r.role], { name: r.name || null, gives: gives ? 1 : r.role !== null && find(db, 'quest_roles', [quest, r.role])?.gives != null ? 0 : null });
    for (const x of r.npcs) put('quest_role_npcs', [quest, r.role, x.npc], { seen: x.seen, faction: x.faction });
  }
  const yes = (r) => (r ? r.npcs.filter((x) => x.seen === 1).map((x) => x.npc) : []);
  const wasGiven = (base.managed.quest_givers ?? []).map((k) => JSON.parse(k)[1]);
  const givers = giver && (touched.has(giver.id) || start(Q).role !== start(Q).roleWas) ? yes(giver) : giver || !start(Q).roleWas ? wasGiven : [];
  for (const npc of givers) put('quest_givers', [quest, npc], {});

  // L'ordre de lecture n'est écrit que si celui des numéros ne le dit pas.
  const rows = steps.map((x) => {
    const r = find(db, 'quest_steps', [quest, x.step]);
    return { x, step: x.step, position: r?.position ?? null, choice: r?.choice ?? null, option: r?.option ?? null, outcome: r?.outcome ?? null, next_step: r?.next_step ?? null };
  });
  if ([...rows].sort(byOrder).some((r, i) => r !== rows[i])) rows.forEach((r, i) => { r.position = i === r.step ? null : i; });
  if ([...rows].sort(byOrder).some((r, i) => r !== rows[i])) rows.forEach((r, i) => { r.position = i; });
  const stepNo = (to) => node(Q, to)?.step ?? to;
  const lead = (r, to) => {
    if (stepDest(r, rows) === to) return {};
    if (to === 'end') return { outcome: 'end', next_step: null };
    return following(r, rows) === to ? { outcome: null, next_step: null } : { outcome: 'next', next_step: to };
  };

  const items = (x, o) => {
    for (const g of (o ?? x).gains) {
      put('quest_rewards', [quest, g.n ?? nextReward()], {
        step: x.step, choice: o ? x.choice : null, option: o ? o.option : null, kind: g.kind, target: g.target, quantity: g.quantity, class: g.class,
        faction: g.faction, pool: g.pool, variant: g.variant, quest_item: g.quest_item,
      });
    }
    for (const g of (o ?? x).needs) {
      const set = { kind: g.kind, target: g.target, quantity: g.quantity, class: g.class };
      if (o && !g.old) {
        const k = `o${x.choice}-${o.option}`;
        nextNeed[k] ??= next('quest_option_needs', 'need', o.needs.filter((y) => !y.old).map((y) => y.n), (r) => r.choice === x.choice && r.option === o.option);
        put('quest_option_needs', [quest, x.choice, o.option, g.n ?? nextNeed[k]()], set);
      } else {
        nextNeed[x.step] ??= next('quest_step_needs', 'need', x.needs.map((y) => y.n), (r) => r.step === x.step);
        put('quest_step_needs', [quest, x.step, g.n ?? nextNeed[x.step]()], { ...set, choice: o ? x.choice : null, option: o ? o.option : null });
      }
    }
  };
  const extra = [];
  const say = (s, before) => {
    if (s.dialog) {
      if (find(db, 'dialogs', [s.npc, s.dialog])?.text !== s.text && s.text.trim()) extra.push({ table: 'dialogs', key: { npc: s.npc, dialog: s.dialog }, set: { text: s.text } });
      return s.dialog;
    }
    if (!s.text.trim()) return null;
    extra.push({ table: 'dialogs', key: { npc: s.npc, dialog: { text: s.text } }, set: before });
    return { text: s.text };
  };
  const links = new Set();

  for (const x of [start(Q), ...steps]) {
    if (x.t === 'step') {
      const r = rows.find((y) => y.x === x);
      const role = roleOf(Q, x.role);
      const old = find(db, 'quest_steps', [quest, x.step]);
      const moved = x.role !== x.roleWas || touched.has(x.role);
      const list = yes(role);
      const npc = moved ? (list.includes(old?.npc) ? old.npc : list[0] ?? null) : old?.npc ?? null;
      const before = (base.managed.quest_step_npcs ?? []).map((k) => JSON.parse(k)).filter((k) => k[1] === x.step).map((k) => k[2]);
      const others = [...new Set([...(moved ? list : before.filter((i) => !x.alsoWas?.split(',').includes(i))), ...x.also])].filter((i) => i !== npc);
      put('quest_steps', [quest, x.step], {
        text: x.text.trim() ? x.text : null, npc, role: role?.role ?? null, position: r.position, fixed_name: x.fixed ? 1 : old?.fixed_name != null ? 0 : null,
        ...(x.ask ? {} : lead(r, stepNo(x.outs[0].to))),
      });
      for (const i of others) put('quest_step_npcs', [quest, x.step, i], {});
      for (const t of x.texts) if (t.text.trim()) put('quest_step_texts', [quest, x.step, t.npc], { text: t.text });
    }
    for (const s of x.says) {
      const dialog = say(s, { opens: true });
      if (dialog === null) continue;
      if (typeof dialog === 'string') put('dialog_places', [s.npc, dialog, quest], { step: x.step });
      else extra.push({ table: 'dialog_places', key: { npc: s.npc, dialog, quest }, set: x.step === null ? {} : { step: x.step } });
    }
    items(x);
    if (!x.ask) continue;
    x.choice ??= nextChoice();
    const reward = x.outs.some((o) => o.npc) && x.outs.every((o) => o.to === x.outs[0].to);
    const kind = x.outs.some((o) => o.to === '') ? 'path' : reward && x.kind !== 'quiz' ? 'pick' : x.kind ?? 'path';
    put('quest_choices', [quest, x.choice], { step: x.step, kind, question: x.question || null });
    const nextOption = next('quest_options', 'option', x.outs.map((o) => o.option), (r) => r.choice === x.choice);
    const from = rows.find((y) => y.x === x) ?? null;
    for (const o of x.outs) {
      const fresh = o.option === null;
      o.option ??= nextOption();
      const old = find(db, 'quest_options', [quest, x.choice, o.option]);
      const to = stepNo(o.to);
      let lands = {};
      if (!old || old.deleted || optionDest(old, { choice: x.choice, kind }, from, rows) !== to) {
        lands = to === '' ? { outcome: null, next_step: null } : typeof to === 'number' ? { outcome: 'next', next_step: to } : { outcome: to, next_step: null };
        if (kind === 'quiz') lands.correct = to === 'stay' ? 0 : 1;
        else if (old?.correct != null) lands.correct = null;
      }
      put('quest_options', [quest, x.choice, o.option], { label: o.label.trim(), npc: o.npc, ...lands });
      items(x, o);
      for (const s of o.says) {
        const row = find(db, 'dialog_options', [s.npc, s.from, s.option_id]);
        const text = s.dialog && find(db, 'dialogs', [s.npc, s.dialog])?.text;
        const link = fresh || (s.text !== (text ?? '') && row?.quest == null);
        const dialog = say(s, {});
        const set = { ...(s.dialog || dialog === null ? {} : { next: dialog }), ...(link ? { quest, choice: x.choice, quest_option: o.option } : {}) };
        links.add(keyOf('dialog_options', { npc: s.npc, dialog: s.from, option_id: s.option_id }));
        if (Object.keys(set).length) extra.push({ table: 'dialog_options', key: { npc: s.npc, dialog: s.from, option_id: s.option_id }, set });
      }
    }
  }

  const out = [];
  const val = (k, v) => (BOOLS.has(k) && v !== null ? !!v : v);
  const key = (table, k) => Object.fromEntries(KEYS[table].map((f, i) => [f, k[i]]));
  for (const table of Object.keys(KEYS)) {
    for (const [k, set] of want[table] ?? []) {
      const row = find(db, table, JSON.parse(k));
      const diff = Object.entries(set).filter(([f, v]) => (v ?? null) !== (row && f in row ? row[f] ?? null : null));
      if (row && !row.deleted && !diff.length) continue;
      out.push({ table, key: key(table, JSON.parse(k)), set: { ...(row?.deleted ? { deleted: false } : {}), ...Object.fromEntries(diff.map(([f, v]) => [f, val(f, v)])) } });
    }
  }
  out.push(...extra);
  const has = (table, k) => want[table]?.has(k);
  const kept = new Set(Q.nodes.flatMap((x) => x.checks.map((c) => c.id)));
  const gone = (table, k) => (base.managed[table] ?? []).includes(k) && !has(table, k);
  for (const c of base.checks) if (!kept.has(c.id) && !gone(c.table, c.key)) {
    const at = out.find((o) => o.table === c.table && JSON.stringify(KEYS[c.table].map((f) => o.key[f])) === c.key);
    if (at) at.set.to_check = null;
    else out.push({ table: c.table, key: key(c.table, JSON.parse(c.key)), set: { to_check: null } });
  }
  // Une réponse retirée ne relie plus le dialogue à la quête.
  for (const k of base.links) if (!links.has(k)) out.push({ table: 'dialog_options', key: key('dialog_options', JSON.parse(k)), set: { quest: null, choice: null, quest_option: null } });
  for (const m of Q.merged) out.push({ table: 'same_as', key: { row_table: 'quest_steps', row_key: JSON.stringify([quest, m.from]), other_key: JSON.stringify([quest, m.to]) }, set: { verdict: 'same' } });
  for (const table of Object.keys(KEYS).reverse()) for (const k of base.managed[table] ?? []) if (!has(table, k)) out.push({ table, key: key(table, JSON.parse(k)), delete: true });
  return { quest, ops: out };
}
