// « À vérifier » : une décision à la fois, avec tout ce que la base sait de la ligne pour la prendre.
import {
  S, T, IMAGE_FIELDS, TABLE_ICON, api, btn, checkHref, columnsOf, confirmBox, display, duplicates, fieldLabel, fill, fmtDate, gameChanges,
  get, gvKey, gvValue, h, icon, inputFor, itemVersions, keyObj, keyOf, linkTo, live, mapCells, mergeRows, onMap, overview, placesOf,
  questWalkthrough, refFields, refLabel, refPicker, renderNav, rewardList, route, rowSet, sync, tableLabel, thumb, title, toast, toCheck,
  usages, valueNode, warpLabel, write, $view,
} from './app.js';

const KINDS = { cells: 'Cases d’une carte', place: 'Position', step: 'Place dans une quête', value: 'Valeur', check: 'Déduit par un outil', dup: 'Doublon possible' };
const PLACE = { npcs: ['map', 'x', 'y'], warps: ['to_map', 'to_x', 'to_y'] };
const isAdmin = () => S.me.role === 'admin';

// ── File d'attente ──
/** Everything waiting for a person; reports asking the same question are one item. */
export function reviewItems() {
  const groups = new Map();
  for (const g of gameChanges()) {
    const row = get(g.row_table, JSON.parse(g.row_key));
    let kind = 'value';
    let about = `${g.row_table}|${g.row_key}`;
    if (row && g.row_table === 'maps' && (g.field === 'blocked' || g.field === 'free')) kind = 'cells';
    else if (row && PLACE[g.row_table]?.includes(g.field)) kind = 'place';
    else if (row && g.row_table === 'quest_rewards' && g.field === 'step') {
      kind = 'step';
      about = `${row.quest}|${row.step}|${g.value}`;
    }
    const id = `${kind}|${g.source}|${about}`;
    const item = groups.get(id) || groups.set(id, { id, kind, table: g.row_table, row, source: g.source, reports: [] }).get(id);
    item.reports.push(g);
  }
  return [...groups.values(),
    ...toCheck().map(({ table, row }) => ({ id: `check|${table}|${keyOf(table, row)}`, kind: 'check', table, row })),
    ...duplicates().map((d) => ({ id: `dup|${d.table}|${keyOf(d.table, d.a)}|${keyOf(d.table, d.b)}`, kind: 'dup', table: d.table, row: d.a, pair: d }))];
}
const nameOf = (x) => {
  if (!x.row) return x.reports[0].row_key;
  if (x.kind === 'step') return refLabel('quests', x.row.quest);
  if (x.table === 'dialogs') return `${refLabel('npcs', x.row.npc)} : « ${x.row.text.slice(0, 40)}… »`;
  return title(x.table, x.row);
};
const shown = (kind) => reviewItems().filter((x) => !kind || x.kind === kind);
const kindNow = () => (location.hash.startsWith('#/same') ? 'dup' : new URLSearchParams(location.hash.split('?')[1] || '').get('kind'));

