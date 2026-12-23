// Éditeur de quête : le graphe à gauche, tout ce qu'on sait du bloc choisi à droite. La logique est dans questmodel.js.
import * as M from './questmodel.js';
import {
  S, T, api, btn, confirmBox, display, fill, fmtDate, fold, get, h, icon, linkTo, live, mappedChip, modal, placesOf, refLabel, refPicker, renderNav, route, sync, thumb, toast, write, $view,
} from './app.js';
import { undoLast } from './review.js';

const NEEDS = ['item', 'mob', 'gold', 'xp', 'ap', 'mp', 'honor'];
const GAINS = ['xp', 'gold', 'item', 'ap', 'mp', 'honor', 'skill', 'class', 'map', 'quest'];
const KIND = { item: 'Objet', mob: 'Monstre à vaincre', xp: 'XP', gold: 'Or', ap: 'PA', mp: 'PM', honor: 'Honneur', skill: 'Compétence', class: 'Classe', map: 'Accès à une carte', quest: 'Débloque une quête' };
const TARGET = { item: 'items', mob: 'mobs', skill: 'skills', map: 'maps', quest: 'quests' };
const PLURAL = (k, word) => `${k} ${word}${k > 1 ? 's' : ''}`;

// Une quête modifiée et pas enregistrée reste en mémoire quand on change de page.
const drafts = new Map();
const narrow = (px) => matchMedia(`(max-width: ${px}px)`).matches;
let E = null;
let db = null;
let cache = { seq: null };

function openDb() {
  if (cache.seq !== S.seq) cache = { seq: S.seq, rows: {} };
  return {
    rows: (t) => (cache.rows[t] ??= [...(S.rows[t]?.values() ?? [])]),
    get: (t, key) => get(t, key),
  };
}
const pending = () => M.changes(db, E.base, E.Q).ops;
window.addEventListener('beforeunload', (e) => { if (drafts.size) e.preventDefault(); });

export function questView(id) {
  renderNav('quests');
  db = openDb();
  const key = id ?? '';
  if (id && !live('quests').some((q) => q.id === id)) return fill($view(), h('div', { class: 'banner' }, 'Cette quête n’existe pas (ou plus).'));
  E = drafts.get(key);
  if (!E) {
    const { base, Q } = M.load(db, id);
    if (!id) {
      const r = { id: M.uid(), role: null, name: '', gives: true, was: null, held: '[]', npcs: [] };
      Q.roles.push(r);
      M.start(Q).role = r.id;
    }
    E = { key, base, Q, undo: [], redo: [], sel: id ? null : 'info', tab: id ? 'edit' : 'info', path: -1, trail: [], version: null, zoom: 1, list: narrow(700), fitted: false };
  }
  draw();
}

// ── Modifier ──
const remember = (before) => { E.undo.push(before); E.redo = []; drafts.set(E.key, E); };
function edit(fn) {
  const before = M.copy(E.Q);
  fn(E.Q);
  remember(before);
  E.trail = [];
  E.path = -1;
  draw();
}
/** Un champ de texte : un seul retour en arrière par passage dans le champ. */
function typing(set) {
  let before = null;
  return {
    onfocus: () => { before = M.copy(E.Q); },
    oninput: (e) => {
      if (before) { remember(before); before = null; }
      set(e.target.value);
      paint();
      bars();
    },
  };
}
function pick(id, focus) {
  E.sel = id;
  E.tab = 'edit';
  draw();
  if (focus) E.panel.querySelector('textarea')?.focus();
  else if (narrow(1000)) E.panel.scrollIntoView({ behavior: 'smooth' });
}
const found = (id) => M.node(E.Q, id) ?? M.ownerOf(E.Q, id)?.outs.find((o) => o.id === id) ?? null;

// ── Libellés ──
const npcName = (id) => refLabel('npcs', id);
const face = (id, size = 24) => { const n = get('npcs', [id]); return thumb(n?.map_icon || n?.portrait, size, 'npc'); };
const place = (id) => { const n = get('npcs', [id]); return [n?.map ? refLabel('maps', n.map) : 'carte inconnue', n?.x != null && ` (${n.x}, ${n.y})`]; };
const mapFaction = (id) => get('maps', [get('npcs', [id])?.map])?.faction ?? null;
const speaker = (role) => M.speaker(db, E.Q, role, E.version);
const textOf = (x) => M.textWith(db, E.Q, x, speaker(x.role)).text;
const nameOf = (x) => (x.t === 'start' ? 'Début de la quête' : textOf(x) || 'Étape sans texte');
const created = (g) => g.kind === 'quest' && E.Q.creates.find((c) => c.id === g.target)?.name;
function itemText(g) {
  const target = g.kind === 'class' ? display('quest_rewards', 'target', g.target, g) : TARGET[g.kind] && (created(g) || refLabel(TARGET[g.kind], g.target) || '?');
  const base = g.kind === 'quest' ? `Débloque « ${target} »` : target ? `${g.quantity ? `${g.quantity} × ` : ''}${target}` : `${g.quantity ?? '?'} ${KIND[g.kind]}`;
  return [base, g.class && ` (${display('quest_rewards', 'class', g.class, g)})`, g.faction && ` (${refLabel('factions', g.faction)})`,
    g.variant && ` · ${g.variant}`, g.pool != null && ' · au hasard', g.quest_item && ' · objet de quête'].filter(Boolean).join('');
}
const itemImage = (g) => {
  const table = TARGET[g.kind];
  return table && table !== 'quests' && table !== 'maps' ? thumb(get(table, [g.target])?.image, 24, table === 'mobs' ? 'monster' : 'item') : null;
};
const dest = (to, nums) => (to === 'end' ? 'Fin de la quête' : to === 'stay' ? 'Rien ne change' : to === '' ? 'Pas encore vu' : `Étape ${nums[to]} · ${nameOf(M.node(E.Q, to))}`);

// ── Blocs ──
const tags = (o) => (o.needs.length + o.gains.length > 0) && h('div', { class: 'qg-tags' },
  o.needs.map((g) => h('span', { title: 'À fournir' }, itemImage(g), '− ', itemText(g))),
  o.gains.map((g) => h('span', { class: 'gain', title: 'Donné au joueur' }, itemImage(g), g.kind === 'quest' ? '' : '+ ', itemText(g))));
const press = (fn) => ({ tabindex: 0, role: 'button', onclick: fn, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(e); } } });
const bang = (on) => on && h('span', { class: 'qg-bang', title: 'À compléter' }, '!');
const state = (id, lit) => `${id === E.sel && E.tab === 'edit' ? ' sel' : ''}${lit.has(id) ? ' lit' : ''}`;

function stepBox(x, ctx, extra = '') {
  const role = M.roleOf(E.Q, x.role);
  const who = x.t === 'start' ? M.holders(role).slice(0, 3).map((y) => y.npc) : [speaker(x.role), ...x.also].filter(Boolean).slice(0, 3);
  return h('div', { class: `qg-node ${x.t}${extra}${state(x.id, ctx.lit)}`, 'data-node': x.id, ...press(() => pick(x.id)) }, bang(ctx.bad.has(x.id)),
    h('div', { class: 'qg-top' }, who.map((i) => face(i)), h('div', {},
      h('small', {}, x.t === 'start' ? `Donnée par ${role?.name || '?'}` : [`Étape ${ctx.nums[x.id]}`, who.length > 0 && ` · ${who.map(npcName).join(', ')}`].filter(Boolean).join('')),
      h('strong', {}, nameOf(x)))), tags(x));
}
function answerBox(o, ctx, note) {
  const kind = o.to === 'stay' ? ' stay' : o.to === '' ? ' unknown' : '';
  return h('div', { class: `qg-answer${kind}${state(o.id, ctx.lit)}`, 'data-node': o.id, ...press(() => pick(o.id)) }, bang(ctx.bad.has(o.id)), o.npc && [face(o.npc), ' '],
    o.to === 'stay' ? '↺ ' : o.to === '' ? '? ' : '', o.label || 'Option sans texte', tags(o), note);
}
function walk() {
  let at = M.start(E.Q);
  const out = { got: [], log: [], ids: [at.id] };
  for (const id of E.trail) {
    const o = at.outs.find((y) => y.id === id);
    out.got.push(...at.gains, ...o.gains);
    out.log.push(at.ask ? `« ${o.label} »` : at.t === 'start' ? 'Quête acceptée' : textOf(at));
    at = o.to === 'end' ? null : M.node(E.Q, o.to);
    out.ids.push(o.id, at?.id ?? 'end');
    if (!at) break;
  }
  return { ...out, at };
}
function context() {
  const lit = E.tab === 'play' ? walk().ids : E.tab === 'check' && E.path >= 0 ? [...(M.routes(E.Q)[E.path]?.ids ?? []), 'end'] : [];
  return { nums: M.numbers(E.Q), lit: new Set(lit), bad: new Set(M.issues(db, E.Q).map(([id]) => id)) };
}