function go(step) {
  const list = shown(kindNow());
  if (!list.length) return;
  const at = Math.max(0, list.findIndex((x) => x.id === S.review));
  S.review = list[(at + step + list.length) % list.length].id;
  route();
}
document.addEventListener('keydown', (e) => {
  if (!/^#\/(check|same)/.test(location.hash) || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector('.modal-back')) return;
  if (e.key === 'ArrowRight') go(1);
  if (e.key === 'ArrowLeft') go(-1);
});

/** Runs a decision, moves to the next item, and lets it be undone. `run` returns the number of the change before it. */
async function decide(item, message, run) {
  const list = shown(kindNow());
  const at = list.findIndex((x) => x.id === item.id);
  const next = list[at + 1]?.id ?? list[0]?.id;
  try {
    const since = await run();
    await sync();
    S.review = next;
    S.undo = since == null ? null : { since, message };
    toast(message);
    route();
  } catch (e) {
    toast(e.message, true);
  }
}
const send = (ops) => async () => {
  const r = await write(ops);
  return r.changes ? r.seq - r.changes : null;
};
export async function undoLast() {
  try {
    const r = await api('POST', '/v1/admin/undo', { contributor: S.me.id, since: S.undo.since });
    S.undo = null;
    await sync();
    toast(r.skipped.length ? `Annulé, sauf ${r.skipped.length} modification(s) : ${r.skipped[0].reason}` : 'Décision annulée', r.skipped.length > 0);
    route();
  } catch (e) {
    toast(e.message, true);
  }
}
const closeReports = (reports) => reports.map((g) => ({ table: 'game_values', key: gvKey(g), set: { open: false } }));
const forApi = (table, field, v) => (T(table).fields[field]?.type === 'bool' && v != null ? !!v : v ?? null);
const checked = (table, row, set = {}) => ({ table, key: keyObj(table, row), set: { ...set, to_check: null } });

// ── Page ──
export function reviewView() {
  renderNav('check');
  const kind = kindNow();
  const all = reviewItems();
  const list = all.filter((x) => !kind || x.kind === kind);
  const at = Math.max(0, list.findIndex((x) => x.id === S.review));
  const item = list[at];
  S.review = item?.id;
  const counts = Object.keys(KINDS).map((k) => [k, all.filter((x) => x.kind === k).length]).filter(([, n]) => n);
  const undo = S.undo && isAdmin() && btn('Annuler la dernière décision', { icon: 'undo', title: S.undo.message, onclick: undoLast });
  const head = [
    h('div', { class: 'head' }, h('h1', {}, 'À vérifier'), h('span', { class: 'sub' }, list.length ? `${at + 1} sur ${list.length}` : ''), undo),
    counts.length > 0 && h('div', { class: 'chips' }, h('a', { href: '#/check', class: `chip${kind ? '' : ' hi'}` }, `Tout ${all.length}`),
      counts.map(([k, n]) => h('a', { href: `#/check?kind=${k}`, class: `chip${k === kind ? ' hi' : ''}` }, `${KINDS[k]} ${n}`)))];
  if (!item) return fill($view(), head, h('div', { class: 'banner' }, 'Rien à vérifier.'));

  const actions = h('div', { class: 'review-actions' });
  /** The item's own buttons, between the two that move through the list. */
  const setActions = (...own) => fill(actions, btn('Précédent', { icon: 'back', onclick: () => go(-1) }), h('span', { class: 'spacer' }),
    ...own, btn('Passer', { onclick: () => go(1) }));
  setActions();
  const body = h('div');
  fill($view(), head,
    h('div', { class: 'entry' }, h('div', { class: 'titles' }, h('h1', {}, nameOf(item)),
      h('div', { class: 'sub' }, icon(TABLE_ICON[item.table] || 'link', 14), tableLabel(item.table), h('span', { class: 'chip hi' }, KINDS[item.kind]),
        item.source && h('span', { class: 'chip' }, `vu par ${item.source}`),
        item.row && h('a', { href: checkHref(item.table, item.row) }, 'Ouvrir la fiche')))),
    item.reports && !isAdmin() && h('div', { class: 'banner warn' }, 'Seul un admin peut trancher ce cas.'),
    body, actions);
  if (!item.row) return goneView(item, body, setActions);
  ({ cells: cellsView, place: placeView, step: stepView, value: valueView, check: checkOne, dup: dupView })[item.kind](item, body, setActions);
}
const primary = (label, onclick, disabled = false) => btn(label, { icon: 'check', variant: 'primary', disabled, onclick });
const keepOurs = (item) => btn('Garder la nôtre', { disabled: !isAdmin(), onclick: () => decide(item, 'Notre valeur est gardée', send(closeReports(item.reports))) });

function goneView(item, body, setActions) {
  fill(body, h('div', { class: 'banner' }, 'Cette ligne n’existe plus dans la base.'));
  setActions(primary('Classer', () => decide(item, 'Classé', send(closeReports(item.reports))), !isAdmin()));
}

// ── Tout ce que la base sait d'une ligne ──
const filled = (v) => v != null && v !== '';
/** Every field of a row, its images and what is linked to it. `hot`: the fields to decide on. */
function dossier(table, row, { hot = new Set(), heading = title(table, row), links = true } = {}) {
  const fields = Object.keys({ ...T(table).fields, ...(T(table).content ? S.schema.content_fields : {}) }).filter((f) => f !== 'to_check');
  const images = fields.filter((f) => IMAGE_FIELDS.has(f) && row[f]);
  const text = fields.filter((f) => !IMAGE_FIELDS.has(f) && (filled(row[f]) || hot.has(f)));
  const empty = fields.filter((f) => !filled(row[f]) && !hot.has(f));
  const used = links ? usages(table, row).filter((u) => u.rows.length) : [];
  return h('div', { class: 'card dossier' },
    h('div', { class: 'card-head' }, icon(TABLE_ICON[table] || 'link', 14), h('h3', {}, h('a', { href: linkTo(table, row) }, heading)), h('span', { class: 'chip' }, tableLabel(table))),
    h('div', { class: 'body' },
      images.length > 0 && h('div', { class: 'dossier-images' }, images.map((f) => h('figure', { class: hot.has(f) ? 'hot' : '' }, bigImage(row[f], table), h('figcaption', {}, fieldLabel(f))))),
      h('table', {}, h('tbody', {}, text.map((f) => h('tr', { class: hot.has(f) ? 'hot' : '' },
        h('td', { class: 'muted' }, fieldLabel(f)), h('td', {}, f === 'seen_at' ? fmtDate(row[f]) : filled(row[f]) ? valueNode(table, f, row) : '(vide)'))),
      row.source && h('tr', {}, h('td', { class: 'muted' }, 'Source'), h('td', {}, row.source)))),
      empty.length > 0 && h('p', { class: 'muted' }, 'Non renseigné : ', empty.map((f) => fieldLabel(f).toLowerCase()).join(', ')),
      used.map((u) => h('div', { class: 'linked' }, h('h4', {}, `${tableLabel(u.table)} (${u.rows.length})`),
        h('ul', {}, u.rows.slice(0, 8).map((r) => h('li', {}, h('a', { href: linkTo(u.table, r) }, linkedText(u, r))))),
        u.rows.length > 8 && h('span', { class: 'muted' }, `et ${u.rows.length - 8} autres`)))));
}
function linkedText(u, r) {
  const skip = new Set([u.field, ...Object.keys(u.parentCols || {})]);
  const parts = columnsOf(u.table).filter((c) => !skip.has(c) && !IMAGE_FIELDS.has(c) && filled(r[c]))
    .map((c) => (T(u.table).fields[c]?.type === 'int' || T(u.table).fields[c]?.type === 'bool' ? `${fieldLabel(c)} ${display(u.table, c, r[c], r)}` : display(u.table, c, r[c], r)));
  const text = parts.join(' · ') || title(u.table, r);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}
function bigImage(path, table) {
  const box = thumb(path, 128, TABLE_ICON[table]);
  box.classList.add('big');
  return box;
}
/** A row with its surroundings: the rows it names, and its place on a map or in a quest. */
function context(table, row, hot) {
  const named = [...new Map(refFields(table).filter((f) => filled(row[f.name]) && (!f.when || row[f.when[0]] === f.when[1]))
    .map((f) => [`${f.target}|${row[f.name]}`, [f.target, get(f.target, [row[f.name]])]])).values()]
    .filter(([t, r]) => r && !['events', 'event_editions', 'zones', 'factions', 'quests'].includes(t));
  const quest = table !== 'quests' && row.quest && get('quests', [row.quest]);
  const place = table === 'maps' ? null : table === 'items' ? itemVersions(row) : overview(table, row, new URLSearchParams());
  return [h('div', { class: 'section dossiers' }, dossier(table, row, { hot }), named.map(([t, r]) => dossier(t, r, { links: t === 'items' }))),
    place, quest && questWalkthrough(quest)];
}

// ── Valeurs et images ──
function valueView(item, body, setActions) {
  const { table, row, reports } = item;
  const choice = {};
  const other = { ...row };
  const history = api('GET', `/v1/history?table=${table}&key=${encodeURIComponent(keyOf(table, row))}&limit=200`).then((r) => r.changes).catch(() => []);
  const show = (g, v) => (IMAGE_FIELDS.has(g.field) && v ? [bigImage(v, table), h('span', { class: 'mono muted' }, v)]
    : h('div', { class: 'bigval' }, display(table, g.field, v, row) || '(vide)'));
  const actions = () => {
    const done = reports.every((g) => choice[g.field]);
    setActions(reports.length === 1 ? null : keepOurs(item), primary(reports.length > 1 ? `Enregistrer les ${reports.length} choix` : 'Enregistrer ce choix', () => {
      const set = {};
      for (const g of reports) {
        if (choice[g.field] === 'tool') set[g.field] = forApi(table, g.field, gvValue(g.value));
        if (choice[g.field] === 'other') set[g.field] = forApi(table, g.field, other[g.field]);
      }
      decide(item, Object.keys(set).length ? 'Valeur enregistrée' : 'Notre valeur est gardée',
        send([...(Object.keys(set).length ? [{ table, key: keyObj(table, row), set }] : []), ...closeReports(reports)]));
    }, !done || !isAdmin()));
  };
  const field = (g) => {
    const box = h('div', { class: 'section' });
    const draw = () => {
      const pick = (what) => () => { choice[g.field] = what; draw(); actions(); };
      const long = g.value.startsWith('#');
      const by = h('div', { class: 'muted' });
      history.then((changes) => {
        const c = changes.find((x) => x.field === g.field);
        if (c) fill(by, `${S.who.get(c.contributor) || 'base initiale'}, le ${fmtDate(c.at)}`);
      });
      const option = (what, label, ...content) => h('button', { type: 'button', class: `card option${choice[g.field] === what ? ' picked' : ''}`, onclick: pick(what) }, h('h3', {}, label), content);
      fill(box, h('h2', {}, fieldLabel(g.field)), h('div', { class: 'options' },
        option('ours', 'Notre valeur', show(g, row[g.field]), by),
        long ? h('div', { class: 'card option' }, h('h3', {}, `Vu par ${g.source}`), 'Trop long pour être gardé : ouvre la fiche pour comparer.')
          : option('tool', `Vu par ${g.source}`, show(g, gvValue(g.value)), h('div', { class: 'muted' }, g.seen_at && `le ${fmtDate(g.seen_at)}`,
            g.previous && !g.previous.startsWith('#') && ` · disait avant : ${display(table, g.field, gvValue(g.previous), row) || '(vide)'}`))),
      h('details', { open: choice[g.field] === 'other' }, h('summary', {}, 'Mettre une autre valeur'),
        inputFor(table, g.field, T(table).fields[g.field] || S.schema.content_fields[g.field], other[g.field], other, (v) => {
          other[g.field] = v;
          choice[g.field] = 'other';
          box.querySelectorAll('.option').forEach((o) => o.classList.remove('picked'));
          actions();
        })));
    };
    draw();
    return box;
  };
  fill(body, reports.map(field), context(table, row, new Set(reports.map((g) => g.field))));
  actions();
}

// ── Cartes ──
const WORD = { blocked: 'bloquée', free: 'libre', unseen: 'pas encore vue' };
/** One state per cell: blocked, free or unseen. */
function cellStates(map, blocked, free) {
  const out = Array(map.width * map.height).fill('unseen');
  for (const [state, bits] of [['free', free], ['blocked', blocked]]) if (bits) for (const [x, y] of mapCells(map, bits)) out[y * map.width + x] = state;
  return out;
}
function bitmap(states, state) {
  const bytes = new Uint8Array(Math.ceil(states.length / 8));
  states.forEach((s, i) => { if (s === state) bytes[i >> 3] |= 1 << (i & 7); });
  return bytes.some((b) => b) ? btoa(String.fromCharCode(...bytes)) : null;
}
/** The map's image under one clickable cell per square; `look(i)` gives a cell's class and text. */
function cellBoard(map, look, onCell) {
  const [W, H] = [map.width, map.height];
  const el = h('div', { class: `map review-map${map.image ? '' : ' noimg'}`, style: { aspectRatio: `${W} / ${H}`, maxWidth: `calc(70vh * ${W / H})` } });
  if (map.image) {
    const img = h('img', { src: '/img/' + map.image, alt: '' });
    img.addEventListener('error', () => { img.remove(); el.classList.add('noimg'); });
    el.append(img);
  }
  const at = onMap(map.id);
  const names = new Map();
  const put = (r, kind, text) => { if (r.x != null) (names.get(r.y * W + r.x) || names.set(r.y * W + r.x, []).get(r.y * W + r.x)).push([kind, text]); };
  at.npcs.forEach((n) => put(n, 'npc', n.name));
  at.warps.forEach((w) => put(w, 'warp', warpLabel(w)));
  at.spawns.forEach((s) => put(s, 'mob', refLabel('mobs', s.mob)));
  for (let i = 0; i < W * H; i++) {
    const [x, y] = [i % W, Math.floor(i / W)];
    const { cls, text } = look(i);
    const here = names.get(i) || [];
    el.append(h('div', { class: `rcell ${cls}`, 'data-cell': i, title: [`(${x}, ${y}) ${text}`, ...here.map(([, t]) => t)].join('\n'), onclick: () => onCell(x, y, i),
      style: { left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, width: `${100 / W}%`, height: `${100 / H}%` } }, here[0] && h('span', { class: `sw ${here[0][0]}` })));
  }
  return el;
}
/** Compares two states of a map's cells and lets a person set each one. */
function cellsEditor(item, body, setActions, { map, before, after, names, save, keep, asIs }) {
  const cells = [...after];
  const changed = before.map((s, i) => (s !== after[i] ? i : -1)).filter((i) => i >= 0);
  const clash = changed.filter((i) => before[i] !== 'unseen' && after[i] !== 'unseen').length;
  let mode = 'diff';
  const box = h('div', { class: 'section' });
  const n = (k, one, many) => `${k} ${k > 1 ? many : one}`;
  const draw = () => {
    const look = (i) => {
      const s = mode === 'before' ? before[i] : mode === 'after' ? after[i] : cells[i];
      return { cls: mode === 'image' ? '' : mode === 'diff' && s !== before[i] ? `new-${s}` : s, text: WORD[s] };
    };
    const edits = cells.map((s, i) => (s !== before[i] || changed.includes(i) ? i : -1)).filter((i) => i >= 0);
    const light = (i, on) => box.querySelector(`[data-cell="${i}"]`)?.classList.toggle('light', on);
    fill(box, h('p', {}, changed.length ? `${n(changed.length, 'case diffère', 'cases diffèrent')}, dont ${clash} en contradiction. ` : 'Plus aucune case ne diffère. ',
      'Clique sur une case pour la passer de bloquée à libre, puis à pas encore vue.'),
    h('div', { class: 'mapwrap' }, h('div', {},
      h('div', { class: 'exits' }, [['diff', 'Différences'], ['before', names[0]], ['after', names[1]], ['image', 'Image seule']]
        .map(([m, label]) => btn(label, { small: true, variant: m === mode ? 'primary' : 'default', onclick: () => { mode = m; draw(); } }))),
      cellBoard(map, look, (x, y, i) => { cells[i] = { blocked: 'free', free: 'unseen', unseen: 'blocked' }[cells[i]]; mode = 'diff'; draw(); }),
      h('div', { class: 'legend muted' }, [['new-blocked', 'devient bloquée'], ['new-free', 'devient libre'], ['new-unseen', 'redevient inconnue'], ['blocked', 'bloquée'], ['unseen', 'pas encore vue']]
        .map(([c, label]) => h('span', {}, h('span', { class: `sw cell-key ${c}` }), ` ${label}`)),
      ['npc', 'warp', 'mob'].map((c) => h('span', {}, h('span', { class: `sw ${c}` }), ` ${{ npc: 'PNJ', warp: 'sortie', mob: 'monstre' }[c]}`)))),
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h3', {}, 'Changements')), h('ul', { class: 'hist changes' }, edits.map((i) => h('li', {
      class: cells[i] === before[i] ? 'off' : '', title: 'Refuser ou reprendre cette case', onmouseenter: () => light(i, true), onmouseleave: () => light(i, false),
      onclick: () => { cells[i] = cells[i] !== before[i] ? before[i] : after[i]; mode = 'diff'; draw(); },
    }, `(${i % map.width}, ${Math.floor(i / map.width)}) ${WORD[before[i]]} → `, h('b', {}, WORD[cells[i] === before[i] ? after[i] : cells[i]])))))));
    const total = cells.filter((s, i) => s !== before[i]).length;
    setActions(keep, primary(asIs && cells.every((s, i) => s === after[i]) ? asIs : `Enregistrer la carte (${n(total, 'changement', 'changements')})`, () => save(cells), item.reports && !isAdmin()));
  };
  draw();
  fill(body, box, context('maps', map, new Set()));
}
const cellSet = (map, cells) => {
  const now = cellStates(map, map.blocked, map.free);
  return cells.some((s, i) => s !== now[i]) ? { blocked: bitmap(cells, 'blocked'), free: bitmap(cells, 'free') } : {};
};
function cellsView(item, body, setActions) {
  const { row: map, reports } = item;
  if (!map.width || !map.height) return valueView(item, body, setActions);
  const seen = Object.fromEntries(reports.map((g) => [g.field, g.value.startsWith('#') ? null : gvValue(g.value)]));
  const before = cellStates(map, map.blocked, map.free);
  const tool = cellStates(map, seen.blocked, seen.free);
  cellsEditor(item, body, setActions, {
    map, before, after: before.map((s, i) => (tool[i] === 'unseen' ? s : tool[i])), names: ['Notre carte', `Vue par ${item.source}`], keep: keepOurs(item),
    save: (cells) => {
      const set = cellSet(map, cells);
      decide(item, 'Carte enregistrée', send([...(Object.keys(set).length ? [{ table: 'maps', key: { id: map.id }, set }] : []), ...closeReports(reports)]));
    },
  });
}
/** A map marked « semble avoir changé »: its cells before and after the import that marked it. */
async function changedMap(item, body, setActions) {
  const map = item.row;
  fill(body, h('p', { class: 'muted' }, 'Chargement…'));
  const { changes } = await api('GET', `/v1/history?table=maps&key=${encodeURIComponent(keyOf('maps', map))}&limit=300`);
  if (S.review !== item.id || !body.isConnected) return;
  const mark = changes.find((c) => c.field === 'to_check' && c.new);
  const old = { blocked: map.blocked, free: map.free };
  for (const c of changes) if (mark && c.batch === mark.batch && c.field in old) old[c.field] = c.old;
  cellsEditor(item, body, setActions, {
    map, before: cellStates(map, old.blocked, old.free), after: cellStates(map, map.blocked, map.free), names: ['Avant', 'Maintenant'], asIs: 'C’est vérifié',
    save: (cells) => decide(item, 'Carte vérifiée', send([checked('maps', map, cellSet(map, cells))])),
  });
  body.prepend(h('div', { class: 'banner warn' }, map.to_check));
}
function placeView(item, body, setActions) {
  const { table, row, reports } = item;
  const [fm, fx, fy] = PLACE[table];
  const seen = Object.fromEntries(reports.map((g) => [g.field, gvValue(g.value)]));
  const at = (r) => ({ map: r[fm], x: r[fx], y: r[fy] });
  const ours = at(row);
  const tool = at({ ...row, ...seen });
  const same = (a, b) => a && a.map === b.map && a.x === b.x && a.y === b.y;
  const text = (p) => `${refLabel('maps', p.map) || 'carte inconnue'} (${p.x ?? '?'}, ${p.y ?? '?'})`;
  let picked = null;
  let mapId = ours.map ?? tool.map;
  const box = h('div', { class: 'section' });
  const draw = () => {
    const map = get('maps', [mapId]);
    const is = (p, i) => p && p.map === mapId && p.x != null && p.y * map.width + p.x === i;
    fill(box, h('p', {}, 'Choisis une des deux positions, ou clique sur la bonne case.'),
      h('div', { class: 'options' }, [['Notre position', ours, 'ours'], [`Vue par ${item.source}`, tool, 'tool']].map(([label, p, cls]) => h('button', {
        type: 'button', class: `card option${same(picked, p) ? ' picked' : ''}`, onclick: () => { picked = p; mapId = p.map ?? mapId; draw(); },
      }, h('h3', {}, h('span', { class: `sw cell-key at-${cls}` }), ` ${label}`), h('div', { class: 'bigval' }, text(p))))),
      ours.map !== tool.map && h('div', { class: 'exits section' }, [ours.map, tool.map].filter(Boolean).map((m) => btn(refLabel('maps', m), { small: true, icon: 'map', variant: m === mapId ? 'primary' : 'default', onclick: () => { mapId = m; draw(); } }))),
      map?.width && map.height ? h('div', { class: 'section' }, cellBoard(map, (i) => ({ cls: [is(ours, i) && 'at-ours', is(tool, i) && 'at-tool', is(picked, i) && 'at-picked'].filter(Boolean).join(' '), text: '' }),
        (x, y) => { picked = { map: mapId, x, y }; draw(); })) : h('div', { class: 'banner' }, 'Dimensions de la carte inconnues.'));
    setActions(primary(picked ? `Enregistrer ${text(picked)}` : 'Choisis une position', () => {
      const set = Object.fromEntries([[fm, picked.map], [fx, picked.x], [fy, picked.y]].filter(([f, v]) => (v ?? null) !== (row[f] ?? null)));
      decide(item, 'Position enregistrée', send([...(Object.keys(set).length ? [{ table, key: keyObj(table, row), set }] : []), ...closeReports(reports)]));
    }, !picked || !isAdmin()));
  };
  draw();
  fill(body, box, context(table, row, new Set(reports.map((g) => g.field))));
}