// ── Le graphe : rangs, ordre dans le rang, puis positions ──
const svg = (tag, attrs) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};
function paint() {
  const { Q, view } = E;
  const ctx = context();
  view.className = E.list ? 'qg-view list' : 'qg-view';
  if (E.list) {
    return fill(view, M.reading(Q).list.map((x) => [stepBox(x, ctx, ' flat'), h('div', { class: 'qg-after' }, x.ask
      ? x.outs.map((o) => answerBox(o, ctx, h('div', { class: 'muted' }, `→ ${dest(o.to, ctx.nums)}`))) : `↓ ${dest(x.outs[0].to, ctx.nums)}`)]));
  }
  const graph = h('div', { class: 'qg-graph' });
  const size = h('div', { class: 'qg-size' }, graph);
  const el = { end: h('div', { class: `qg-node end${ctx.lit.has('end') ? ' lit' : ''}`, 'data-node': 'end' }, 'Fin de la quête') };
  for (const x of Q.nodes) {
    el[x.id] = stepBox(x, ctx);
    if (x.ask) for (const o of x.outs) el[o.id] = answerBox(o, ctx);
  }
  graph.append(...Object.values(el));
  const { scrollLeft, scrollTop } = view;
  fill(view, size);

  const SIDE = 34;
  const items = {};
  const links = [];
  const item = (id, real) => (items[id] = {
    id, left: real ? el[id].offsetWidth / 2 : 13, right: real ? el[id].offsetWidth / 2 : 13, h: real ? el[id].offsetHeight : 0, rank: 0, x: 0, up: [], down: [], side: [], sideH: 0,
  });
  for (const x of Q.nodes) {
    const it = item(x.id, true);
    if (!x.ask) continue;
    it.side = x.outs.filter((o) => !M.goes(o)).map((o) => o.id);
    if (it.side.length) {
      it.right += SIDE + el[it.side[0]].offsetWidth;
      it.sideH = it.side.reduce((a, o) => a + el[o].offsetHeight + 8, -8);
    }
  }
  item('end', true);
  for (const x of Q.nodes) for (const o of x.outs) {
    if (!M.goes(o)) continue;
    if (x.ask) {
      item(o.id, true);
      links.push({ a: x.id, b: o.id, lit: o.id, answer: true }, { a: o.id, b: o.to, lit: o.id, out: o.id, answer: true });
    } else links.push({ a: x.id, b: o.to, lit: o.id, out: o.id });
  }
  const seen = {};
  const visit = (id) => {
    seen[id] = 1;
    for (const k of links.filter((l) => l.a === id).reverse()) {
      if (seen[k.b] === 1) k.back = true;
      else if (!seen[k.b]) visit(k.b);
    }
    seen[id] = 2;
  };
  visit(M.start(Q).id);
  for (const x of Q.nodes) if (!seen[x.id]) { items[x.id].rank = 1; visit(x.id); }
  const forward = links.filter((k) => !k.back);
  for (let again = true; again;) {
    again = false;
    for (const k of forward) if (items[k.b].rank <= items[k.a].rank) { items[k.b].rank = items[k.a].rank + 1; again = true; }
  }
  items.end.rank = Math.max(...Object.values(items).map((i) => (i.id === 'end' ? i.rank : i.rank + 1)));
  forward.forEach((k, i) => {
    k.chain = [items[k.a]];
    for (let r = items[k.a].rank + 1; r < items[k.b].rank; r++) k.chain.push(Object.assign(item(`via${i}-${r}`, false), { rank: r }));
    k.chain.push(items[k.b]);
    k.chain.slice(1).forEach((b, j) => { k.chain[j].down.push(b); b.up.push(k.chain[j]); });
  });
  const ranks = [];
  const file = (i) => {
    if (i.filed) return;
    i.filed = true;
    (ranks[i.rank] ??= []).push(i);
    i.down.forEach(file);
  };
  file(items[M.start(Q).id]);
  Object.values(items).forEach(file);
  const index = (r) => r.forEach((i, j) => { i.at = j; });
  const mean = (list, k, or) => (list.length ? list.reduce((a, i) => a + i[k], 0) / list.length : or);
  ranks.forEach(index);
  for (let t = 0; t < 8; t++) for (const r of t % 2 ? [...ranks].reverse() : ranks) {
    const want = new Map(r.map((i) => [i, mean(t % 2 ? i.down : i.up, 'at', i.at)]));
    r.sort((a, b) => want.get(a) - want.get(b) || a.at - b.at);
    index(r);
  }
  const settle = (r, want) => {
    const gap = (a, b) => a.right + b.left + 26;
    const lo = [];
    const hi = [];
    r.forEach((i, j) => { lo[j] = j ? Math.max(want[j], lo[j - 1] + gap(r[j - 1], i)) : want[j]; });
    for (let j = r.length - 1; j >= 0; j--) hi[j] = j < r.length - 1 ? Math.min(want[j], hi[j + 1] - gap(r[j], r[j + 1])) : want[j];
    r.forEach((i, j) => { i.x = (lo[j] + hi[j]) / 2; });
  };
  ranks.forEach((r) => settle(r, r.map(() => 0)));
  for (let t = 0; t < 40; t++) for (const r of t % 2 ? [...ranks].reverse() : ranks) {
    settle(r, r.map((i) => mean(t > 30 ? [...i.up, ...i.down] : t % 2 ? i.down : i.up, 'x', i.x)));
  }
  const loops = links.filter((k) => k.back);
  const shift = 30 + loops.length * 16 - Math.min(...Object.values(items).map((i) => i.x - i.left));
  let y = 24;
  let width = 0;
  for (const r of ranks) {
    const tall = Math.max(...r.map((i) => Math.max(i.h, i.sideH)));
    for (const i of r) {
      Object.assign(i, { x: i.x + shift, y, bottom: y + tall });
      width = Math.max(width, i.x + i.right);
    }
    y += tall + (r.some((i) => forward.some((k) => k.out && i.id !== k.b && k.chain.includes(i))) ? 72 : 36);
  }
  width += 24;

  const sideAt = {};
  for (const i of Object.values(items)) {
    if (!el[i.id]) continue;
    const half = el[i.id].offsetWidth / 2;
    Object.assign(el[i.id].style, { left: `${i.x - half}px`, top: `${i.y}px` });
    let top = i.y;
    for (const o of i.side) {
      Object.assign(el[o].style, { left: `${i.x + half + SIDE}px`, top: `${top}px` });
      sideAt[o] = top + el[o].offsetHeight / 2;
      top += el[o].offsetHeight + 8;
    }
  }
  const into = {};
  for (const k of links) (into[k.b] ??= []).push(k);
  for (const list of Object.values(into)) {
    const from = (k) => (k.back ? -1 : k.chain[k.chain.length - 2].x);
    list.sort((a, b) => from(a) - from(b)).forEach((k, i) => { k.port = items[k.b].x + (i - (list.length - 1) / 2) * Math.min(30, 120 / list.length); });
  }
  const lines = svg('svg', { width, height: y });
  const marker = (id) => {
    const m = svg('marker', { id, class: id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 9, markerHeight: 9, markerUnits: 'userSpaceOnUse', orient: 'auto' });
    m.append(svg('path', { d: 'M0 0L8 4L0 8z' }));
    return m;
  };
  const defs = svg('defs', {});
  defs.append(marker('qg-tip'), marker('qg-tip-lit'));
  lines.append(defs);
  const line = (d, cls, tip = true) => lines.append(svg('path', { d, class: cls, ...(tip ? { 'marker-end': `url(#${cls.includes('lit') ? 'qg-tip-lit' : 'qg-tip'})` } : {}) }));
  const handles = (k, px, py, ix, iy) => k.out && graph.append(
    h('button', { type: 'button', class: 'qg-insert', 'data-insert': k.out, style: { left: `${ix}px`, top: `${iy}px` }, title: 'Insérer une étape ici', 'aria-label': 'Insérer une étape ici',
      onclick: () => { let x; edit((q) => { x = M.newStep(q); M.insertStep(q, k.out, x); }); pick(x.id, true); } }, '+'),
    h('span', { class: 'qg-handle', 'data-handle': k.out, style: { left: `${px}px`, top: `${py}px` }, title: 'Tirer vers un autre bloc' }));
  const cls = (k) => (ctx.lit.has(k.lit) ? 'lit' : k.answer ? 'answer' : '');
  for (const k of forward) {
    const a = k.chain[0];
    let d = `M${a.x} ${a.y + a.h}L${a.x} ${a.bottom}`;
    k.chain.slice(1).forEach((b, i) => {
      const from = k.chain[i];
      const last = i === k.chain.length - 2;
      const [bx, by] = last ? [k.port, b.y - 4] : [b.x, b.y];
      const mid = (from.bottom + by) / 2;
      d += `C${from.x} ${mid} ${bx} ${mid} ${bx} ${by}${last ? '' : `L${bx} ${b.bottom}`}`;
    });
    line(d, cls(k));
    handles(k, k.port, items[k.b].y - 16, a.x, a.y + a.h + 18);
  }
  loops.forEach((k, j) => {
    const a = items[k.a];
    const b = items[k.b];
    const x = 14 + j * 16;
    const low = a.bottom + 20 + j * 5;
    const high = b.y - 20 - j * 5;
    line(`M${a.x} ${a.y + a.h}L${a.x} ${low}L${x} ${low}L${x} ${high}L${k.port} ${high}L${k.port} ${b.y - 4}`, cls(k) || 'answer');
    handles(k, k.port, b.y - 14, (a.x + x) / 2, low);
  });
  for (const i of Object.values(items)) for (const o of i.side) {
    const x = i.x + el[i.id].offsetWidth / 2;
    const at = sideAt[o];
    const back = Math.min(at, i.y + i.h - 12);
    if (el[o].classList.contains('stay')) line(`M${x + SIDE} ${at}C${x + 16} ${at} ${x + 20} ${back} ${x + 4} ${back}`, 'stay');
    else line(`M${x} ${back}C${x + 20} ${back} ${x + 16} ${at} ${x + SIDE} ${at}`, 'unknown', false);
  }
  E.drag = svg('path', { class: 'drag' });
  lines.append(E.drag);
  graph.prepend(lines);
  Object.assign(graph.style, { width: `${width}px`, height: `${y}px` });
  Object.assign(E, { width, height: y, graph, size });
  if (!E.fitted) {
    E.zoom = Math.min(1, Math.max(0.6, (view.clientWidth - 20) / width));
    E.fitted = true;
  }
  zoom(E.zoom);
  Object.assign(view, { scrollLeft, scrollTop });
}
function zoom(z) {
  if (E.list) return;
  E.zoom = Math.min(1.5, Math.max(0.3, z));
  E.graph.style.transform = `scale(${E.zoom})`;
  Object.assign(E.size.style, { width: `${E.width * E.zoom}px`, height: `${E.height * E.zoom}px` });
  const label = E.tools?.querySelector('.qg-zoom');
  if (label) label.textContent = `${Math.round(E.zoom * 100)} %`;
}