// ── Place dans une quête ──
/** A quest in order, with what is said and given at each step, and `payload` at the chosen one. `step` null: on accepting. */
function questFlow(quest, { picked, payload, marks = [], onPick, hide = () => false }) {
  const of = (t) => live(t).filter((r) => r.quest === quest);
  const steps = of('quest_steps').sort((a, b) => a.step - b.step);
  const block = (step, head) => {
    const at = (r) => (r.step ?? null) === step && !hide(r);
    const said = of('dialog_places').filter(at).map((p) => get('dialogs', [p.npc, p.dialog])).filter((d) => d && !d.deleted);
    const given = of('quest_rewards').filter(at);
    const needs = step === null ? [] : of('quest_step_needs').filter(at);
    const mark = marks.filter(([s]) => (s ?? null) === step).map(([, label]) => label).join(', ');
    return h('li', { class: 'qstep' }, h('div', { class: 'qhead' }, step !== null && h('span', { class: 'num' }, step), head),
      needs.length > 0 && h('div', {}, 'Demande : ', needs.map((x) => h('span', { class: 'chip' }, `${x.quantity ?? '?'} × ${display('quest_step_needs', 'target', x.target, x) || display('quest_step_needs', 'kind', x.kind, x)}`))),
      said.map((d) => h('blockquote', {}, h('b', {}, refLabel('npcs', d.npc)), '\n', d.text)),
      given.length > 0 && h('div', {}, 'Donne : ', rewardList(given)),
      h('button', { type: 'button', class: `slot${picked === step ? ' picked' : ''}`, onclick: () => onPick(step) }, picked === step ? payload() : 'Placer ici', mark && h('span', { class: 'muted' }, ` ${mark}`)));
  };
  return h('ol', { class: 'qsteps section' }, block(null, 'En acceptant la quête'), steps.map((s) => block(s.step, s.text || '(étape sans texte)')));
}
function stepView(item, body, setActions) {
  const { row, reports } = item;
  const rows = reports.map((g) => get('quest_rewards', JSON.parse(g.row_key)));
  const mine = new Set(rows);
  const tool = gvValue(reports[0].value) ?? null;
  let picked;
  const flow = h('div');
  const draw = () => {
    fill(flow, questFlow(row.quest, {
      picked, payload: () => rewardList(rows), hide: (r) => mine.has(r), onPick: (s) => { picked = s; draw(); },
      marks: [[row.step, 'selon notre base'], [tool, `selon ${item.source}`]],
    }));
    setActions(primary(picked === undefined ? 'Choisis une étape' : picked === null ? 'Placer à l’acceptation' : `Placer à l’étape ${picked}`, () => decide(item, 'Récompenses placées', send([
      ...rows.filter((r) => (r.step ?? null) !== picked).map((r) => ({ table: 'quest_rewards', key: keyObj('quest_rewards', r), set: { step: picked } })), ...closeReports(reports)])),
    picked === undefined || !isAdmin()));
  };
  fill(body, h('div', { class: 'section' }, h('h2', {}, 'Quand ces récompenses sont-elles données ?'), h('div', {}, rewardList(rows)),
    h('p', { class: 'muted' }, 'Les dialogues de chaque étape disent souvent ce que le joueur reçoit.')), flow, context('quest_rewards', row, new Set(['step'])));
  draw();
}
function dialogPlace(item, body, setActions) {
  const { row } = item;
  const place = placesOf(row)[0];
  let quest = place?.quest ?? null;
  let step = place ? place.step ?? null : undefined;
  const flow = h('div');
  const text = () => h('span', { class: 'said' }, row.text);
  const draw = () => {
    fill(flow, quest && get('quests', [quest]) ? questFlow(quest, { picked: step, payload: text, hide: (r) => r.npc === row.npc && r.dialog === row.dialog, onPick: (s) => { step = s; draw(); },
      marks: place && place.quest === quest ? [[place.step, 'place actuelle']] : [] }) : h('blockquote', {}, row.text));
    const remove = place ? [{ table: 'dialog_places', key: keyObj('dialog_places', place), delete: true }] : [];
    setActions(btn('Hors quête', { onclick: () => decide(item, 'Dialogue hors quête', send([...remove, checked('dialogs', row)])) }),
      primary(quest ? (step === null ? 'Confirmer : propose la quête' : `Confirmer l’étape ${step ?? '?'}`) : 'Choisis une quête', () => {
        const key = { npc: row.npc, dialog: row.dialog, quest };
        const there = get('dialog_places', [row.npc, row.dialog, quest]);
        const moved = there && !there.deleted && (there.step ?? null) === step ? []
          : [{ table: 'dialog_places', key, set: { step, ...(there?.deleted ? { deleted: false } : {}) } }];
        decide(item, 'Dialogue placé', send([...moved, ...(place && place.quest !== quest ? remove : []), checked('dialogs', row)]));
      }, !quest || step === undefined));
  };
  fill(body, h('div', { class: 'banner warn' }, row.to_check), h('div', { class: 'section' }, h('h2', {}, 'Quête où ce dialogue est dit'),
    refPicker('quests', quest, (v) => { quest = v; step = v && v === place?.quest ? place.step ?? null : undefined; draw(); })), flow, context('dialogs', row, new Set()));
  draw();
}