/** Glisser : le bout d'une flèche vers un bloc, un bloc vers un « + », ou le fond pour se déplacer. */
function grab(ev) {
  const { view } = E;
  if (E.list || ev.button) return;
  const mouse = ev.pointerType === 'mouse';
  const handle = ev.target.closest('.qg-handle');
  const box = !handle && mouse && ev.target.closest('.qg-node.step');
  const other = ev.target.closest('.qg-node, .qg-answer, button');
  if (!handle && !box && (other || !mouse)) return;
  if (handle) ev.preventDefault();
  const x = box && M.node(E.Q, box.dataset.node);
  const owner = handle && M.ownerOf(E.Q, handle.dataset.handle);
  const from = { x: ev.clientX, y: ev.clientY, left: view.scrollLeft, top: view.scrollTop };
  const local = (e) => { const r = E.graph.getBoundingClientRect(); return `${(e.clientX - r.left) / E.zoom} ${(e.clientY - r.top) / E.zoom}`; };
  const origin = local(ev);
  let over = null;
  let moving = false;
  const target = (e) => {
    const at = document.elementFromPoint(e.clientX, e.clientY);
    if (box) {
      const plus = at?.closest('.qg-insert');
      const out = plus && M.ownerOf(E.Q, plus.dataset.insert).outs.find((o) => o.id === plus.dataset.insert);
      return plus && out.to !== x.id && !x.outs.includes(out) ? plus : null;
    }
    const n = at?.closest('.qg-node');
    return n && !(n.dataset.node === owner.id ? !owner.ask : n.classList.contains('start')) ? n : null;
  };
  const move = (e) => {
    if (!moving && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 5) return;
    moving = true;
    if (!handle && !box) {
      view.scrollLeft = from.left - e.clientX + from.x;
      view.scrollTop = from.top - e.clientY + from.y;
      return;
    }
    E.drag.setAttribute('d', `M${origin}L${local(e)}`);
    over?.classList.remove('over');
    over = target(e);
    over?.classList.add('over');
  };
  const up = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    if (!moving) return;
    // Le clic qui suit un glissement n'ouvre pas le bloc.
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', stop, { capture: true }));
    E.drag.removeAttribute('d');
    if (!over) return;
    if (handle) {
      const to = over.dataset.node === owner.id ? 'stay' : over.dataset.node;
      return edit((Q) => { M.ownerOf(Q, handle.dataset.handle).outs.find((o) => o.id === handle.dataset.handle).to = to; });
    }
    const out = over.dataset.insert;
    edit((Q) => { M.removeStep(Q, x); M.insertStep(Q, out, x); });
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}

// ── Le panneau ──
const field = (label, ...body) => h('label', { class: 'qg-field' }, label, body);
const group = (label, ...body) => h('div', { class: 'qg-field' }, label, body);
const select = (value, options, onchange) => h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([v, label]) => h('option', { value: v, selected: v === (value ?? '') }, label)));
const chips = (o, key, x) => h('div', { class: 'qg-chips' }, o[key].map((g) => h('button', { type: 'button', class: `qg-item ${key}`, onclick: () => itemForm(o, key, g, x) }, itemImage(g), itemText(g))),
  h('button', { type: 'button', class: 'qg-item new', onclick: () => itemForm(o, key, null, x) }, key === 'needs' ? '+ Besoin' : '+ Récompense'));

function roleSelect(x) {
  return select(x.role, [['', 'Aucun PNJ'], ...E.Q.roles.map((r) => [r.id, r.name || 'Rôle sans nom']), ['+', '+ Autre rôle…']], (v) => {
    edit((Q) => {
      if (v === '+') {
        const r = { id: M.uid(), role: null, name: '', gives: false, was: null, held: '[]', npcs: [] };
        Q.roles.push(r);
        x.role = r.id;
        E.tab = 'info';
      } else x.role = v;
    });
  });
}
function destSelect(o, x) {
  const nums = M.numbers(E.Q);
  const steps = E.Q.nodes.filter((y) => y.t === 'step' && y !== x).sort((a, b) => nums[a.id] - nums[b.id]);
  return select(o.to, [...(x.ask ? [['stay', '↺ Rien ne change, il faut revenir répondre'], ['', '? Pas encore vu']] : []),
    ...steps.map((y) => [y.id, `→ Étape ${nums[y.id]} · ${nameOf(y).slice(0, 60)}`]), ['end', '■ Fin de la quête'], ['+', '+ Nouvelle étape…']], (v) => {
    let added;
    edit((Q) => {
      if (v !== '+') { o.to = v; return; }
      added = M.newStep(Q, M.goes(o) ? o.to : 'end');
      Q.nodes.push(added);
      o.to = added.id;
    });
    if (added) pick(added.id, true);
  });
}
/** Le nom du PNJ qui change dans le texte de l'étape, et ce que donne le texte avec chaque PNJ. */
function nameTag(x) {
  const name = M.changingName(db, E.Q, x);
  if (!name) return null;
  const role = M.roleOf(E.Q, x.role);
  const names = [...new Set(M.holders(role).map((y) => npcName(y.npc)))];
  const toggle = () => edit(() => { x.fixed = !x.fixed; });
  if (x.fixed) return h('div', { class: 'qg-name' }, `« ${name} » reste le même avec tous les PNJ. `, h('button', { type: 'button', class: 'linkbtn', onclick: toggle }, 'Le faire changer avec le PNJ'));
  const parts = x.text.split(name);
  return h('div', { class: 'qg-name' },
    h('div', {}, parts.map((p, i) => [i > 0 && h('span', { class: 'chip npc' }, name, h('button', { type: 'button', class: 'linkbtn', title: 'Garder ce nom avec tous les PNJ', 'aria-label': 'Garder ce nom avec tous les PNJ', onclick: toggle }, '✕')), p])),
    h('div', { class: 'muted' }, `Change avec le PNJ : ${names.join(', ')}`),
    M.holders(role).map((y) => {
      const t = M.textWith(db, E.Q, x, y.npc);
      return h('div', { class: 'qg-told' }, face(y.npc), h('span', {}, t.text), h('span', { class: `chip${t.seen ? ' npc' : ' warn'}` }, t.seen ? 'vu' : 'déduit, pas vu'));
    }));
}
/** Les dialogues de l'étape : ceux du PNJ de la version affichée, puis ceux des autres personnages. */
function dialogs(x) {
  const who = speaker(x.role);
  const role = M.roleOf(E.Q, x.role);
  const others = new Set(M.holders(role).map((y) => y.npc).filter((i) => i !== who));
  const names = M.holders(role).map((y) => npcName(y.npc));
  const bare = (s) => M.withoutNames(s.text, names).replace(/\s/g, '');
  const list = M.stepLines(x).filter((s) => !others.has(s.npc) || !x.says.some((y) => !others.has(y.npc) && bare(y) === bare(s)));
  const box = (s) => {
    const same = [...others].filter((i) => x.says.some((y) => y.npc === i && bare(y) === bare(s)));
    const reminders = live('dialogs').filter((d) => d.npc === s.npc && s.dialog && d.variant_of === s.dialog);
    return h('div', { class: 'qg-say' }, h('div', { class: 'qhead' }, h('span', { class: 'chip npc' }, npcName(s.npc)), same.length > 0 && h('span', { class: 'muted' }, `identique avec ${same.map((i) => (npcName(i) === npcName(s.npc) ? `${npcName(i)} (${place(i).filter(Boolean).join('')})` : npcName(i))).join(', ')}, au nom près`),
      h('button', { type: 'button', class: 'linkbtn', title: 'Retirer ce dialogue de l’étape', onclick: () => edit(() => { x.says.splice(x.says.indexOf(s), 1); }) }, '✕')),
    h('textarea', { value: s.text, 'aria-label': `Dialogue de ${npcName(s.npc)}`, ...typing((v) => { s.text = v; }) }),
    announced(x, s),
    reminders.map((d) => h('div', { class: 'muted' }, 'Ensuite, tant que ce n’est pas fait : ', d.text)));
  };
  return group('Dialogues', list.map(box), !list.length && h('p', { class: 'muted' }, 'Pas encore vus.'),
    h('div', { class: 'qg-chips' }, btn('Lier un dialogue', { small: true, icon: 'link', onclick: () => dialogPicker(x) }),
      who && btn('En écrire un nouveau', { small: true, variant: 'ghost', icon: 'plus', title: `Un dialogue de ${npcName(who)} absent de la base`, onclick: () => edit(() => { x.says.push({ id: M.uid(), npc: who, dialog: null, text: '' }); }) })));
}
/** Ce que dit, à cette étape, le PNJ d'une option. */
const optionDialogs = (x, o) => group('Dialogues', M.optionLines(x, o).map((s) => h('div', { class: 'qg-say' }, h('div', { class: 'qhead' }, h('span', { class: 'chip npc' }, npcName(s.npc)),
  h('button', { type: 'button', class: 'linkbtn', title: 'Retirer ce dialogue de l’étape', onclick: () => edit(() => { x.says.splice(x.says.indexOf(s), 1); }) }, '✕')),
h('textarea', { value: s.text, 'aria-label': `Dialogue de ${npcName(s.npc)}`, ...typing((v) => { s.text = v; }) }), announced(x, s, o))),
!M.optionLines(x, o).length && h('p', { class: 'muted' }, 'Pas encore vus.'),
h('div', { class: 'qg-chips' }, btn('Lier un dialogue', { small: true, icon: 'link', onclick: () => dialogPicker(x, o.npc) }),
  btn('En écrire un nouveau', { small: true, variant: 'ghost', icon: 'plus', title: `Un dialogue de ${npcName(o.npc)} absent de la base`, onclick: () => edit(() => { x.says.push({ id: M.uid(), npc: o.npc, dialog: null, text: '' }); }) })));