// ── Valeurs déduites ──
function checkOne(item, body, setActions) {
  const { table, row } = item;
  if (table === 'maps' && row.width && row.height) return changedMap(item, body, setActions).catch((e) => toast(e.message, true));
  if (table === 'dialogs' && !row.variant_of) return dialogPlace(item, body, setActions);
  const field = refFields(table).find((f) => f.target === 'items' && (!f.when || row[f.when[0]] === f.when[1]))?.name;
  const named = field ? [...new Set([row[field], ...(row.to_check.match(/[\w:-]+/g) || [])])].map((id) => get('items', [id])).filter((r) => r && !r.deleted) : [];
  if (named.length > 1) return whichItem(item, field, named, body, setActions);

  const draft = { ...row };
  const fields = Object.entries(T(table).fields).filter(([f]) => !T(table).key.includes(f) && f !== 'blocked' && f !== 'free');
  const form = h('div', { class: 'form' });
  const changed = () => fields.map(([f]) => f).filter((f) => forApi(table, f, draft[f]) !== forApi(table, f, row[f]));
  const actions = () => setActions(primary(changed().length ? `Corriger (${changed().length}) et valider` : 'C’est vérifié',
    () => decide(item, 'Vérifié', send([checked(table, row, Object.fromEntries(changed().map((f) => [f, forApi(table, f, draft[f])])))]))));
  const draw = () => fill(form, fields.map(([f, def]) => [h('div', { class: 'lab' }, fieldLabel(f)), h('div', {}, inputFor(table, f, def, draft[f], draft, (v) => {
    draft[f] = v;
    if (fields.some(([, d]) => d.refBy?.field === f)) draw();
    actions();
  }))]));
  draw();
  actions();
  fill(body, h('div', { class: 'banner warn' }, row.to_check),
    h('div', { class: 'card section' }, h('div', { class: 'card-head' }, h('h3', {}, 'Corriger si besoin')), h('div', { class: 'body' }, form)), context(table, row, new Set()));
}
/** A tool read a name several items share: which one is it? */
function whichItem(item, field, items, body, setActions) {
  const { table, row } = item;
  const differ = (r) => new Set(Object.keys(T('items').fields).filter((f) => items.some((o) => (o[f] ?? null) !== (r[f] ?? null))));
  let picked = null;
  const box = h('div', { class: 'dossiers section' });
  const save = () => {
    if (picked.id === row[field]) return decide(item, 'Objet confirmé', send([checked(table, row)]));
    const variant = row.variant && !get('item_variants', [picked.id, row.variant]) ? { variant: null } : {};
    if (!T(table).key.includes(field)) return decide(item, 'Objet corrigé', send([checked(table, row, { [field]: picked.id, ...variant })]));
    // The item is part of the key: the row is made again under the right one.
    const next = { ...row, [field]: picked.id };
    const there = get(table, T(table).key.map((k) => next[k]));
    const make = there && !there.deleted ? [] : [{ table, key: keyObj(table, next), set: { ...rowSet(table, row), ...variant, to_check: null, ...(there ? { deleted: false } : {}) } }];
    decide(item, 'Objet corrigé', send([...make, { table, key: keyObj(table, row), delete: true }]));
  };
  const draw = () => {
    fill(box, items.map((r) => h('div', { class: `choice${picked === r ? ' picked' : ''}` },
      btn(r.id === row[field] ? 'C’est celui-ci (choix actuel)' : 'C’est celui-ci', { variant: picked === r ? 'primary' : 'default', onclick: () => { picked = r; draw(); } }), dossier('items', r, { hot: differ(r) }))));
    setActions(primary(picked ? 'Enregistrer cet objet' : 'Choisis un objet', save, !picked));
  };
  draw();
  fill(body, h('div', { class: 'banner warn' }, row.to_check), h('h2', { class: 'section' }, 'De quel objet s’agit-il ?'), box,
    h('div', { class: 'section dossiers' }, dossier(table, row, { hot: new Set([field]) }),
      refFields(table).filter((f) => f.name !== field && f.target !== 'items' && filled(row[f.name])).map((f) => [f.target, get(f.target, [row[f.name]])]).filter(([, r]) => r)
        .map(([t, r]) => dossier(t, r))));
}

// ── Doublons ──
function dupView(item, body, setActions) {
  const { table, a, b, score } = item.pair;
  const hot = new Set(Object.keys(T(table).fields).filter((f) => (a[f] ?? null) !== (b[f] ?? null)));
  const merge = (keep, drop) => async () => {
    if (await confirmBox('Fusionner', `« ${title(table, drop)} » sera fusionné dans « ${title(table, keep)} » puis supprimé.`, 'Fusionner', false)) {
      decide(item, `Fusionné dans « ${title(table, keep)} »`, () => mergeRows(table, keep, drop));
    }
  };
  const [x, y] = [keyOf(table, a), keyOf(table, b)].sort();
  fill(body, h('p', {}, `Ressemblance : ${Math.round(score * 100)} %. Les champs qui diffèrent sont en surbrillance.`), h('div', { class: 'dossiers pairs' }, dossier(table, a, { hot }), dossier(table, b, { hot })));
  setActions(btn('Différents', { onclick: () => decide(item, 'Notés comme différents', send([{ table: 'same_as', key: { row_table: table, row_key: x, other_key: y }, set: { verdict: 'different' } }])) }),
    btn('Même chose : garder la gauche', { icon: 'check', onclick: merge(a, b) }), btn('Même chose : garder la droite', { icon: 'check', onclick: merge(b, a) }));
}