/** Ce que le dialogue dit donner et que l'étape (ou l'option `o`) ne donne pas encore : à ajouter d'un clic. */
function announced(x, s, o = null) {
  const gains = M.missingGains(db, o ? { gains: [...x.gains, ...o.gains], outs: [] } : x, s.text);
  const add = (list) => edit(() => {
    for (const g of list) (o ?? x).gains.push({ id: M.uid(), n: null, old: false, class: null, faction: null, pool: null, variant: null, quest_item: g.kind === 'item' && get('items', [g.target])?.category === 'questObject' ? 1 : null, ...g });
  });
  return gains.length > 0 && h('div', { class: 'qg-chips qg-announced' }, h('span', { class: 'muted' }, 'Le texte annonce :'),
    gains.map((g) => h('button', { type: 'button', class: 'qg-item new', title: 'Ajouter aux récompenses', onclick: () => add([g]) }, '+ ', itemText(g))),
    gains.length > 1 && btn(`Tout ajouter (${gains.length})`, { small: true, onclick: () => add(gains) }));
}
/** Choisir, sans quitter la quête, les dialogues dits à ce bloc. */
function dialogPicker(x, only = null) {
  const nums = M.numbers(E.Q);
  const label = (y) => (y.t === 'start' ? 'Début de la quête' : `Étape ${nums[y.id]}`);
  const here = new Set(only ? [only] : [...M.holders(M.roleOf(E.Q, x.role)).map((y) => y.npc), ...x.also, ...x.says.map((s) => s.npc), ...x.outs.map((o) => o.npc).filter(Boolean)]);
  const quest = new Set([...here, ...E.Q.roles.flatMap((r) => M.holders(r).map((y) => y.npc)), ...E.Q.nodes.flatMap((y) => [...y.also, ...y.says.map((s) => s.npc)])]);
  const id = (d) => `${d.npc}|${d.dialog}`;
  const all = live('dialogs').filter((d) => d.variant_of == null && !x.says.some((s) => s.npc === d.npc && s.dialog === d.dialog));
  const inQuest = new Map(E.Q.nodes.flatMap((y) => y.says.filter((s) => s.dialog).map((s) => [id(s), y])));
  const elsewhere = (d) => placesOf(d).filter((p) => p.quest !== E.Q.id);
  const linked = (d) => inQuest.has(id(d)) || elsewhere(d).length > 0;
  const text = new Map(all.map((d) => [d, fold(`${d.text} ${npcName(d.npc)}`)]));
  const scopes = [['here', only ? npcName(only) : x.t === 'start' ? 'PNJ du début' : 'PNJ de l’étape', (d) => here.has(d.npc)], ['quest', 'PNJ de la quête', (d) => quest.has(d.npc)], ['all', 'Tous les PNJ', () => true]];
  const chosen = new Map();
  let scope = scopes.find(([, , f]) => all.some((d) => f(d) && !linked(d)))?.[0] ?? 'all';
  let q = '';
  let free = true;
  let limit = 40;
  const list = h('div', { class: 'qg-picks' });
  const chipsBox = h('div', { class: 'qg-chips' });
  const foot = h('div', { class: 'actions' });
  let close;
  const row = (d) => {
    const answers = live('dialog_options').filter((o) => o.npc === d.npc && o.dialog === d.dialog);
    const before = live('dialog_options').filter((o) => o.npc === d.npc && o.next === d.dialog);
    const at = inQuest.get(id(d));
    return h('label', { class: `qg-pick${chosen.has(id(d)) ? ' on' : ''}` },
      h('input', { type: 'checkbox', checked: chosen.has(id(d)), onchange: (e) => {
        if (e.target.checked) chosen.set(id(d), d); else chosen.delete(id(d));
        e.target.closest('.qg-pick').classList.toggle('on', e.target.checked);
        footer();
      } }),
      h('div', {}, h('div', { class: 'qhead' }, face(d.npc), h('b', {}, npcName(d.npc)), h('span', { class: 'muted' }, place(d.npc), ' · ', h('span', { class: 'mono' }, d.npc)),
        d.opens && h('span', { class: 'chip' }, 'Début de conversation'),
        at && h('span', { class: 'chip warn' }, `Déjà ici : ${label(at)}, sera déplacé`),
        elsewhere(d).map((p) => h('span', { class: 'chip' }, `Lié à ${refLabel('quests', p.quest)}`))),
      before.map((o) => h('div', { class: 'muted' }, `Après la réponse « ${o.label} »`)),
      h('p', { class: 'dtext' }, d.text),
      answers.map((o) => h('div', { class: 'dopt' }, '» ', o.label)),
      h('div', { class: 'muted' }, [d.seen_at && `vu le ${fmtDate(d.seen_at)}`, d.source].filter(Boolean).join(' · '))));
  };
  const footer = () => fill(foot, btn('Annuler', { onclick: close }),
    btn(chosen.size ? `Lier ${PLURAL(chosen.size, 'dialogue')} : ${label(x)}` : 'Choisis un dialogue', { variant: 'primary', disabled: !chosen.size, onclick: () => {
      close();
      edit((Q) => M.linkDialogs(Q, x, [...chosen.values()]));
    } }));
  const draw = () => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    const match = all.filter((d) => words.every((w) => text.get(d).includes(w)));
    const shown = (f) => match.filter((d) => f(d) && (!free || !linked(d) || chosen.has(id(d))));
    const rank = (d) => (here.has(d.npc) ? 0 : quest.has(d.npc) ? 1 : 2);
    const rows = shown(scopes.find(([k]) => k === scope)[2])
      .sort((a, b) => rank(a) - rank(b) || npcName(a.npc).localeCompare(npcName(b.npc), 'fr') || a.npc.localeCompare(b.npc) || (b.opens ?? 0) - (a.opens ?? 0) || a.text.localeCompare(b.text, 'fr'));
    fill(chipsBox, scopes.map(([k, name, f]) => btn(`${name} (${shown(f).length})`, { small: true, variant: k === scope ? 'primary' : 'default', onclick: () => { scope = k; limit = 40; draw(); } })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: free, onchange: (e) => { free = e.target.checked; draw(); } }), 'Seulement ceux liés à aucune quête'));
    fill(list, rows.slice(0, limit).map(row),
      rows.length > limit && btn(`Afficher plus (${rows.length - limit})`, { small: true, onclick: () => { limit += 40; draw(); } }),
      !rows.length && h('p', { class: 'muted' }, 'Aucun dialogue ici. Essaie « Tous les PNJ », d’autres mots, ou décoche « Seulement ceux liés à aucune quête ».'));
    footer();
  };
  const search = h('input', { type: 'search', placeholder: 'Quelques mots du dialogue ou le nom du PNJ', 'aria-label': 'Chercher un dialogue', oninput: (e) => { q = e.target.value; limit = 40; draw(); } });
  close = modal(h('div', { class: 'qg-picker', onkeydown: (e) => { if (e.key === 'Escape') close(); } },
    h('h2', {}, `Lier un dialogue : ${label(x)}`), x.t === 'step' && h('div', { class: 'muted' }, textOf(x)), search, chipsBox, list, foot));
  draw();
  search.focus();
}
function stepPanel(x) {
  const ctx = context();
  const plain = { ...ctx, lit: new Set(), bad: new Set() };
  const start = x.t === 'start';
  const who = speaker(x.role);
  const row = x.step !== null && get('quest_steps', [E.Q.id, x.step]);
  const seen = M.repliesSeen(db, E.Q, x);
  const dup = M.sameTold(db, E.Q).find((d) => d.drop === x.id);
  const tag = h('div', {}, nameTag(x));
  return [
    h('h2', {}, start ? 'Début de la quête' : `Étape ${ctx.nums[x.id]}`, row && h('a', { class: 'muted', href: linkTo('quest_steps', row), title: `La ligne n° ${x.step}` }, ' ', icon('link', 12))),
    dup && h('div', { class: 'banner warn' }, `C’est l’étape ${ctx.nums[dup.keep]} dite par ${dup.name}. `, btn('Réunir les deux', { small: true, onclick: () => { edit((Q) => M.mergeSteps(db, Q, dup.keep, x.id, dup.name)); pick(dup.keep); } })),
    x.checks.map((c) => h('div', { class: 'banner warn' }, h('b', {}, 'À vérifier : '), c.why, ' ', btn('C’est vérifié', { small: true, icon: 'check', onclick: () => edit(() => { x.checks.splice(x.checks.indexOf(c), 1); }) }))),
    !start && field('Ce que doit faire le joueur', h('textarea', { value: x.text, placeholder: 'Ex. Apporter 10 plumes à Foulque.', ...typing((v) => { x.text = v; fill(tag, nameTag(x)); }) })),
    !start && tag,
    field(start ? 'Donnée par' : 'Avec', roleSelect(x)),
    who && h('div', { class: 'qg-who' }, face(who, 48), h('div', {}, h('a', { href: linkTo('npcs', get('npcs', [who])) }, npcName(who)), h('div', { class: 'muted' }, place(who)), h('div', { class: 'mono muted' }, who))),
    x.also.length > 0 && group('Avec aussi', x.also.map((i) => h('div', { class: 'qg-who' }, face(i), npcName(i), h('button', { type: 'button', class: 'linkbtn', onclick: () => edit(() => { x.also.splice(x.also.indexOf(i), 1); }) }, 'Retirer')))),
    !start && group('Demande', chips(x, 'needs', x)),
    group('Donne', chips(x, 'gains', x)),
    dialogs(x),
    group(x.ask ? 'Au choix du joueur' : 'Ensuite', x.ask
      ? h('div', { class: 'qg-answers' }, x.outs.map((o) => answerBox(o, plain, h('div', { class: 'muted' }, `→ ${dest(o.to, ctx.nums)}`)))) : destSelect(x.outs[0], x)),
    choiceButtons(x),
    seen.length > 0 && group('Réponses vues dans le jeu', h('div', { class: 'qg-chips' }, [...new Map(seen.map((s) => [s.label, s])).values()].map((s) => h('button', {
      type: 'button', class: 'qg-item new', onclick: () => adopt(x, seen.filter((y) => y.label === s.label)),
    }, `+ ${s.label}`)))),
    !start && h('div', { class: 'qg-chips qg-last' },
      btn('Dupliquer', { small: true, onclick: () => { const c = M.duplicate(x); edit((Q) => { Q.nodes.push(c); x.ask = false; x.outs = [M.newOut(c.id)]; }); pick(c.id); } }),
      btn('Supprimer l’étape', { small: true, danger: true, icon: 'trash', onclick: () => edit((Q) => M.removeStep(Q, x)) })),
  ];
}
/** Le joueur choisit entre des réponses, des PNJ ou coffres, ou d'autres actions. */
function choiceButtons(x) {
  const add = (label, title, make, focus) => btn(label, { small: true, icon: 'plus', title, onclick: () => { let o; edit(() => { o = make(x); }); pick(o.id, focus); } });
  const who = x.ask || x.t === 'start' ? [] : M.talkers(db, E.Q, x);
  return group(x.ask ? 'Ajouter une option' : 'Ajouter un choix',
    who.length > 1 && h('p', { class: 'muted' }, `${who.map(npcName).join(' et ')} parlent à cette étape. Si le joueur choisit entre eux, transforme-la en choix.`),
    h('div', { class: 'qg-chips' },
      who.length > 0 && btn('Transformer en choix', { small: true, variant: who.length > 1 ? 'primary' : 'default', title: `${who.map(npcName).join(', ')} : une option chacun, avec ses dialogues et ses récompenses`,
        onclick: () => { let o; edit((Q) => { o = M.toChoice(db, Q, x); }); pick(who.length > 1 ? x.id : o.id); } }),
      add('Réponse', 'Ce que le joueur répond à un PNJ', M.ask, true),
      x.t !== 'start' && [add('PNJ ou coffre', 'Le joueur va voir un PNJ ou ouvre un coffre parmi plusieurs', (y) => { const o = M.addOption(y); o.pickNpc = true; return o; }),
        add('Autre action', 'Ex. utiliser un objet, aller sur une carte', M.addOption, true)]));
}
/** Le PNJ d'une option ; proposés d'abord : ceux de la carte des autres options. */
function npcOption(x, o) {
  const set = (npc) => edit(() => { M.setNpc(db, o, npc); delete o.pickNpc; });
  const used = new Set(x.outs.map((y) => y.npc).filter(Boolean));
  const maps = new Set([...used].map((i) => get('npcs', [i])?.map).filter(Boolean));
  const near = live('npcs').filter((n) => maps.has(n.map) && !used.has(n.id));
  if (o.npc) return group('PNJ ou coffre', h('div', { class: 'qg-who' }, face(o.npc, 48), h('div', {}, h('a', { href: linkTo('npcs', get('npcs', [o.npc])) }, npcName(o.npc)), h('div', { class: 'muted' }, place(o.npc)), h('div', { class: 'mono muted' }, o.npc)),
    h('button', { type: 'button', class: 'linkbtn', onclick: () => set(null) }, 'Retirer')));
  return h('details', { open: o.pickNpc || undefined }, h('summary', {}, 'Choisir un PNJ ou un coffre'),
    near.length > 0 && h('div', { class: 'qg-chips' }, near.map((n) => h('button', { type: 'button', class: 'qg-item new', onclick: () => set(n.id) }, '+ ', face(n.id), n.name, ' · ', place(n.id)))),
    refPicker('npcs', null, (v) => v && set(v)));
}
/** Une réponse vue dans le jeu devient une réponse de l'étape ; son effet reste à dire. */
function adopt(x, rows) {
  let o;
  edit(() => {
    const after = x.outs[0].to;
    if (!x.ask) { x.ask = true; x.outs = []; }
    o = M.newOut(x.outs.length ? '' : after, rows[0].label);
    o.says = rows.map((r) => {
      const d = r.next && get('dialogs', [r.npc, r.next]);
      return { id: M.uid(), npc: r.npc, from: r.dialog, option_id: r.option_id, dialog: d && !d.deleted ? r.next : null, text: d && !d.deleted ? d.text : '' };
    });
    x.outs.push(o);
  });
  pick(o.id);
}
function answerPanel(o) {
  const x = M.ownerOf(E.Q, o.id);
  const nums = M.numbers(E.Q);
  const who = speaker(x.role);
  const says = o.says.filter((s) => s.npc === who).concat(o.says.some((s) => s.npc === who) ? [] : o.says.slice(0, 1));
  return [
    h('button', { type: 'button', class: 'linkbtn', onclick: () => pick(x.id) }, `← ${x.t === 'start' ? 'Début de la quête' : `Étape ${nums[x.id]}`}`),
    h('h2', {}, o.npc ? 'Option : PNJ ou coffre' : o.says.length ? 'Réponse du joueur' : 'Option du joueur'),
    x.t !== 'start' && !o.says.length && npcOption(x, o),
    field('Texte', h('textarea', { value: o.label, ...typing((v) => { o.label = v.replace(/[\r\n]+/g, ' '); }) })),
    field('Ce que ça cause', destSelect(o, x)),
    o.to === 'stay' ? h('p', { class: 'muted' }, 'Le même choix sera proposé. Cette option ne donne rien et ne compte pas comme un parcours.') : [group('Coûte', chips(o, 'needs', x)), group('Donne', chips(o, 'gains', x))],
    o.npc ? optionDialogs(x, o) : says.length ? says.map((s) => field(`Réaction de ${npcName(s.npc)}${s.text ? '' : ' (pas encore vue)'}`, h('textarea', { value: s.text, ...typing((v) => { s.text = v; }) })))
      : group('Réaction du PNJ', h('p', { class: 'muted' }, 'Pour une réponse : elle s’ajoute quand le jeu l’a montrée.')),
    h('div', { class: 'qg-chips qg-last' },
      btn('Dupliquer', { small: true, onclick: () => { const c = M.duplicate(o); edit(() => { x.outs.splice(x.outs.indexOf(o) + 1, 0, c); }); pick(c.id); } }),
      btn('Supprimer l’option', { small: true, danger: true, icon: 'trash', onclick: () => { edit((Q) => M.removeOut(Q, o.id)); pick(x.id); } })),
  ];
}

function rolesPanel() {
  const factions = live('factions');
  const holder = (r, y) => h('div', { class: `qg-holder ${y.seen === 1 ? 'yes' : y.seen === 0 ? 'no' : 'maybe'}` }, face(y.npc, 48), h('div', {},
    h('a', { href: linkTo('npcs', get('npcs', [y.npc]) ?? { id: y.npc }) }, npcName(y.npc)), ' ', h('span', { class: 'mono muted' }, y.npc), h('div', { class: 'muted' }, place(y.npc)),
    select(y.seen === null ? '' : String(y.seen), [['1', '✓ Vu avec ce PNJ'], ['0', '✕ Ne donne pas cette quête'], ['', '? À confirmer']], (v) => edit(() => { y.seen = v === '' ? null : Number(v); })),
    select(y.faction, [['', mapFaction(y.npc) ? `D’après sa carte : ${refLabel('factions', mapFaction(y.npc))}` : 'Tous les joueurs'], ...factions.map((f) => [f.id, f.name])], (v) => edit(() => { y.faction = v || null; })),
    (() => {
      const same = y.seen === 0 ? [] : M.sameDialogs(db, E.Q, r, y.npc);
      return same.length > 0 && btn(`Rattacher ${PLURAL(same.length, 'dialogue')} identique${same.length > 1 ? 's' : ''}`, { small: true, title: 'Les mêmes que ceux d’un autre PNJ du rôle, au nom près', onclick: () => edit((Q) => { for (const d of same) M.node(Q, d.x).says.push({ id: M.uid(), npc: y.npc, dialog: d.dialog, text: d.text }); }) });
    })()),
  h('button', { type: 'button', class: 'linkbtn', title: 'Retirer du rôle', 'aria-label': 'Retirer du rôle', onclick: () => edit(() => { r.npcs.splice(r.npcs.indexOf(y), 1); }) }, '✕'));
  const join = (r, npc) => edit(() => { if (npc && !r.npcs.some((y) => y.npc === npc)) r.npcs.push({ id: M.uid(), npc, seen: null, faction: null }); });
  return [h('h2', {}, 'Qui parle au joueur'), h('p', { class: 'muted' }, 'Un rôle peut être tenu par plusieurs PNJ : un garde par faction, ou le même personnage à plusieurs endroits.'),
    E.Q.roles.map((r) => {
      const names = new Set(r.npcs.map((y) => npcName(y.npc)));
      const same = live('npcs').filter((p) => names.has(p.name) && !r.npcs.some((y) => y.npc === p.id));
      return h('div', { class: 'qg-role' },
        h('div', { class: 'qhead' }, h('input', { type: 'text', value: r.name, placeholder: 'Nom du rôle, ex. Le garde', 'aria-label': 'Nom du rôle', ...typing((v) => { r.name = v; }) }),
          r.id === M.start(E.Q).role && h('span', { class: 'chip hi' }, 'donne la quête'),
          h('button', { type: 'button', class: 'linkbtn', title: 'Supprimer le rôle', 'aria-label': 'Supprimer le rôle', onclick: () => edit((Q) => { Q.roles.splice(Q.roles.indexOf(r), 1); Q.nodes.forEach((x) => { if (x.role === r.id) x.role = ''; }); }) }, '✕')),
        r.npcs.map((y) => holder(r, y)),
        same.length > 0 && h('div', {}, h('p', { class: 'muted' }, 'Même nom, ailleurs : rien ne dit qu’ils donnent cette quête.'),
          h('div', { class: 'qg-chips' }, same.map((p) => h('button', { type: 'button', class: 'qg-item new', onclick: () => join(r, p.id) }, '+ ', face(p.id), p.name, ' · ', place(p.id))))),
        group('Ajouter un PNJ', refPicker('npcs', null, (v) => v && join(r, v))));
    }),
    btn('Autre rôle', { small: true, icon: 'plus', onclick: () => edit((Q) => { Q.roles.push({ id: M.uid(), role: null, name: '', gives: false, was: null, held: '[]', npcs: [] }); }) })];
}
const infoPanel = () => [h('h2', {}, 'La quête'),
  field('Nom', h('input', { type: 'text', value: E.Q.name, ...typing((v) => { E.Q.name = v; }) })),
  field('Niveau minimum', h('input', { type: 'number', min: 0, value: E.Q.level ?? '', ...typing((v) => { E.Q.level = v === '' ? null : Math.max(0, Math.round(Number(v))); }) })),
  E.Q.id && h('p', {}, h('a', { href: linkTo('quests', { id: E.Q.id }) }, 'Description, faction et liens avec d’autres quêtes')),
  rolesPanel()];

function playPanel() {
  const { at, got, log } = walk();
  const givers = M.holders(M.roleOf(E.Q, M.start(E.Q).role)).filter((y) => y.seen === 1);
  const go = (o) => { E.trail.push(o.id); draw(); E.graph?.querySelectorAll('.qg-node.lit').forEach((n, i, all) => i === all.length - 1 && n.scrollIntoView({ block: 'nearest', inline: 'nearest' })); };
  const refuse = (o) => (e) => {
    e.currentTarget.disabled = true;
    const said = (o.says.find((s) => s.npc === speaker(at.role)) ?? M.optionLines(at, o)[0])?.text;
    e.currentTarget.after(h('div', { class: 'qg-reply' }, said && h('blockquote', {}, said),
      h('b', {}, o.to === 'stay' ? 'La quête n’avance pas. Reviens faire un autre choix.' : 'Effet pas encore vu.')));
  };
  const said = at ? M.stepLines(at).filter((s) => s.npc === speaker(at.role) || !M.holders(M.roleOf(E.Q, at.role)).some((y) => y.npc === s.npc)) : [];
  return [h('h2', {}, 'Essayer comme un joueur'),
    givers.length > 1 && select(E.version ?? givers[0].npc, givers.map((y) => [y.npc, `avec ${npcName(y.npc)} · ${refLabel('factions', y.faction ?? mapFaction(y.npc)) || refLabel('maps', get('npcs', [y.npc])?.map)}`]), (v) => { E.version = v; draw(); }),
    log.map((l) => h('p', { class: 'muted' }, `✓ ${l || '(sans texte)'}`)),
    !at ? h('p', {}, h('b', {}, 'Quête terminée')) : [h('p', {}, h('b', {}, nameOf(at))), at.needs.length > 0 && h('p', {}, `Il faut : ${at.needs.map(itemText).join(', ')}`), said.map((s) => h('blockquote', {}, s.text)),
      at.ask ? [h('p', {}, h('b', {}, at.question || (at.outs.some((o) => o.npc) ? 'Que fais-tu ?' : 'Que réponds-tu ?'))), at.outs.map((o) => h('button', { type: 'button', class: 'qg-reply-btn', onclick: M.goes(o) ? () => go(o) : refuse(o) },
        o.label || '(sans texte)', M.goes(o) && o.needs.length > 0 && h('span', { class: 'muted' }, ` (${o.needs.map(itemText).join(', ')})`)))]
        : btn(at.t === 'start' ? 'Accepter la quête' : 'Étape faite', { variant: 'primary', onclick: () => go(at.outs[0]) })],
    h('p', { class: 'muted' }, `Reçu : ${M.total(got).map(itemText).join(', ') || 'rien'}`),
    E.trail.length > 0 && btn('Recommencer', { small: true, onclick: () => { E.trail = []; draw(); } })];
}
function checkPanel() {
  const list = M.issues(db, E.Q);
  const paths = M.routes(E.Q);
  const see = (id) => () => { if (!id) { E.tab = 'info'; return draw(); } pick(id); E.view.querySelector('.sel')?.scrollIntoView({ block: 'center', inline: 'center' }); };
  return [h('h2', {}, list.length ? `${PLURAL(list.length, 'point')} à compléter` : 'Rien à compléter'),
    list.map(([id, text, keep]) => h('div', { class: 'qg-issue' }, h('button', { type: 'button', class: 'linkbtn', onclick: see(id) }, text),
      keep && btn('Réunir', { small: true, onclick: () => edit((Q) => { const d = M.sameTold(db, Q).find((y) => y.drop === id); M.mergeSteps(db, Q, keep, id, d.name); }) }))),
    h('h2', {}, paths.length ? (paths.length > 1 ? `${paths.length} parcours possibles` : 'Un seul parcours') : 'Aucun parcours'),
    paths.length > 0 && h('p', { class: 'muted' }, 'Clique un parcours pour l’allumer dans le graphe.'),
    paths.map((r, i) => h('div', { class: `qg-path${i === E.path ? ' on' : ''}`, ...press(() => { E.path = i === E.path ? -1 : i; draw(); }) },
      r.names.length > 0 && h('div', {}, r.names.join(' → ')), h('div', { class: 'muted' }, PLURAL(r.steps, 'étape')),
      r.needs.length > 0 && h('div', {}, h('span', { class: 'muted' }, 'À fournir : '), M.total(r.needs).map(itemText).join(', ')),
      h('div', { class: 'qg-chips' }, r.gains.length ? M.total(r.gains).map((g) => h('span', { class: 'chip hi' }, itemText(g))) : h('span', { class: 'muted' }, 'Aucune récompense'))))];
}

// ── Un besoin ou une récompense ──
function itemForm(o, key, old, x) {
  const g = old ? { ...old } : { id: M.uid(), n: null, old: false, kind: key === 'needs' ? 'item' : 'xp', target: null, quantity: null, class: null, ...(key === 'gains' ? { faction: null, pool: null, variant: null, quest_item: null } : {}) };
  let unlock = created(g) || '';
  const body = h('div', { class: 'qg-form' });
  const listOf = (name) => live('lists').filter((l) => l.list === name).map((l) => [l.value, l.label || l.value]);
  const draw = () => {
    const versions = key === 'gains' && g.kind === 'item' ? live('item_variants').filter((v) => v.item === g.target) : [];
    fill(body, h('div', { class: 'qg-chips' }, (key === 'needs' ? NEEDS : GAINS).map((k) => btn(KIND[k], { small: true, variant: k === g.kind ? 'primary' : 'default', onclick: () => { Object.assign(g, { kind: k, target: null, ...(key === 'gains' ? { variant: null } : {}) }); draw(); } }))),
      !['skill', 'class', 'map', 'quest'].includes(g.kind) && field('Quantité', h('input', { type: 'number', min: 0, value: g.quantity ?? '', oninput: (e) => { g.quantity = e.target.value === '' ? null : Math.round(Number(e.target.value)); } })),
      TARGET[g.kind] && group(KIND[g.kind], refPicker(TARGET[g.kind], g.target && get(TARGET[g.kind], [g.target]) ? g.target : null, (v) => { g.target = v; if (g.kind === 'item') draw(); })),
      g.kind === 'quest' && field('ou une quête pas encore dans la base', h('input', { type: 'text', value: unlock, placeholder: 'Nom de la quête', oninput: (e) => { unlock = e.target.value; } })),
      g.kind === 'class' && field('Classe obtenue', select(g.target, [['', '—'], ...listOf('classes')], (v) => { g.target = v || null; })),
      versions.length > 0 && field('Version', select(g.variant, [['', 'Celle de la faction du joueur'], ...versions.map((v) => [v.variant, v.variant])], (v) => { g.variant = v || null; })),
      field('Seulement pour la classe', select(g.class, [['', 'Toutes'], ...listOf('classes')], (v) => { g.class = v || null; })),
      key === 'gains' && [
        field('Seulement pour la faction', select(g.faction, [['', 'Toutes'], ...live('factions').map((f) => [f.id, f.name])], (v) => { g.faction = v || null; })),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: g.pool != null, onchange: (e) => {
          const mine = o.gains.find((y) => y.pool != null)?.pool;
          const used = E.Q.nodes.flatMap((y) => [y, ...y.outs]).flatMap((y) => y.gains).map((y) => y.pool ?? -1);
          g.pool = e.target.checked ? mine ?? Math.max(-1, ...used) + 1 : null;
        } }), 'Tirée au hasard parmi les autres « au hasard »'),
        g.kind === 'item' && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: g.quest_item === 1, onchange: (e) => { g.quest_item = e.target.checked ? 1 : null; } }), 'Objet donné pour la quête, pas gardé'),
      ]);
  };
  draw();
  modal(h('h2', {}, key === 'needs' ? (o === x ? 'Ce qu’il faut' : 'Ce que coûte cette option') : 'Ce que ça donne'), body, (close) => h('div', { class: 'actions' },
    old && btn('Retirer', { danger: true, onclick: () => { close(); edit(() => { o[key].splice(o[key].findIndex((y) => y.id === old.id), 1); }); } }),
    btn('Annuler', { onclick: close }),
    btn(old ? 'Valider' : 'Ajouter', { variant: 'primary', onclick: () => {
      const name = g.kind === 'quest' && unlock.trim();
      if (!name && (TARGET[g.kind] || g.kind === 'class') && !g.target) return toast(`Choisis : ${KIND[g.kind].toLowerCase()}`, true);
      close();
      edit((Q) => {
        if (name) {
          const known = live('quests').find((q) => q.name === name) ?? Q.creates.find((c) => c.name === name);
          if (known) g.target = known.id;
          else {
            g.target = M.questId({ rows: (t) => (t === 'quests' ? [...db.rows(t), ...Q.creates, { id: M.slug(Q.name) }] : db.rows(t)) }, name);
            Q.creates.push({ id: g.target, name });
          }
        }
        if (['skill', 'class', 'map', 'quest'].includes(g.kind)) g.quantity = null;
        if (old) o[key][o[key].findIndex((y) => y.id === old.id)] = g;
        else o[key].push(g);
      });
    } })));
}

// ── Page ──
function bars() {
  const left = M.issues(db, E.Q).length;
  const can = T('quests').write === 'contributor' || S.me.role === 'admin';
  const tab = (id, label) => btn(label, { small: true, variant: E.tab === id ? 'primary' : 'default', onclick: () => { E.tab = id; draw(); } });
  fill(E.tabs, tab('edit', 'Modifier'), tab('info', 'Quête et PNJ'), tab('play', 'Jouer'), tab('check', `Vérifier${left ? ` (${left})` : ''}`));
  const back = (from, to) => () => { to.push(M.copy(E.Q)); E.Q = from.pop(); E.trail = []; E.path = -1; draw(); };
  const dirty = drafts.has(E.key);
  fill(E.tools,
    btn('Annuler', { small: true, icon: 'undo', disabled: !E.undo.length, onclick: back(E.undo, E.redo) }),
    btn('Rétablir', { small: true, icon: 'right', disabled: !E.redo.length, onclick: back(E.redo, E.undo) }),
    h('span', { class: 'spacer' }),
    !E.list && [btn('−', { small: true, title: 'Dézoomer', onclick: () => zoom(E.zoom - 0.1) }), h('span', { class: 'qg-zoom muted' }, `${Math.round(E.zoom * 100)} %`), btn('+', { small: true, title: 'Zoomer', onclick: () => zoom(E.zoom + 0.1) }),
      btn('Tout voir', { small: true, onclick: () => zoom(Math.min(E.view.clientWidth / E.width, E.view.clientHeight / E.height, 1)) })],
    btn(E.list ? 'Voir en graphe' : 'Voir en liste', { small: true, onclick: () => { E.list = !E.list; E.fitted = false; draw(); } }));
  fill(E.head, h('h1', {}, E.Q.name || 'Nouvelle quête'), mappedChip(E.Q),
    S.me.role === 'admin' && btn(E.Q.mapped === 1 ? 'Repasser en WIP' : 'Valider la fiche', { small: true, icon: E.Q.mapped === 1 ? 'edit' : 'check', onclick: () => edit((Q) => { Q.mapped = Q.mapped === 1 ? null : 1; }) }),
    dirty && h('span', { class: 'chip warn' }, 'pas enregistrée'),
    !dirty && S.undo?.quest && S.me.role === 'admin' && btn('Annuler le dernier enregistrement', { icon: 'undo', onclick: undoLast }),
    dirty && btn('Tout abandonner', { onclick: async () => { if (await confirmBox('Abandonner les modifications ?', 'Tout ce qui n’est pas enregistré sur cette quête sera perdu.', 'Abandonner')) { drafts.delete(E.key); route(); } } }),
    btn('Enregistrer tout', { variant: 'primary', disabled: !dirty || !can, onclick: save }));
}
function panel() {
  const x = E.sel && found(E.sel);
  fill(E.panel, E.tab === 'info' ? infoPanel() : E.tab === 'play' ? playPanel() : E.tab === 'check' ? checkPanel()
    : !x ? [h('h2', {}, 'Rien de sélectionné'), h('p', { class: 'muted' }, 'Clique un bloc ou une réponse pour voir et modifier toutes ses données. « + » insère une étape. Le point au bout d’une flèche se tire vers un autre bloc.')]
      : x.outs ? stepPanel(x) : answerPanel(x));
}
function draw() {
  if (!E.view?.isConnected) {
    Object.assign(E, { head: h('div', { class: 'head' }), tools: h('div', { class: 'qg-tools' }), view: h('div', { onpointerdown: grab }), tabs: h('div', { class: 'qg-tools' }), panel: h('div', { class: 'card qg-panel' }) });
    E.view.addEventListener('wheel', (e) => { if (e.ctrlKey && !E.list) { e.preventDefault(); zoom(E.zoom * (1 - e.deltaY * 0.01)); } }, { passive: false });
    fill($view(), h('div', { class: 'crumb' }, icon('back', 14), h('a', { href: '#/t/quests' }, 'Quêtes'), E.Q.id && [' · ', h('a', { href: linkTo('quests', { id: E.Q.id }) }, 'Fiche')]),
      E.head, h('div', { class: 'qg-app' }, h('section', {}, E.tools, E.view), h('aside', {}, E.tabs, E.panel)));
  }
  paint();
  panel();
  bars();
}
async function save() {
  const ops = pending();
  const done = () => { drafts.delete(E.key); };
  if (!E.Q.name.trim()) return toast('Donne un nom à la quête', true);
  if (!ops.length) { done(); return route(); }
  if (ops.length > 200) return toast(`Trop de changements d’un coup (${ops.length} lignes, 200 au plus) : enregistre en plusieurs fois.`, true);
  const empty = E.Q.nodes.some((x) => x.ask && x.outs.some((o) => !o.label.trim()));
  if (empty) { E.tab = 'check'; draw(); return toast('Une option n’a pas de texte', true); }
  const { quest } = M.changes(db, E.base, E.Q);
  try {
    const r = await write(ops);
    done();
    await sync();
    S.undo = { since: r.seq - r.changes, message: `Quête « ${E.Q.name} »`, quest };
    toast(`Enregistré : ${PLURAL(ops.length, 'ligne')}`);
    if (E.key === quest) route();
    else location.hash = `#/quest/${encodeURIComponent(quest)}`;
  } catch (e) {
    toast(`${e.message}${e.op != null ? ` (${ops[e.op]?.table}${e.field ? `, ${e.field}` : ''})` : ''}`, true);
  }
}
