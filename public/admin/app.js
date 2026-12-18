// Interface d'administration : un miroir local de la base (via /v1/sync), lu et modifié par l'API.
// Tout le texte venant de la base passe par des nœuds texte : jamais d'innerHTML.

const PAGE = 300;
const THEME_KEY = 'adb_theme';

const TABLE_LABELS = {
  lists: 'Listes', events: 'Événements', event_editions: "Éditions d'événements", updates: 'Mises à jour du jeu',
  zones: 'Zones', maps: 'Cartes', map_variants: 'Variantes de carte', mobs: 'Monstres', npcs: 'PNJ', items: 'Objets',
  skills: 'Compétences', quests: 'Quêtes', recipes: 'Recettes', item_stats: "Bonus d'objets", spawns: 'Apparitions',
  drops: 'Butins', warps: 'Sorties de carte', npc_roles: 'Rôles de PNJ', shop_items: 'Ventes des marchands',
  teleports: 'Téléportations', trainers: 'Compétences enseignées', recipe_ingredients: 'Ingrédients',
  recipe_teachers: 'Maîtres des recettes', quest_givers: 'Donneurs de quête', quest_steps: 'Étapes de quête',
  quest_step_needs: 'Besoins des étapes', quest_rewards: 'Récompenses de quête', quest_choices: 'Choix de quête',
  quest_prereqs: 'Liens entre quêtes', quest_options: 'Options des choix', quest_step_npcs: 'PNJ des étapes',
  factions: 'Factions', item_variants: "Versions d'objets", item_variant_stats: 'Bonus des versions', dialogs: 'Dialogues', dialog_options: 'Réponses aux dialogues',
  dialog_places: 'Places des dialogues',
};
const GROUPS = [
  ['Contenu', ['maps', 'mobs', 'npcs', 'items', 'skills', 'quests', 'recipes', 'factions', 'dialogs', 'zones', 'map_variants', 'item_variants']],
  ['Liens', ['spawns', 'drops', 'warps', 'item_stats', 'item_variant_stats', 'npc_roles', 'shop_items', 'teleports', 'trainers', 'dialog_options', 'dialog_places',
    'recipe_ingredients', 'recipe_teachers', 'quest_givers', 'quest_steps', 'quest_step_npcs', 'quest_step_needs',
    'quest_rewards', 'quest_choices', 'quest_options', 'quest_prereqs']],
  ['Référentiel', ['lists', 'events', 'event_editions', 'updates']],
];
const FIELD_LABELS = {
  id: 'Identifiant', name: 'Nom', description: 'Description', image: 'Image', level: 'Niveau', hp: 'PV',
  damage: 'Dégâts', danger: 'Danger', respawn_seconds: 'Réapparition (s)', variant: 'Variante',
  map: 'Carte', x: 'X', y: 'Y', map_icon: 'Icône sur la carte', portrait: 'Portrait', category: 'Catégorie',
  slot: 'Emplacement', weapon_type: "Type d'arme", class: 'Classe', rarity: 'Rareté', weight: 'Poids',
  sell_price: 'Prix de revente', effect: 'Effet', rank: 'Rang', type: 'Type', ap_cost: 'Coût en PA',
  mana_cost: 'Coût en mana', cooldown: 'Recharge', range: 'Portée', min_level: 'Niveau min.', max_level: 'Niveau max.',
  xp: 'XP', item: 'Objet', quantity: 'Quantité', quest_item: 'Objet de quête', job: 'Métier', grade: 'Grade', duration: 'Durée', stat: 'Stat',
  value: 'Valeur', mob: 'Monstre', group_size: 'Taille du groupe', tier: 'Rareté du butin', to_map: "Carte d'arrivée",
  to_x: 'X d’arrivée', to_y: 'Y d’arrivée', npc: 'PNJ', role: 'Rôle', price: 'Prix', mp_cost: 'Coût en PM',
  skill: 'Compétence', recipe: 'Recette', quest: 'Quête', step: 'Étape', text: 'Texte', kind: 'Sorte', target: 'Cible',
  choice: 'Choix', label: 'Libellé', reward_class: 'Classe obtenue', next_step: 'Étape suivante',
  required: 'Quête requise', reason: 'Raison', list: 'Liste', start: 'Début', end: 'Fin', date: 'Date', notes: 'Notes',
  build: 'Build', zone: 'Zone', width: 'Largeur', height: 'Hauteur', reduced_xp: 'XP réduite',
  trigger_quest: 'Quête déclencheuse', event: 'Événement', edition: 'Édition', seen_at: 'Vu le', source: 'Source',
  created_at: 'Créé le', created_by: 'Créé par', updated_at: 'Modifié le', contributor: 'Modifié par',
  seq: 'N° de modification', deleted: 'Supprimé', question: 'Question', option: 'Option', correct: 'Bonne réponse',
  reward: 'N° de récompense', pool: 'Tirage au sort', repeatable: 'Répétable',
  faction: 'Faction', blocked: 'Cases bloquées', free: 'Cases libres', game_id: 'Id du jeu', person: 'Personnage', requires_allegiance: 'Allégeance requise', link_behaviour: 'Liaison', upgrade_cost: 'Coût d’amélioration', max_upgrades: 'Améliorations max.',
  gold_cost: 'Coût en or', need: 'N° de besoin', dialog: 'Dialogue', opens: 'Ouvre la conversation',
  next: 'Mène à', to_check: 'À vérifier', order: 'Ordre', variant_of: 'Rappel de', quest_option: 'Option de la quête',
  option_id: 'Id de la réponse (jeu)', step_id: 'Id de l’étape (jeu)',
};
/** Fixed values as people read them. */
const ENUM_LABELS = {
  xp: 'XP', gold: 'or', ap: 'PA', mp: 'PM', honor: 'honneur', item: 'objet', mob: 'monstre', skill: 'compétence',
  class: 'classe', map: 'accès à une carte', path: 'chemin', quiz: 'quiz', pick: 'récompense au choix',
  requires: 'demande', excludes: 'exclut', event: 'événement', season: 'saison',
};
const enumLabel = (v) => ENUM_LABELS[v] || v;
const IMAGE_FIELDS = new Set(['image', 'map_icon', 'portrait']);
const IMAGE_OF = { maps: ['image'], mobs: ['image'], npcs: ['map_icon', 'portrait'], items: ['image'], skills: ['image'], map_variants: ['image'], item_variants: ['image'], factions: ['image'] };
const imageOf = (table, r) => (IMAGE_OF[table] || []).map((f) => r?.[f]).find(Boolean) || null;
const TABLE_ICON = {
  maps: 'map', map_variants: 'map', zones: 'compass', mobs: 'monster', npcs: 'npc', items: 'item', skills: 'skill',
  quests: 'quest', recipes: 'note', factions: 'flag', dialogs: 'note', item_variants: 'item', events: 'clock', event_editions: 'clock', updates: 'download', lists: 'list',
};
/** Fields shown as summary cards at the top of a record, when set. */
const SUMMARY = {
  maps: ['zone', 'faction', 'reduced_xp'], mobs: ['level', 'hp', 'danger', 'respawn_seconds', 'gold', 'damage'],
  npcs: [], items: ['category', 'slot', 'level', 'class', 'rarity', 'sell_price', 'weight', 'effect', 'requires_allegiance'],
  skills: ['class', 'rank', 'type', 'min_level', 'ap_cost', 'mana_cost', 'cooldown', 'range', 'max_upgrades'], quests: ['min_level', 'repeatable', 'faction'],
  recipes: ['job', 'grade', 'level', 'ap_cost', 'duration'],
};

// Icônes dessinées de l'outil alidhan-tools (pas d'emoji : ils changent d'un système à l'autre).
const ICON_PATHS = {
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15 M15 6v15',
  monster: 'M14 4l6 6-9 9H5v-6z M4 20l4-4',
  item: 'M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8',
  npc: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M4 21c0-4 4-6 8-6s8 2 8 6',
  skill: 'M12 3l2.6 5.6 6.1.6-4.6 4.1 1.3 6-5.4-3.1-5.4 3.1 1.3-6-4.6-4.1 6.1-.6z',
  quest: 'M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7 M6 3a2 2 0 0 0-2 2v2h4V5a2 2 0 0 0-2-2z M9 8h7 M9 12h7 M9 16h5',
  source: 'M4 5c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5 M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  back: 'M15 18l-6-6 6-6', close: 'M6 6l12 12 M18 6L6 18', search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z M20 20l-3.5-3.5',
  list: 'M9 6h11 M9 12h11 M9 18h11 M4 6h.01 M4 12h.01 M4 18h.01',
  check: 'M5 12l5 5 9-10', compass: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M15.5 8.5l-2 5-5 2 2-5z',
  pin: 'M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11z M12 8a2 2 0 1 0 0 4a2 2 0 1 0 0-4z',
  note: 'M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h5', flag: 'M5 21V4 M5 4h11l-2 4l2 4H5', clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
  right: 'M9 6l6 6-6 6', download: 'M12 4v11 M7 10l5 5 5-5 M5 20h14', upload: 'M12 20V9 M7 14l5-5 5 5 M5 4h14',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13', edit: 'M4 20h4L19 9l-4-4L4 16z',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1 M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  journal: 'M4 19V5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z M8 7h6 M8 11h6', plus: 'M12 5v14 M5 12h14',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7', users: 'M9 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M2 21c0-4 3-6 7-6s7 2 7 6 M16 4a4 4 0 0 1 0 8 M18 15c2.5.5 4 2.5 4 6',
  home: 'M3 11l9-8 9 8 M5 9v12h14V9', image: 'M4 4h16v16H4z M4 16l5-5 4 4 3-3 4 4 M15 8h.01', undo: 'M9 14l-5-5 5-5 M4 9h10a6 6 0 0 1 0 12h-3',
  exit: 'M10 3H4v18h6 M14 8l4 4-4 4 M18 12H9',
};
function icon(name, size = 16) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, String(v));
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICON_PATHS[name] || '');
  svg.append(path);
  return svg;
}

// Points à vérifier : une ligne y figure tant qu'il lui manque quelque chose d'utile.
const CHECKS = [
  { id: 'maps-size', table: 'maps', label: 'Cartes sans dimensions', test: (r) => r.width == null || r.height == null },
  { id: 'maps-zone', table: 'maps', label: 'Cartes sans zone', test: (r) => !r.zone },
  { id: 'mobs-stats', table: 'mobs', label: 'Monstres sans niveau ou PV', test: (r) => r.level == null || r.hp == null },
  { id: 'mobs-spawn', table: 'mobs', label: 'Monstres placés sur aucune carte', test: (r) => !incoming('spawns', 'mob', r.id) },
  { id: 'items-cat', table: 'items', label: 'Objets sans catégorie', test: (r) => !r.category },
  { id: 'items-desc', table: 'items', label: 'Objets sans description', test: (r) => !r.description },
  { id: 'npcs-map', table: 'npcs', label: 'PNJ sans position', test: (r) => !r.map },
  { id: 'npcs-role', table: 'npcs', label: 'PNJ sans rôle', test: (r) => !incoming('npc_roles', 'npc', r.id) },
  { id: 'skills-class', table: 'skills', label: 'Compétences sans classe', test: (r) => !r.class },
  { id: 'quests-giver', table: 'quests', label: 'Quêtes sans donneur', test: (r) => !incoming('quest_givers', 'quest', r.id) },
  { id: 'quests-steps', table: 'quests', label: 'Quêtes sans étapes', test: (r) => !incoming('quest_steps', 'quest', r.id) },
  { id: 'recipes-ingr', table: 'recipes', label: 'Recettes sans ingrédients', test: (r) => !incoming('recipe_ingredients', 'recipe', r.id) },
  { id: 'events-dates', table: 'events', label: 'Événements sans édition datée', test: (r) => !incoming('event_editions', 'event', r.id) },
];

const S = {
  token: sessionStorage.getItem('adb_token') || localStorage.getItem('adb_token') || '',
  me: null,
  schema: null,
  rows: {},
  seq: 0,
  who: new Map(),
  index: null,
  view: {},
};

// ── DOM ──
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  return add(el, children);
}
function add(el, children) {
  for (const c of [children].flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === '') continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
/** Like replaceChildren, but takes the same nested lists and skipped values as h(). */
function fill(el, ...children) {
  el.replaceChildren();
  return add(el, children);
}
const $app = document.getElementById('app');
function toast(msg, error = false) {
  const t = h('div', { class: 'toast' + (error ? ' error' : '') }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), error ? 8000 : 3500);
}
function modal(...content) {
  const back = h('div', { class: 'modal-back' });
  const close = () => back.remove();
  back.append(h('div', { class: 'card modal' }, content.map((c) => (typeof c === 'function' ? c(close) : c))));
  back.addEventListener('mousedown', (e) => e.target === back && close());
  document.body.append(back);
  return close;
}
/** A button or link in the tool's style. variant: primary (one per screen), default, ghost; `danger` colours it. */
function btn(label, { icon: ic, variant = 'default', href, onclick, title: tip, small, danger, disabled, type = 'button' } = {}) {
  const cls = ['btn', variant !== 'default' && variant, small && 'small', danger && 'danger', !label && 'icon'].filter(Boolean).join(' ');
  const kids = [ic && icon(ic, small ? 14 : 16), label];
  if (href) return h('a', { class: cls, href, title: tip, 'aria-label': !label ? tip : null }, kids);
  return h('button', { class: cls, type, onclick, title: tip, disabled, 'aria-label': !label ? tip : null }, kids);
}
/** A copy of a game image (served from R2), or the table's icon when there is none. */
function thumb(path, size = 24, fallback = 'image') {
  const box = h('span', { class: `img s${size}` });
  const none = () => fill(box, icon(fallback, Math.round(size * 0.55)));
  if (!path) return none();
  const img = h('img', { src: '/img/' + path, alt: '', loading: 'lazy' });
  img.addEventListener('error', none);
  return add(box, img);
}
function setTheme(name) {
  document.body.className = name === 'sombre' ? 'theme-sombre' : 'theme-jeu';
  localStorage.setItem(THEME_KEY, name);
}
setTheme(localStorage.getItem(THEME_KEY) || 'jeu');
const fmtSeconds = (s) => (s == null ? '' : s < 120 ? `${s} s` : s < 7200 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`);

function confirmBox(title, text, okLabel, danger = true) {
  return new Promise((resolve) => {
    modal(h('h2', {}, title), h('p', {}, text), (close) => h('div', { class: 'actions' },
      btn('Annuler', { onclick: () => { close(); resolve(false); } }),
      btn(okLabel, { variant: danger ? 'default' : 'primary', danger, onclick: () => { close(); resolve(true); } })));
  });
}

// ── API ──
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { authorization: `Bearer ${S.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401) {
    logout(false);
    throw new Error('Session expirée : reconnecte-toi.');
  }
  if (!res.ok) throw Object.assign(new Error(data?.error || `Erreur ${res.status}`), data || {});
  return data;
}
const write = (ops) => api('POST', '/v1/changes', { source: 'admin', ops });

// ── Miroir local ──
const T = (name) => S.schema.tables[name];
const keyOf = (table, row) => JSON.stringify(T(table).key.map((k) => row[k]));
const get = (table, key) => S.rows[table]?.get(JSON.stringify(key));
const live = (table) => [...(S.rows[table]?.values() || [])].filter((r) => !r.deleted);

async function sync() {
  for (;;) {
    const page = await api('GET', `/v1/sync?since=${S.seq}&limit=5000`);
    for (const [table, list] of Object.entries(page.tables)) {
      const m = (S.rows[table] ??= new Map());
      for (const row of list) m.set(keyOf(table, row), row);
    }
    S.seq = page.next;
    if (!page.more) break;
  }
  S.index = null;
  const { contributors } = await api('GET', '/v1/contributors');
  S.who = new Map(contributors.map((c) => [c.id, c.name]));
}

/** Fields of a table that point to rows of another one. */
function refFields(table) {
  const t = T(table);
  const out = [];
  const all = { ...t.fields, ...(t.content ? S.schema.content_fields : {}) };
  for (const [name, f] of Object.entries(all)) {
    if (f.ref) out.push({ name, target: f.ref });
    if (f.refBy) for (const [kind, target] of Object.entries(f.refBy.tables)) {
      if (!target.startsWith('list:')) out.push({ name, target, when: [f.refBy.field, kind] });
    }
  }
  return out;
}
/** How many live rows of `table` have `field` = value. */
function incoming(table, field, value) {
  if (!S.index) {
    S.index = {};
    for (const t of Object.keys(S.schema.tables)) {
      for (const name of Object.keys({ ...T(t).fields, ...(T(t).content ? S.schema.content_fields : {}) })) {
        const m = (S.index[`${t}.${name}`] = new Map());
        for (const r of live(t)) if (r[name] != null) m.set(r[name], (m.get(r[name]) || 0) + 1);
      }
    }
  }
  return S.index[`${table}.${field}`]?.get(value) || 0;
}

// ── Libellés ──
const fieldLabel = (name) => FIELD_LABELS[name] || name;
const tableLabel = (name) => TABLE_LABELS[name] || name;
function refLabel(table, id) {
  if (id == null || id === '') return '';
  const r = get(table, [id]);
  if (!r) return String(id);
  return title(table, r);
}
function title(table, r) {
  if (r.name) return r.name;
  if (table === 'lists') return r.label || r.value;
  if (table === 'recipes') return `${refLabel('items', r.item)} (${r.job || 'recette'})`;
  return T(table).key.map((k) => display(table, k, r[k], r)).filter((v) => v !== '').join(' · ') || '(base)';
}
function listOptions(list) {
  return live('lists').filter((r) => r.list === list).sort((a, b) => a.value.localeCompare(b.value, 'fr'));
}
/** Text shown for a value: names instead of ids, oui/non, dates. */
function display(table, name, v, row) {
  if (v === null || v === undefined || v === '') return '';
  const f = T(table).fields[name] || S.schema.content_fields[name];
  if (name === 'deleted') return v ? 'oui' : 'non';
  if (name === 'contributor' || name === 'created_by') return S.who.get(v) || `#${v}`;
  if (!f) return String(v);
  if (f.ref) return refLabel(f.ref, v);
  if (f.refBy) {
    const target = f.refBy.tables[row?.[f.refBy.field]];
    if (target && !target.startsWith('list:')) return refLabel(target, v);
  }
  if (f.list) {
    const l = get('lists', [f.list, v]);
    return l?.label || String(v);
  }
  if (f.type === 'bool') return v ? 'oui' : 'non';
  if (f.enum) return enumLabel(v);
  if (name === 'respawn_seconds') return fmtSeconds(v);
  return String(v);
}
function linkTo(table, row) {
  return `#/r/${table}/${encodeURIComponent(keyOf(table, row))}`;
}
function refLink(table, name, v, row) {
  const f = T(table).fields[name] || S.schema.content_fields[name];
  let target = f?.ref;
  if (f?.refBy) target = f.refBy.tables[row?.[f.refBy.field]];
  if (f?.list) return null;
  if (!target || target.startsWith('list:') || v == null || v === '') return null;
  return get(target, [v]) ? `#/r/${target}/${encodeURIComponent(JSON.stringify([v]))}` : null;
}
const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '');

// ── Session ──
function logout(clear = true) {
  sessionStorage.removeItem('adb_token');
  localStorage.removeItem('adb_token');
  S.token = '';
  S.me = null;
  if (clear) location.hash = '';
  renderLogin();
}
function renderLogin(error) {
  const input = h('input', { type: 'password', placeholder: 'adb_…', autocomplete: 'off', required: true });
  const remember = h('input', { type: 'checkbox' });
  fill($app, h('div', { class: 'card login' },
    h('h1', { class: 'brandline' }, icon('source', 20), "Héritier de l'ombre"),
    h('p', {}, 'Base partagée du contenu d’Alidhan. Colle ton jeton de contributeur pour entrer.'),
    error && h('div', { class: 'banner error' }, error),
    h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        S.token = input.value.trim();
        (remember.checked ? localStorage : sessionStorage).setItem('adb_token', S.token);
        await start();
      },
    }, input, h('label', { class: 'check' }, remember, 'Se souvenir sur cet appareil'), btn('Entrer', { variant: 'primary', type: 'submit' }))));
  input.focus();
}

// La version de cette page, pour recharger celle mise en ligne depuis.
const appTag = () => fetch(import.meta.url, { method: 'HEAD', cache: 'no-cache' }).then((r) => r.headers.get('etag')).catch(() => null);
const loadedTag = appTag();
async function newVersion() {
  const [was, now] = await Promise.all([loadedTag, appTag()]);
  return !!(was && now && was !== now);
}
async function start() {
  if (!S.token) return renderLogin();
  try {
    S.me = await api('GET', '/v1/me');
    S.schema = await (await fetch('/v1/schema')).json();
    fill($app, h('div', { class: 'login muted' }, 'Chargement de la base…'));
    await sync();
  } catch (e) {
    return renderLogin(e.message);
  }
  renderShell();
  route();
}

// ── Coque ──
let $main, $nav;
function renderShell() {
  $nav = h('nav');
  $main = h('main');
  fill($app, h('div', { class: 'shell' },
    h('div', { class: 'top' },
      h('a', { class: 'brand', href: '#/' }, icon('source', 18), "Héritier de l'ombre", h('small', {}, 'base partagée')),
      quickSearch(),
      h('span', { class: 'spacer' }),
      btn('Actualiser', { icon: 'refresh', small: true, title: 'Recharger les dernières modifications', onclick: async () => { if (await newVersion()) return location.reload(); await sync(); route(); toast('À jour'); } }),
      h('select', { class: 'theme', title: 'Thème', onchange: (e) => setTheme(e.target.value) },
        h('option', { value: 'jeu', selected: !document.body.classList.contains('theme-sombre') }, 'Jeu (brun et or)'),
        h('option', { value: 'sombre', selected: document.body.classList.contains('theme-sombre') }, 'Sombre')),
      h('span', { class: 'who' }, S.me.name, S.me.role === 'admin' ? ' · admin' : ''),
      btn('Quitter', { small: true, variant: 'ghost', onclick: () => logout() })),
    $nav, $main));
}
function renderNav(active) {
  const item = (href, ic, label, n, on) => h('a', { href, class: on ? 'active' : '' }, icon(ic, 14), h('span', { class: 'lab' }, label), n != null && h('span', { class: 'n' }, n));
  fill($nav,
    item('#/', 'home', 'Vue d’ensemble', null, active === 'home'),
    item('#/atlas', 'compass', 'Atlas des cartes', null, active === 'atlas'),
    item('#/journal', 'journal', 'Journal', null, active === 'journal'),
    item('#/check', 'check', 'À vérifier', toCheck().length + gameChanges().length, active === 'check'),
    item('#/same', 'link', 'Doublons', duplicates().length, active === 'same'),
    S.me.role === 'admin' && item('#/contributors', 'users', 'Contributeurs', null, active === 'contributors'),
    GROUPS.map(([g, tables]) => [h('div', { class: 'group' }, g),
      tables.map((t) => item(`#/t/${t}`, TABLE_ICON[t] || 'link', tableLabel(t), live(t).length, active === t))]),
  );
}

function quickSearch() {
  const box = h('div', { class: 'goto' });
  const input = h('input', { type: 'search', placeholder: 'Aller à… (nom d’un monstre, objet, PNJ, carte, quête)' });
  let list = null;
  let sel = 0;
  const close = () => { list?.remove(); list = null; };
  const run = () => {
    close();
    const q = fold(input.value.trim());
    if (q.length < 2) return;
    const hits = [];
    for (const t of ['mobs', 'items', 'npcs', 'maps', 'quests', 'skills', 'recipes', 'zones', 'events']) {
      for (const r of live(t)) {
        const name = title(t, r);
        const pos = fold(name).indexOf(q);
        const idHit = String(r.id ?? '').toLowerCase() === q;
        if (pos >= 0 || idHit) hits.push({ t, r, name, score: idHit ? -1 : pos });
      }
    }
    hits.sort((a, b) => a.score - b.score || a.name.length - b.name.length);
    sel = 0;
    list = h('div', { class: 'results' }, hits.slice(0, 30).map((x, i) => h('a', {
      href: linkTo(x.t, x.r), class: i === 0 ? 'sel' : '', onmousedown: (e) => e.preventDefault(), onclick: () => { input.value = ''; close(); },
    }, thumb(imageOf(x.t, x.r), 24, TABLE_ICON[x.t]), x.name, h('span', { class: 't' }, tableLabel(x.t)))));
    if (!hits.length) list.append(h('div', { class: 'more' }, 'Rien trouvé'));
    box.append(list);
  };
  input.addEventListener('input', run);
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', (e) => {
    const links = list ? [...list.querySelectorAll('a')] : [];
    if (e.key === 'Escape') { input.value = ''; close(); }
    if (!links.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      links[sel].classList.remove('sel');
      sel = (sel + (e.key === 'ArrowDown' ? 1 : links.length - 1)) % links.length;
      links[sel].classList.add('sel');
      links[sel].scrollIntoView({ block: 'nearest' });
    }
    if (e.key === 'Enter') {
      location.hash = links[sel].getAttribute('href');
      input.value = '';
      close();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      input.focus();
    }
  });
  box.append(input);
  return box;
}

// ── Routage ──
function route() {
  if (!S.me) return;
  const hash = decodeURIComponent(location.hash.slice(1) || '/');
  const [path, query] = hash.split('?');
  const params = new URLSearchParams(query || '');
  const parts = path.split('/').filter(Boolean);
  $main.scrollTop = 0;
  try {
    if (!parts.length) return home();
    if (parts[0] === 't' && T(parts[1])) return tableView(parts[1], params);
    if (parts[0] === 'r' && T(parts[1])) return recordView(parts[1], JSON.parse(parts.slice(2).join('/')), {}, params);
    if (parts[0] === 'atlas') return atlas();
    if (parts[0] === 'new' && T(parts[1])) return recordView(parts[1], null, JSON.parse(params.get('prefill') || '{}'));
    if (parts[0] === 'journal') return journal(params);
    if (parts[0] === 'check') return checkView();
    if (parts[0] === 'same') return duplicatesView(params);
    if (parts[0] === 'contributors' && S.me.role === 'admin') return contributorsView();
  } catch (e) {
    console.error(e);
    renderNav();
    return fill($main, h('div', { class: 'banner error' }, `Cette page n'a pas pu s'afficher : ${e.message}`), h('a', { href: '#/' }, 'Retour à la vue d’ensemble'));
  }
  renderNav();
  fill($main, h('div', { class: 'banner' }, 'Page introuvable.'), h('a', { href: '#/' }, 'Retour à la vue d’ensemble'));
}
window.addEventListener('hashchange', route);

// ── Vue d'ensemble ──
function home() {
  renderNav('home');
  const main = ['maps', 'mobs', 'npcs', 'items', 'skills', 'quests', 'recipes', 'events'];
  const checks = CHECKS.map((c) => ({ ...c, n: live(c.table).filter(c.test).length })).filter((c) => c.n);
  const recent = h('ul', { class: 'hist' }, h('li', { class: 'muted' }, 'Chargement…'));
  fill($main, 
    h('div', { class: 'head' }, h('h1', {}, 'Vue d’ensemble'), h('span', { class: 'sub' }, `Modification n° ${S.seq}`)),
    h('div', { class: 'grid' }, main.map((t) => h('a', { class: 'stat', href: t === 'maps' ? '#/atlas' : `#/t/${t}` }, icon(TABLE_ICON[t], 22),
      h('div', {}, h('div', { class: 'v' }, live(t).length), h('div', { class: 'l' }, tableLabel(t)))))),
    h('div', { class: 'two' },
      h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'À compléter')),
        checks.length
          ? h('div', { class: 'checks' }, checks.map((c) => h('a', { href: `#/t/${c.table}?check=${c.id}` }, c.label, h('span', { class: 'chip hi' }, c.n))))
          : h('div', { class: 'body muted' }, 'Rien à signaler.')),
      h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Dernières modifications'), h('a', { href: '#/journal' }, 'Tout le journal')), recent)),
    S.me.role === 'admin' && imagesCard(),
  );
  api('GET', '/v1/history?recent=1&limit=40').then(({ changes }) => fill(recent, ...changeItems(groupChanges(changes).slice(0, 12), { showRow: true })));
}

// ── Liste d'une table ──
function columnsOf(table) {
  const t = T(table);
  const cols = Object.keys(t.fields);
  if (t.content) cols.push('event');
  return cols;
}
function tableView(table, params) {
  renderNav(table);
  const t = T(table);
  const v = (S.view[table] ??= { q: '', sort: null, desc: false, deleted: false, limit: PAGE });
  const check = CHECKS.find((c) => c.id === params.get('check'));
  const cols = columnsOf(table);
  const tbody = h('tbody');
  const count = h('span', { class: 'sub' });
  const more = h('div');

  const draw = () => {
    const q = fold(v.q.trim());
    let rows = [...(S.rows[table]?.values() || [])].filter((r) => v.deleted || !r.deleted);
    if (check) rows = rows.filter((r) => !r.deleted && check.test(r));
    const text = new Map(rows.map((r) => [r, cols.map((c) => display(table, c, r[c], r))]));
    if (q) rows = rows.filter((r) => fold(text.get(r).join(' ') + ' ' + keyOf(table, r)).includes(q));
    if (v.sort) {
      const i = cols.indexOf(v.sort);
      const f = t.fields[v.sort];
      rows.sort((a, b) => {
        const x = f?.type === 'int' ? (a[v.sort] ?? -Infinity) - (b[v.sort] ?? -Infinity) : text.get(a)[i].localeCompare(text.get(b)[i], 'fr', { numeric: true });
        return v.desc ? -x : x;
      });
    } else {
      rows.sort((a, b) => title(table, a).localeCompare(title(table, b), 'fr', { numeric: true }));
    }
    count.textContent = `${rows.length} ligne${rows.length > 1 ? 's' : ''}`;
    fill(tbody, ...rows.slice(0, v.limit).map((r) => h('tr', { class: 'link' + (r.deleted ? ' gone' : ''), onclick: () => (location.hash = linkTo(table, r)) },
      IMAGE_OF[table] && h('td', { class: 'thumb' }, thumb(imageOf(table, r), 24, TABLE_ICON[table])),
      cols.map((c, i) => {
        const f = t.fields[c];
        const val = text.get(r)[i];
        return h('td', { class: [f?.type === 'int' ? 'num' : '', f?.type === 'longtext' || c === 'description' ? 'trunc' : '', val === '' ? 'empty' : ''].join(' ') },
          val === '' ? '—' : val);
      }))));
    fill(more, rows.length > v.limit
      ? h('div', { class: 'more' }, `${v.limit} premières lignes sur ${rows.length}. `, h('button', { class: 'linkbtn', onclick: () => { v.limit += PAGE; draw(); } }, 'Afficher plus'))
      : '');
  };

  const search = h('input', { type: 'search', placeholder: 'Filtrer…', value: v.q, oninput: (e) => { v.q = e.target.value; v.limit = PAGE; draw(); } });
  const head = h('tr', {}, IMAGE_OF[table] && h('th', {}), cols.map((c) => h('th', {
    class: 'sortable', title: 'Trier',
    onclick: () => { v.desc = v.sort === c ? !v.desc : false; v.sort = c; draw(); },
  }, fieldLabel(c), v.sort === c ? (v.desc ? ' ↓' : ' ↑') : '')));
  const canWrite = t.write === 'contributor' || S.me.role === 'admin';
  fill($main, 
    h('div', { class: 'head' },
      icon(TABLE_ICON[table] || 'link', 20), h('h1', {}, tableLabel(table)), count,
      table === 'maps' && btn('Atlas', { icon: 'compass', href: '#/atlas' }),
      canWrite && btn('Ajouter', { icon: 'plus', variant: 'primary', href: `#/new/${table}` })),
    check && h('div', { class: 'banner' }, `Filtre « ${check.label} ». `, h('a', { href: `#/t/${table}` }, 'Tout afficher')),
    h('div', { class: 'card' },
      h('div', { class: 'toolbar' }, search,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: v.deleted, onchange: (e) => { v.deleted = e.target.checked; draw(); } }), 'Afficher les lignes supprimées')),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, head), tbody)), more));
  draw();
  search.focus();
}

// ── Fiche ──
function inputFor(table, name, f, value, row, onChange) {
  const set = (v) => onChange(v);
  if (name === 'deleted') return null;
  if (f.enum) {
    return h('select', { onchange: (e) => set(e.target.value || null) },
      h('option', { value: '' }, '—'), f.enum.map((o) => h('option', { value: o, selected: o === value }, enumLabel(o))));
  }
  if (f.list) {
    const opts = listOptions(f.list);
    const known = opts.some((o) => o.value === value);
    return h('select', { onchange: (e) => set(e.target.value || null) },
      h('option', { value: '' }, '—'),
      !known && value != null && h('option', { value, selected: true }, `${value} (inconnu)`),
      opts.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label || o.value)));
  }
  if (f.type === 'bool') {
    return h('select', { onchange: (e) => set(e.target.value === '' ? null : e.target.value === '1') },
      h('option', { value: '' }, '—'), h('option', { value: '1', selected: value === 1 || value === true }, 'oui'),
      h('option', { value: '0', selected: value === 0 || value === false }, 'non'));
  }
  if (f.type === 'longtext') return h('textarea', { oninput: (e) => set(e.target.value || null) }, value ?? '');
  if (f.type === 'int') {
    return h('input', { type: 'number', step: 1, min: f.min, value: value ?? '', oninput: (e) => set(e.target.value === '' ? null : Number(e.target.value)) });
  }
  if (f.type === 'date') return h('input', { type: 'date', value: value ?? '', oninput: (e) => set(e.target.value || null) });
  let target = f.ref;
  if (f.refBy) target = f.refBy.tables[row[f.refBy.field]];
  if (target?.startsWith('list:')) {
    const list = target.slice(5);
    return h('select', { onchange: (e) => set(e.target.value || null) },
      h('option', { value: '' }, '—'), listOptions(list).map((o) => h('option', { value: o.value, selected: o.value === value }, o.label || o.value)));
  }
  if (target) return refPicker(target, value, set);
  return h('input', { type: 'text', value: value ?? '', placeholder: f.type === 'datetime' ? 'AAAA-MM-JJTHH:MM:SSZ' : '', oninput: (e) => set(e.target.value || null) });
}

/** A search box over the rows of `target`; the stored value is the row's id. */
function refPicker(target, value, set) {
  const wrap = h('div', { class: 'goto' });
  const current = h('div', { class: 'hint' });
  const input = h('input', { type: 'search', value: value ? refLabel(target, value) : '', placeholder: `Chercher dans ${tableLabel(target).toLowerCase()}…` });
  let list = null;
  const show = (v) => {
    fill(current, v ? h('span', {}, 'Identifiant : ', h('span', { class: 'mono' }, v), ' · ', h('a', { href: `#/r/${target}/${encodeURIComponent(JSON.stringify([v]))}` }, 'ouvrir')) : 'Aucun');
  };
  const close = () => { list?.remove(); list = null; };
  input.addEventListener('input', () => {
    close();
    const q = fold(input.value.trim());
    if (!q) { set(null); show(null); return; }
    const hits = live(target).map((r) => ({ r, name: title(target, r) }))
      .filter((x) => fold(x.name).includes(q) || String(x.r.id).toLowerCase().includes(q))
      .sort((a, b) => a.name.length - b.name.length).slice(0, 20);
    list = h('div', { class: 'results' }, hits.map((x) => h('button', {
      type: 'button', class: 'pick', onmousedown: (e) => e.preventDefault(),
      onclick: () => { input.value = x.name; set(x.r.id); show(x.r.id); close(); },
    }, x.name, h('span', { class: 't mono' }, x.r.id))));
    if (!hits.length) list.append(h('div', { class: 'more' }, 'Aucune ligne trouvée'));
    wrap.append(list);
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  show(value);
  wrap.append(input, current);
  return wrap;
}

function recordView(table, key, prefill = {}, params = new URLSearchParams()) {
  renderNav(table);
  const t = T(table);
  const isNew = !key;
  const original = isNew ? null : get(table, key);
  if (!isNew && !original) {
    fill($main, h('div', { class: 'banner' }, 'Cette ligne n’existe pas (ou plus).'), h('a', { href: `#/t/${table}` }, `Retour à ${tableLabel(table)}`));
    return;
  }
  const canWrite = t.write === 'contributor' || S.me.role === 'admin';
  const draft = { ...(original || {}), ...(isNew ? prefill : {}) };
  const errors = {};
  const editable = { ...t.fields, ...(t.content ? S.schema.content_fields : {}) };
  const formBox = h('div');
  const actions = h('div', { class: 'entry' });
  const errBox = h('div');

  // A row keyed by several fields (a warp by its map and cell) can be moved: a new key creates the row there and
  // deletes the old one, in one write. An `id` stays put: other rows point to it.
  const movable = !isNew && canWrite && !t.key.includes('id') && table !== 'lists';
  const moved = () => movable && t.key.some((k) => (draft[k] ?? null) !== (original[k] ?? null));
  const dirtyFields = () => Object.keys(editable).filter((k) => !t.key.includes(k) || isNew || movable)
    .filter((k) => (draft[k] ?? null) !== (original?.[k] ?? null) && !(typeof draft[k] === 'boolean' && (draft[k] ? 1 : 0) === original?.[k]));

  const drawForm = () => {
    const rows = [];
    const field = (name, f, keyField) => {
      const dirty = dirtyFields().includes(name);
      const lab = h('div', { class: 'lab' + (f.required || keyField ? ' req' : '') + (dirty ? ' dirty' : '') }, fieldLabel(name));
      let input;
      if (keyField && isNew && f.dialog && table === 'dialogs') {
        input = h('div', { class: 'ro muted' }, 'Calculé par la base à partir du texte');
      } else if (keyField && !isNew && !movable) {
        const link = refLink(table, name, draft[name], draft);
        const text = display(table, name, draft[name], draft) || (draft[name] === '' ? '(aucune)' : '—');
        input = h('div', { class: 'ro' }, link ? h('a', { href: link }, text) : text, ' ', name === 'id' ? '' : h('span', { class: 'mono muted' }, draft[name]));
      } else if (!canWrite) {
        input = h('div', { class: 'ro' }, display(table, name, draft[name], draft) || '—');
      } else {
        input = inputFor(table, name, f, draft[name], draft, (v) => {
          draft[name] = keyField && v === null && f.type === 'text' && !f.pattern && !f.ref && !f.list && !f.enum ? '' : v;
          delete errors[name];
          if (f.refBy || Object.values(editable).some((g) => g.refBy?.field === name)) drawForm();
          else drawActions();
          lab.classList.toggle('dirty', dirtyFields().includes(name));
        });
      }
      const hint = [];
      if (keyField && movable) hint.push('Changer la clé déplace la ligne');
      if (keyField && isNew && f.pattern) hint.push(`Format : ${f.pattern === '^[a-z0-9]+(?:-[a-z0-9]+)*$' ? 'minuscules et tirets (ex. araignee-chasseuse-jaune)' : f.pattern}`);
      if (keyField && isNew && f.type === 'text' && !f.pattern && !f.ref && !f.list && !f.enum && !f.refBy) hint.push('Laisser vide pour « aucune »');
      if (f.type === 'datetime') hint.push('Date et heure ISO, en UTC');
      if (IMAGE_FIELDS.has(name)) hint.push('Chemin de l’image chez le jeu, ex. monsters/ent.png');
      const img = IMAGE_FIELDS.has(name) && draft[name] && h('div', { class: 'hint' }, thumb(draft[name], 64));
      rows.push(lab, h('div', {}, input, hint.length > 0 && h('div', { class: 'hint' }, hint.join(' · ')), errors[name] && h('div', { class: 'err' }, errors[name]), img));
    };
    rows.push(h('div', { class: 'sep' }, isNew ? 'Clé' : 'Identification'));
    for (const k of t.key) field(k, t.fields[k], true);
    const others = Object.entries(t.fields).filter(([k]) => !t.key.includes(k));
    if (others.length) rows.push(h('div', { class: 'sep' }, 'Données'));
    for (const [k, f] of others) field(k, f, false);
    if (t.content) {
      rows.push(h('div', { class: 'sep' }, 'Période et relevé'));
      for (const [k, f] of Object.entries(S.schema.content_fields)) field(k, f, false);
    }
    fill(formBox, h('div', { class: 'form' }, rows));
    drawActions();
  };

  const drawActions = () => {
    const n = dirtyFields().length;
    fill(actions,
      table === 'npcs' && draft.portrait ? thumb(draft.portrait, 128) : thumb(imageOf(table, draft), 48, TABLE_ICON[table] || 'link'),
      h('div', { class: 'titles' },
        h('h1', {}, isNew ? `Nouvelle ligne · ${tableLabel(table)}` : title(table, original)),
        !isNew && h('div', { class: 'sub' }, tableLabel(table), table !== 'lists' && original.id != null && h('span', { class: 'mono' }, original.id),
          !!original.deleted && h('span', { class: 'chip bad' }, 'supprimée'),
          original.event && h('span', { class: 'chip hi' }, refLabel('events', original.event)),
          original.source && h('span', { class: 'chip', title: 'Source de la donnée' }, original.source))),
      canWrite && n > 0 && btn('Annuler les changements', { variant: 'ghost', onclick: () => { Object.keys(draft).forEach((k) => delete draft[k]); Object.assign(draft, original || prefill); drawForm(); } }),
      canWrite && btn(isNew ? 'Créer' : `Enregistrer${n ? ` (${n})` : ''}`, { icon: 'check', variant: 'primary', disabled: n === 0, onclick: save }),
      canWrite && !isNew && (original.deleted
        ? btn('Restaurer', { icon: 'undo', onclick: () => setDeleted(false) })
        : btn('', { icon: 'trash', danger: true, title: 'Supprimer', onclick: () => setDeleted(true) })));
  };

  const keyObj = () => Object.fromEntries(t.key.map((k) => [k, draft[k] ?? (t.fields[k].type === 'int' ? null : '')]));
  const toApi = (k) => (editable[k]?.type === 'bool' && draft[k] !== null ? !!draft[k] : draft[k] ?? null);
  const fail = (e) => {
    fill(errBox, h('div', { class: 'banner error' }, e.message));
    if (e.field) { errors[e.field] = e.message; drawForm(); }
  };
  async function save() {
    fill(errBox, );
    if (moved()) return move();
    const set = Object.fromEntries(dirtyFields().filter((k) => !t.key.includes(k)).map((k) => [k, toApi(k)]));
    // A new dialogue is named by its text: the database gives its id.
    const byText = isNew && table === 'dialogs';
    try {
      const r = await write([{ table, key: byText ? { ...keyObj(), dialog: { text: draft.text ?? '' } } : keyObj(), set }]);
      await sync();
      toast(r.changes ? `Enregistré (${r.changes} modification${r.changes > 1 ? 's' : ''})` : 'Rien n’a changé');
      const key = r.keys?.[0]?.key ?? keyObj();
      const row = get(table, t.key.map((k) => key[k]));
      if (isNew && row) location.hash = linkTo(table, row);
      else route();
    } catch (e) {
      fail(e);
    }
  }
  async function move() {
    const to = keyObj();
    const there = get(table, t.key.map((k) => to[k]));
    if (there && !there.deleted) return fail(new Error('Une ligne existe déjà à cette clé : modifie-la, ou supprime-la d’abord.'));
    const used = usages(table, original).reduce((n, u) => n + u.rows.length, 0);
    if (used) return fail(new Error(`${used} ligne(s) dépendent de celle-ci : elle ne peut pas être déplacée.`));
    const ok = await confirmBox('Déplacer cette ligne ?',
      `La ligne est recréée à sa nouvelle clé, avec ses données, et l’ancienne est supprimée (elle reste dans l’historique).`, 'Déplacer', false);
    if (!ok) return;
    const set = Object.fromEntries(Object.keys(editable).filter((k) => !t.key.includes(k) && draft[k] != null).map((k) => [k, toApi(k)]));
    if (there) set.deleted = false;
    try {
      await write([{ table, key: to, set }, { table, key: Object.fromEntries(t.key.map((k) => [k, original[k]])), delete: true }]);
      await sync();
      toast('Ligne déplacée');
      const row = get(table, t.key.map((k) => to[k]));
      if (row) location.hash = linkTo(table, row);
      else route();
    } catch (e) {
      fail(e);
    }
  }
  async function setDeleted(del) {
    const used = del ? usages(table, original).reduce((n, u) => n + u.rows.length, 0) : 0;
    const ok = await confirmBox(del ? 'Supprimer cette ligne ?' : 'Restaurer cette ligne ?',
      del ? `« ${title(table, original)} » ne sera plus visible, mais reste dans l’historique et peut être restaurée.${used ? ` ${used} ligne(s) y font référence et resteront en place.` : ''}` : 'Elle redeviendra visible pour tous les outils.',
      del ? 'Supprimer' : 'Restaurer', del);
    if (!ok) return;
    try {
      await write([del ? { table, key: keyObj(), delete: true } : { table, key: keyObj(), set: { deleted: false } }]);
      await sync();
      toast(del ? 'Supprimée' : 'Restaurée');
      route();
    } catch (e) {
      fail(e);
    }
  }

  const side = h('div');
  if (!isNew) {
    side.append(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h3', {}, 'Suivi')),
      h('dl', { class: 'body meta' }, ['source', 'seen_at', 'created_at', 'created_by', 'updated_at', 'contributor', 'seq'].filter((k) => original[k] != null).map((k) => [
        h('dt', {}, fieldLabel(k)), h('dd', {}, k.endsWith('_at') ? fmtDate(original[k]) : display(table, k, original[k], original)),
      ]))));
    const hist = h('ul', { class: 'hist' }, h('li', { class: 'muted' }, 'Chargement…'));
    side.append(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h3', {}, 'Historique')), hist));
    api('GET', `/v1/history?table=${table}&key=${encodeURIComponent(keyOf(table, original))}&limit=100`)
      .then(({ changes }) => fill(hist, ...(changes.length ? changeItems(groupChanges(changes), { showRow: false }) : [h('li', { class: 'muted' }, 'Aucune modification')])));
  }

  const crumb = h('div', { class: 'crumb' }, icon('back', 14), h('a', { href: `#/t/${table}` }, tableLabel(table)),
    original?.map && table !== 'maps' && [' · ', h('a', { href: mapHref(original.map, [[original.x, original.y]]) }, refLabel('maps', original.map))]);
  const checkBanner = !isNew && original.to_check && h('div', { class: 'banner warn' }, h('b', {}, 'À vérifier : '), original.to_check, ' ',
    canWrite && btn('C’est vérifié', { small: true, icon: 'check', onclick: () => markChecked(table, original) }));
  fill($main, crumb, actions, !isNew && original.description && h('div', { class: 'desc' }, original.description), checkBanner, errBox,
    !isNew && summaryCards(table, original),
    !isNew && overview(table, original, params),
    h('div', { class: 'cols section' },
      h('div', {}, h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h3', {}, isNew ? 'Saisie' : 'Fiche'), canWrite && !isNew && h('span', { class: 'muted' }, 'Modifie puis enregistre en haut')),
        h('div', { class: 'body' }, formBox)), !isNew && relatedCards(table, original)),
      side));
  drawForm();
}

/** Rows of other tables that point to this one. */
function usages(table, row) {
  const out = [];
  const id = row.id;
  for (const other of Object.keys(S.schema.tables)) {
    const t = T(other);
    for (const rf of refFields(other)) {
      if (rf.target !== table || id == null) continue;
      const rows = live(other).filter((r) => r[rf.name] === id && (!rf.when || r[rf.when[0]] === rf.when[1]));
      if (rows.length || T(other).key.includes(rf.name)) out.push({ table: other, field: rf.name, when: rf.when, rows });
    }
    for (const p of t.parents || []) {
      if (p.table !== table) continue;
      const rows = live(other).filter((r) => Object.entries(p.cols).every(([local, remote]) => r[local] === row[remote]));
      out.push({ table: other, parentCols: p.cols, rows });
    }
    if (table === 'lists') {
      for (const [name, f] of Object.entries(t.fields)) {
        if (f.list === row.list) {
          const rows = live(other).filter((r) => r[name] === row.value);
          if (rows.length) out.push({ table: other, field: name, rows, readonlyAdd: true });
        }
      }
    }
  }
  return out;
}
function relatedCards(table, row) {
  const groups = usages(table, row);
  if (!groups.length) return null;
  return groups.map((g) => {
    const t = T(g.table);
    const prefill = g.parentCols
      ? Object.fromEntries(Object.entries(g.parentCols).map(([local, remote]) => [local, row[remote]]))
      : { [g.field]: row.id, ...(g.when ? { [g.when[0]]: g.when[1] } : {}) };
    const cols = columnsOf(g.table).filter((c) => !(c in prefill));
    const canAdd = !g.readonlyAdd && (t.write === 'contributor' || S.me.role === 'admin');
    const label = g.table === 'quest_prereqs'
      ? (g.field === 'quest' ? 'Quêtes à finir avant' : 'Quêtes qu’elle débloque')
      : tableLabel(g.table) + (g.field && Object.values(T(g.table).fields).filter((f) => f.ref === table).length > 1 ? ` (${fieldLabel(g.field).toLowerCase()})` : '');
    return h('div', { class: 'card' },
      h('div', { class: 'card-head' }, icon(TABLE_ICON[g.table] || 'link', 14), h('h3', {}, label), h('span', { class: 'chip' }, g.rows.length),
        canAdd && btn('Ajouter', { icon: 'plus', small: true, href: `#/new/${g.table}?prefill=${encodeURIComponent(JSON.stringify(prefill))}` })),
      g.rows.length ? h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, cols.map((c) => h('th', {}, fieldLabel(c))))),
        h('tbody', {}, g.rows.slice(0, 200).map((r) => h('tr', { class: 'link', onclick: () => (location.hash = linkTo(g.table, r)) },
          cols.map((c) => {
            const v = display(g.table, c, r[c], r);
            return h('td', { class: (t.fields[c]?.type === 'int' ? 'num' : '') + (v === '' ? ' empty' : '') }, v === '' ? '—' : v);
          })))))) : null);
  });
}

// ── Journal ──
/** Changes of one row made in the same request, shown together. */
function groupChanges(changes) {
  const out = [];
  for (const c of changes) {
    const last = out[out.length - 1];
    if (last && last.batch && last.batch === c.batch && last.tbl === c.tbl && last.key === c.key) last.items.push(c);
    else out.push({ batch: c.batch, tbl: c.tbl, key: c.key, at: c.at, contributor: c.contributor, source: c.source, items: [c] });
  }
  return out;
}
function changeItems(groups, { showRow }) {
  return groups.map((g) => {
    const key = JSON.parse(g.key);
    const row = S.rows[g.tbl]?.get(g.key);
    const created = g.items.some((c) => c.field === '*');
    const fields = g.items.filter((c) => c.field !== '*');
    const fakeRow = row || Object.fromEntries(T(g.tbl).key.map((k, i) => [k, key[i]]));
    return h('li', {},
      h('div', { class: 'when' }, fmtDate(g.at), ' · ', S.who.get(g.contributor) || (g.contributor ? `#${g.contributor}` : 'base initiale'), g.source ? ` · ${g.source}` : ''),
      showRow && h('div', {}, h('a', { href: linkTo(g.tbl, fakeRow) }, row ? title(g.tbl, row) : key.join(' · ')), h('span', { class: 'muted' }, ` · ${tableLabel(g.tbl)}`)),
      created && h('div', { class: 'diff' }, h('span', { class: 'chip hi' }, 'création')),
      (created ? [] : fields).map((c) => h('div', { class: 'diff' },
        h('b', {}, fieldLabel(c.field)), ' : ',
        c.old !== null && h('span', { class: 'old' }, display(g.tbl, c.field, c.old, fakeRow)), c.old !== null && ' → ',
        h('span', { class: 'new' }, c.new === null ? '(vide)' : display(g.tbl, c.field, c.new, fakeRow)),
        S.me.role === 'admin' && btn('', { icon: 'undo', small: true, variant: 'ghost', title: 'Remettre l’ancienne valeur', onclick: () => undoChange(c.seq) }))),
      created && fields.length > 0 && h('div', { class: 'diff muted' }, fields.map((c) => fieldLabel(c.field)).join(', ')),
      created && S.me.role === 'admin' && h('div', { class: 'diff' }, btn('Annuler la création', { icon: 'undo', small: true, variant: 'ghost', onclick: () => undoChange(g.items.find((c) => c.field === '*').seq) })));
  });
}
async function undoChange(seq) {
  if (!(await confirmBox('Annuler cette modification ?', 'L’ancienne valeur est remise, si personne n’a changé ce champ depuis. Une création annulée supprime la ligne.', 'Annuler la modification'))) return;
  try {
    const r = await api('POST', '/v1/admin/undo', { seq });
    await sync();
    toast(r.reverted ? 'Modification annulée' : `Rien à annuler : ${r.skipped.map((s) => s.reason).join(', ')}`, !r.reverted);
    route();
  } catch (e) {
    toast(e.message, true);
  }
}

function journal(params) {
  renderNav('journal');
  const contributor = params.get('contributor');
  const list = h('ul', { class: 'hist' });
  const more = h('div');
  let before = null;
  const load = async () => {
    const q = contributor ? `contributor=${contributor}` : 'recent=1';
    const { changes } = await api('GET', `/v1/history?${q}&limit=300${before ? `&before=${before}` : ''}`);
    list.append(...changeItems(groupChanges(changes), { showRow: true }));
    before = changes.length ? changes[changes.length - 1].seq : before;
    fill(more, changes.length === 300 ? h('div', { class: 'more' }, h('button', { class: 'linkbtn', onclick: load }, 'Plus ancien')) : '');
  };
  const pick = h('select', { onchange: (e) => (location.hash = e.target.value ? `#/journal?contributor=${e.target.value}` : '#/journal') },
    h('option', { value: '' }, 'Tous les contributeurs'),
    [...S.who].map(([id, name]) => h('option', { value: id, selected: String(id) === contributor }, name)));
  fill($main, 
    h('div', { class: 'head' }, h('h1', {}, 'Journal des modifications'), h('div', {}, pick)),
    h('div', { class: 'card' }, list, more));
  load().catch((e) => toast(e.message, true));
}

// ── Contributeurs ──
async function contributorsView() {
  renderNav('contributors');
  const { contributors } = await api('GET', '/v1/admin/contributors');
  const showToken = (name, token) => modal(
    h('h2', {}, `Jeton de ${name}`),
    h('p', {}, 'Il ne sera plus jamais affiché. Envoie-le à la personne par un canal privé ; l’ancien jeton ne marche plus.'),
    h('div', { class: 'token mono' }, token),
    (close) => h('div', { class: 'actions' },
      btn('Copier', { onclick: () => navigator.clipboard.writeText(token).then(() => toast('Copié')) }),
      btn('Fermer', { variant: 'primary', onclick: close })));
  const act = async (fn) => {
    try {
      await fn();
      await sync();
      contributorsView();
    } catch (e) {
      toast(e.message, true);
    }
  };
  const name = h('input', { type: 'text', placeholder: 'Pseudo', required: true });
  const role = h('select', {}, h('option', { value: 'contributor' }, 'Contributeur'), h('option', { value: 'admin' }, 'Admin'));
  fill($main, 
    h('div', { class: 'head' }, h('h1', {}, 'Contributeurs')),
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Ajouter')),
      h('form', {
        class: 'toolbar', onsubmit: (e) => {
          e.preventDefault();
          act(async () => {
            const r = await api('POST', '/v1/admin/contributors', { name: name.value.trim(), role: role.value });
            showToken(r.name, r.token);
          });
        },
      }, name, role, btn('Créer et obtenir son jeton', { variant: 'primary', type: 'submit', icon: 'plus' }))),
    h('div', { class: 'card' }, h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Pseudo', 'Rôle', 'Créé le', 'Dernière modification', 'Modifications', ''].map((c) => h('th', {}, c)))),
      h('tbody', {}, contributors.map((c) => h('tr', { class: c.revoked_at ? 'gone' : '' },
        h('td', {}, c.name), h('td', {}, c.role === 'admin' ? 'Admin' : 'Contributeur'), h('td', {}, fmtDate(c.created_at)),
        h('td', {}, fmtDate(c.last_change) || '—'), h('td', { class: 'num' }, c.change_count),
        h('td', {},
          btn('Ses modifications', { small: true, icon: 'journal', href: `#/journal?contributor=${c.id}` }), ' ',
          !c.revoked_at && h('button', {
            class: 'btn small', onclick: async () => {
              if (await confirmBox(`Nouveau jeton pour ${c.name} ?`, 'Son jeton actuel cessera de marcher immédiatement.', 'Créer un jeton', false)) {
                act(async () => showToken(c.name, (await api('POST', `/v1/admin/contributors/${c.id}/token`)).token));
              }
            },
          }, 'Nouveau jeton'), ' ',
          !c.revoked_at && c.id !== S.me.id && h('button', {
            class: 'btn small danger', onclick: async () => {
              if (await confirmBox(`Couper l’accès de ${c.name} ?`, 'Ses modifications restent ; son jeton ne marche plus. On peut ensuite annuler tout ce qu’il a envoyé.', 'Couper l’accès')) {
                act(() => api('POST', `/v1/admin/contributors/${c.id}/revoke`));
              }
            },
          }, 'Couper l’accès'), ' ',
          c.change_count > 0 && c.id !== S.me.id && h('button', {
            class: 'btn small danger', onclick: async () => {
              if (await confirmBox(`Annuler tout ce que ${c.name} a envoyé ?`, 'Chaque champ revient à sa valeur d’avant, sauf si quelqu’un l’a changé depuis ; ses créations sont supprimées.', 'Tout annuler')) {
                act(async () => {
                  const r = await api('POST', '/v1/admin/undo', { contributor: c.id });
                  toast(`${r.reverted} ligne(s) remises en état${r.skipped.length ? `, ${r.skipped.length} modification(s) sautée(s)` : ''}`);
                });
              }
            },
          }, 'Tout annuler')))))))));
}

// ── Résumé d'une fiche ──
const mapHref = (map, cells = []) => `#/r/maps/${encodeURIComponent(JSON.stringify([map]))}${cells.length ? `?focus=${cells.map((c) => c.join(',')).join(';')}` : ''}`;
function card(label, ...body) {
  return h('div', {}, h('div', { class: 'l' }, label), h('div', { class: 'v' }, body));
}
function valueNode(table, name, row) {
  const text = display(table, name, row[name], row);
  const link = refLink(table, name, row[name], row);
  return link ? h('a', { href: link }, text) : text;
}
function summaryCards(table, row) {
  const cards = (SUMMARY[table] || []).filter((f) => row[f] != null && row[f] !== '').map((f) => card(fieldLabel(f), valueNode(table, f, row)));
  if (table === 'maps') {
    const at = onMap(row.id);
    cards.unshift(card('Taille', row.width && row.height ? `${row.width} × ${row.height}` : '—'));
    cards.push(card('Monstres', new Set(at.spawns.map((s) => s.mob)).size), card('PNJ', at.npcs.length), card('Sorties', at.warps.length));
  }
  if (table === 'mobs') {
    const maps = new Set(live('spawns').filter((s) => s.mob === row.id).map((s) => s.map));
    cards.push(card('Cartes', maps.size), card('Butins', live('drops').filter((d) => d.mob === row.id).length));
  }
  if (table === 'npcs') {
    if (row.map) cards.push(card('Carte', h('a', { href: mapHref(row.map, [[row.x, row.y]]) }, refLabel('maps', row.map)), row.x != null && h('span', { class: 'muted' }, ` (${row.x}, ${row.y})`)));
    const roles = live('npc_roles').filter((r) => r.npc === row.id);
    cards.push(card('Rôles', roles.length ? roles.map((r) => [h('span', { class: 'chip npc' }, display('npc_roles', 'role', r.role, r)), ' ']) : '—'));
    const sells = live('shop_items').filter((r) => r.npc === row.id).length;
    if (sells) cards.push(card('Objets vendus', sells));
    // The same character placed elsewhere: the game gives each place its own id.
    const others = row.person ? live('npcs').filter((n) => n.person === row.person && n.id !== row.id) : [];
    if (others.length) {
      cards.push(card('Aussi présent à', others.map((n, i) => [i ? ', ' : '',
        h('a', { href: linkTo('npcs', n) }, n.map ? refLabel('maps', n.map) : n.id)])));
    }
  }
  if (table === 'items') {
    cards.push(card('Lâché par', live('drops').filter((d) => d.item === row.id).length), card('Vendu par', live('shop_items').filter((d) => d.item === row.id).length));
  }
  return cards.length ? h('div', { class: 'cards' }, cards) : null;
}

/** What matters first on a record: its place on the map. */
function overview(table, row, params) {
  if (table === 'maps') return h('div', { class: 'section' }, mapPanel(row, { focus: parseCells(params.get('focus')) }));
  if (table === 'npcs') {
    const onMapPart = row.map && get('maps', [row.map]) && h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h3', {}, 'Sur la carte')),
      mapPanel(get('maps', [row.map]), { focus: row.x != null ? [[row.x, row.y]] : [], compact: true }));
    const talk = dialogTree(row);
    return onMapPart || talk ? h('div', {}, onMapPart, talk) : null;
  }
  if (table === 'quests') return questWalkthrough(row);
  if (table === 'items') return itemVersions(row);
  if (table === 'events') return eventDates(row);
  if (table === 'mobs') {
    const byMap = new Map();
    for (const s of live('spawns').filter((x) => x.mob === row.id)) (byMap.get(s.map) || byMap.set(s.map, []).get(s.map)).push([s.x, s.y]);
    if (!byMap.size) return null;
    const box = h('div');
    const show = (mapId) => {
      fill(box, h('div', { class: 'section-head' }, h('h3', {}, 'Où le trouver'),
        h('div', { class: 'exits' }, [...byMap.keys()].map((m) => btn(`${refLabel('maps', m)} (${byMap.get(m).length})`, {
          small: true, icon: 'map', variant: m === mapId ? 'primary' : 'default', onclick: () => show(m),
        })))),
      get('maps', [mapId]) ? mapPanel(get('maps', [mapId]), { focus: byMap.get(mapId), compact: true }) : h('div', { class: 'muted' }, 'Carte inconnue.'));
    };
    show([...byMap.keys()][0]);
    return h('div', { class: 'section' }, box);
  }
  return null;
}
const parseCells = (s) => (s ? s.split(';').map((c) => c.split(',').map(Number)).filter((c) => c.length === 2 && c.every(Number.isFinite)) : []);

// ── Événements ──
const fmtDay = (d) => (d ? d.split('-').reverse().join('/') : '?');
/** An event's editions with their dates, the running one first. */
function eventDates(ev) {
  const today = new Date().toISOString().slice(0, 10);
  const eds = live('event_editions').filter((e) => e.event === ev.id).sort((a, b) => b.start.localeCompare(a.start));
  const prefill = { event: ev.id, id: `${ev.id}-${today.slice(0, 4)}` };
  return h('div', { class: 'section card' }, h('div', { class: 'card-head' }, icon('clock', 14), h('h3', {}, 'Dates'),
    S.me.role === 'admin' && btn('Nouvelle édition', { icon: 'plus', small: true, href: `#/new/event_editions?prefill=${encodeURIComponent(JSON.stringify(prefill))}` })),
    h('div', { class: 'body' }, eds.length ? h('ul', { class: 'hist' }, eds.map((e) => {
      const running = e.start <= today && (!e.end || today <= e.end);
      const n = Object.keys(S.schema.tables).filter((t) => S.schema.tables[t].content).reduce((k, t) => k + live(t).filter((r) => r.edition === e.id).length, 0);
      return h('li', {}, h('a', { href: linkTo('event_editions', e) }, e.id), ' : ',
        e.end ? `du ${fmtDay(e.start)} au ${fmtDay(e.end)}` : `depuis le ${fmtDay(e.start)}, fin inconnue`,
        running && [' ', h('span', { class: 'chip hi' }, 'en cours')], h('span', { class: 'muted' }, ` · ${n} ligne${n > 1 ? 's' : ''}`));
    })) : h('div', { class: 'muted' }, 'Aucune date : ajoute une édition (une par année pour un événement qui revient).')));
}

// ── Versions d'objets ──
/** The versions of an item side by side: image, faction, and what each changes from the item. */
function itemVersions(item) {
  const versions = live('item_variants').filter((v) => v.item === item.id);
  if (!versions.length) return null;
  const stats = (rows) => rows.map((r) => `${display('item_stats', 'stat', r.stat, r)} ${r.value > 0 ? '+' : ''}${r.value}`).join(', ');
  const base = stats(live('item_stats').filter((r) => r.item === item.id));
  return h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h3', {}, `Versions (${versions.length})`),
    btn('Ajouter', { icon: 'plus', small: true, href: `#/new/item_variants?prefill=${encodeURIComponent(JSON.stringify({ item: item.id }))}` })),
    h('div', { class: 'versions' }, versions.map((v) => {
      const own = live('item_variant_stats').filter((r) => r.item === item.id && r.variant === v.variant);
      const changes = ['level', 'rarity', 'weight', 'sell_price'].filter((k) => v[k] != null).map((k) => `${fieldLabel(k)} ${display('item_variants', k, v[k], v)}`);
      return h('a', { class: 'card version', href: linkTo('item_variants', v) }, thumb(v.image || item.image, 64, 'item'),
        h('div', {}, h('div', { class: 'qhead' }, h('b', {}, v.variant), v.faction && h('span', { class: 'chip' }, refLabel('factions', v.faction)), checkChip('item_variants', v)),
          v.description && h('div', { class: 'muted' }, v.description),
          changes.length > 0 && h('div', {}, changes.join(' · ')),
          h('div', { class: 'small' }, own.length ? `Bonus : ${stats(own)}` : base ? `Bonus de l’objet : ${base}` : '')));
    })));
}

// ── À vérifier ──
/** Content rows a tool deduced, waiting for a person to check them. */
const toCheck = () => Object.entries(S.schema.tables).filter(([, t]) => t.content)
  .flatMap(([table]) => live(table).filter((r) => r.to_check).map((row) => ({ table, row })));
async function markChecked(table, row) {
  await write([{ table, key: Object.fromEntries(T(table).key.map((k) => [k, row[k]])), set: { to_check: null } }]);
  await sync();
  toast('Marqué comme vérifié');
  route();
}
/** A chip saying why to check a row, with the button that clears it. */
function checkChip(table, row) {
  if (!row.to_check) return null;
  return h('span', { class: 'chip warn', title: row.to_check }, 'à vérifier',
    h('button', { class: 'linkbtn', title: 'C’est vérifié', onclick: (e) => { e.preventDefault(); e.stopPropagation(); markChecked(table, row); } }, icon('check', 11)));
}
/** Where a row to check is best seen: the quest or NPC page it belongs to, else the row itself. */
function checkHref(table, row) {
  if (row.quest && get('quests', [row.quest]) && table.startsWith('quest_')) return linkTo('quests', get('quests', [row.quest]));
  const place = table === 'dialogs' && placesOf(row).find((p) => get('quests', [p.quest]));
  if (place) return linkTo('quests', get('quests', [place.quest]));
  return linkTo(table, row);
}
function checkView() {
  renderNav('check');
  const all = toCheck();
  const byTable = new Map();
  for (const x of all) (byTable.get(x.table) || byTable.set(x.table, []).get(x.table)).push(x.row);
  fill($main,
    h('div', { class: 'head' }, h('h1', {}, 'À vérifier'), h('span', { class: 'sub' }, `${all.length} ligne${all.length > 1 ? 's' : ''}`)),
    h('p', { class: 'muted' }, 'Des valeurs déduites par un outil plutôt que vues ou saisies par quelqu’un. Ouvre la ligne, corrige-la si besoin, puis marque-la comme vérifiée.'),
    gameChangesCard(),
    !all.length && !gameChanges().length && h('div', { class: 'banner' }, 'Rien à vérifier.'),
    [...byTable].map(([table, rows]) => h('div', { class: 'card section' },
      h('div', { class: 'card-head' }, icon(TABLE_ICON[table] || 'link', 14), h('h3', {}, tableLabel(table)), h('span', { class: 'chip' }, rows.length)),
      h('div', { class: 'scroll' }, h('table', {}, h('tbody', {}, rows.map((r) => h('tr', {},
        h('td', {}, h('a', { href: checkHref(table, r) }, table === 'dialogs' ? `${refLabel('npcs', r.npc)} : « ${r.text.slice(0, 70)}${r.text.length > 70 ? '…' : ''} »` : title(table, r))),
        h('td', { class: 'muted' }, r.to_check),
        h('td', {}, btn('C’est vérifié', { small: true, icon: 'check', onclick: () => markChecked(table, r) }))))))))));
}

// ── Ce que les outils voient ──
// Un champ corrigé par quelqu'un ne change que si un outil en voit une nouvelle valeur après la correction. Sinon, ce
// qu'il voit et qui diffère de la correction attend ici.
const gameChanges = () => live('game_values').filter((g) => g.open && T(g.row_table));
const keyObj = (table, r) => Object.fromEntries(T(table).key.map((k) => [k, r[k]]));
const gvKey = (g) => ({ row_table: g.row_table, row_key: g.row_key, field: g.field, source: g.source });
const gvValue = (v) => { try { return JSON.parse(v); } catch { return undefined; } };
async function settleGame(g, take) {
  const key = JSON.parse(g.row_key);
  const ops = [{ table: 'game_values', key: gvKey(g), set: { open: false } }];
  if (take) ops.unshift({ table: g.row_table, key: Object.fromEntries(T(g.row_table).key.map((k, i) => [k, key[i]])), set: { [g.field]: gvValue(g.value) } });
  await write(ops);
  await sync();
  toast(take ? 'Valeur de l’outil prise' : 'Ta valeur est gardée');
  route();
}
function gameChangesCard() {
  const list = gameChanges();
  if (!list.length) return null;
  const val = (g, v) => {
    if (v == null) return '—';
    if (v.startsWith('#')) return '(trop long)';
    return display(g.row_table, g.field, gvValue(v), get(g.row_table, JSON.parse(g.row_key))) || '(vide)';
  };
  return h('div', { class: 'card section' },
    h('div', { class: 'card-head' }, icon('refresh', 14), h('h3', {}, 'Un outil voit autre chose'), h('span', { class: 'chip' }, list.length)),
    h('p', { class: 'muted' }, 'Ces champs ont été corrigés à la main, et un outil y voit une autre valeur. Elle n’est prise d’elle-même que si l’outil la voit changer après la correction. Prendre la sienne ou garder la tienne.'),
    h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Ligne'), h('th', {}, 'Champ'), h('th', {}, 'Valeur actuelle'), h('th', {}, 'Outil'), h('th', {}, 'Il disait'), h('th', {}, 'Il voit'), h('th', {}))),
      h('tbody', {}, list.map((g) => {
        const row = get(g.row_table, JSON.parse(g.row_key));
        return h('tr', {},
          h('td', {}, row ? h('a', { href: checkHref(g.row_table, row) }, `${tableLabel(g.row_table)} : ${title(g.row_table, row)}`) : g.row_key),
          h('td', {}, fieldLabel(g.field)),
          h('td', {}, row ? display(g.row_table, g.field, row[g.field], row) || '(vide)' : '—'),
          h('td', { class: 'muted' }, g.source),
          h('td', { class: 'muted' }, val(g, g.previous)),
          h('td', {}, h('b', {}, val(g, g.value))),
          h('td', {}, !g.value.startsWith('#') && btn('Prendre la sienne', { small: true, icon: 'check', onclick: () => settleGame(g, true) }), ' ',
            btn('Garder la mienne', { small: true, variant: 'ghost', onclick: () => settleGame(g, false) })));
      })))));
}

// ── Doublons ──
// Des lignes assez proches pour être la même chose : noms ou textes presque identiques (lettres, accents, chiffres et
// ponctuation mis à part), dans le même cadre (même quête, même PNJ, même carte…). Le score est la part de groupes de
// trois lettres en commun (coefficient de Dice).
const normText = (s) => fold(s ?? '').replace(/<[^>]+>/g, ' ').replace(/\d+/g, '#').replace(/[^a-z#]+/g, ' ').trim();
function trigrams(s) {
  const t = ` ${s} `;
  const m = new Map();
  for (let i = 0; i < t.length - 2; i++) m.set(t.slice(i, i + 3), (m.get(t.slice(i, i + 3)) || 0) + 1);
  return m;
}
function dice(a, b) {
  let common = 0;
  let total = 0;
  for (const [g, n] of a) { common += Math.min(n, b.get(g) || 0); total += n; }
  for (const n of b.values()) total += n;
  return total ? (2 * common) / total : 0;
}
// Par table : le texte comparé, le cadre (seules les lignes d'un même cadre sont comparées), le score minimum, et ce
// qui exclut une paire (deux pièces d'équipement du même nom aux images différentes sont deux objets).
const DUPLICATE_RULES = {
  maps: { text: (r) => r.name, group: (r) => `${r.width}x${r.height}`, min: 0.85 },
  mobs: { text: (r) => r.name, min: 0.8 },
  npcs: { text: (r) => r.name, group: (r) => r.map ?? '', min: 0.85 },
  items: { text: (r) => r.name, min: 0.9, skip: (a, b) => a.category === 'gear' && a.name === b.name && a.image !== b.image },
  skills: { text: (r) => r.name, group: (r) => r.rank ?? '', min: 0.85 },
  quests: { text: (r) => r.name, min: 0.8 },
  quest_steps: { text: (r) => r.text, group: (r) => r.quest, min: 0.85 },
  dialogs: { text: (r) => r.text, group: (r) => r.npc, min: 0.75, skip: (a, b) => a.variant_of === b.dialog || b.variant_of === a.dialog },
  recipes: { text: (r) => `${r.item} ${r.job ?? ''}`, min: 0.99 },
};
function duplicates() {
  if (S.dups && S.dupsAt === S.seq) return S.dups;
  const decided = new Set(live('same_as').flatMap((d) => [`${d.row_table}|${d.row_key}|${d.other_key}`, `${d.row_table}|${d.other_key}|${d.row_key}`]));
  const out = [];
  for (const [table, rule] of Object.entries(DUPLICATE_RULES)) {
    if (!T(table)) continue;
    const groups = new Map();
    for (const r of live(table)) {
      const text = normText(rule.text(r));
      if (!text) continue;
      const g = rule.group ? String(rule.group(r)) : '';
      (groups.get(g) || groups.set(g, []).get(g)).push({ r, grams: trigrams(text) });
    }
    for (const list of groups.values()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const [a, b] = [list[i].r, list[j].r];
          if (decided.has(`${table}|${keyOf(table, a)}|${keyOf(table, b)}`) || rule.skip?.(a, b)) continue;
          const score = dice(list[i].grams, list[j].grams);
          if (score >= rule.min) out.push({ table, a, b, score });
        }
      }
    }
  }
  S.dupsAt = S.seq;
  return (S.dups = out.sort((x, y) => y.score - x.score));
}
/** The writable fields of a row, as the API takes them. */
function rowSet(table, r) {
  const t = T(table);
  const all = { ...t.fields, ...(t.content ? S.schema.content_fields : {}) };
  return Object.fromEntries(Object.entries(all).filter(([k]) => !t.key.includes(k) && r[k] != null && r[k] !== '')
    .map(([k, f]) => [k, f.type === 'bool' ? !!r[k] : r[k]]));
}
// Fusion : la ligne gardée prend les champs vides de l'autre ; tout ce qui pointait vers l'autre pointe vers elle (une
// ligne dont la clé change est recréée à la nouvelle clé, sauf si elle y existe déjà) ; l'autre est supprimée, et la
// paire notée, pour que les imports écrivent désormais sur la ligne gardée.
async function mergeRows(table, keep, drop) {
  const t = T(table);
  const ops = [];
  const fillIn = Object.fromEntries(Object.entries(rowSet(table, drop)).filter(([k]) => k !== 'to_check' && (keep[k] == null || keep[k] === '')));
  if (Object.keys(fillIn).length) ops.push({ table, key: keyObj(table, keep), set: fillIn });
  const changed = new Map();
  for (const u of usages(table, drop)) {
    for (const r of u.rows) {
      const id = `${u.table}|${keyOf(u.table, r)}`;
      const c = changed.get(id) || changed.set(id, { table: u.table, r, next: { ...r } }).get(id);
      if (u.field) c.next[u.field] = keep.id;
      else for (const [local, remote] of Object.entries(u.parentCols)) c.next[local] = keep[remote];
    }
  }
  const creates = [];
  const sets = [];
  const deletes = [];
  for (const { table: ut, r, next } of changed.values()) {
    if (T(ut).key.every((k) => next[k] === r[k])) {
      sets.push({ table: ut, key: keyObj(ut, r), set: Object.fromEntries(Object.keys(next).filter((k) => next[k] !== r[k]).map((k) => [k, next[k]])) });
      continue;
    }
    const there = get(ut, T(ut).key.map((k) => next[k]));
    if (!there || there.deleted) creates.push({ table: ut, key: keyObj(ut, next), set: rowSet(ut, next) });
    deletes.push({ table: ut, key: keyObj(ut, r), delete: true });
  }
  ops.push(...creates, ...sets, ...deletes.reverse(), { table, key: keyObj(table, drop), delete: true },
    { table: 'same_as', key: { row_table: table, row_key: keyOf(table, drop), other_key: keyOf(table, keep) }, set: { verdict: 'same' } });
  for (let i = 0; i < ops.length; i += 200) await write(ops.slice(i, i + 200));
  await sync();
  toast(`Fusionné dans « ${title(table, keep)} »`);
  route();
}
async function notSame(table, a, b) {
  const [x, y] = [keyOf(table, a), keyOf(table, b)].sort();
  await write([{ table: 'same_as', key: { row_table: table, row_key: x, other_key: y }, set: { verdict: 'different' } }]);
  await sync();
  route();
}
function pairCard({ table, a, b, score }) {
  const t = T(table);
  const fields = Object.keys({ ...t.fields, ...(t.content ? S.schema.content_fields : {}) })
    .filter((k) => (a[k] != null && a[k] !== '') || (b[k] != null && b[k] !== ''));
  const side = (r, other) => h('div', {},
    h('a', { href: linkTo(table, r) }, h('b', {}, title(table, r))),
    h('table', {}, h('tbody', {}, fields.map((k) => h('tr', { class: (r[k] ?? null) !== (other[k] ?? null) ? 'dirty' : '' },
      h('td', { class: 'muted' }, fieldLabel(k)), h('td', {}, String(display(table, k, r[k], r) ?? '').slice(0, 300)))))),
    h('div', { class: 'muted' }, `${usages(table, r).reduce((n, u) => n + u.rows.length, 0)} lignes y renvoient · ${fmtDate(r.created_at)}`));
  return h('div', { class: 'card section' },
    h('div', { class: 'card-head' }, icon(TABLE_ICON[table] || 'link', 14), h('h3', {}, tableLabel(table)), h('span', { class: 'chip' }, `${Math.round(score * 100)} %`)),
    h('div', { class: 'pair' }, side(a, b), side(b, a)),
    h('div', { class: 'pair-actions' },
      btn('Même chose : garder la gauche', { small: true, icon: 'check', onclick: async () => (await confirmBox('Fusionner', `« ${title(table, b)} » sera fusionné dans « ${title(table, a)} » puis supprimé.`, 'Fusionner', false)) && mergeRows(table, a, b) }),
      btn('Même chose : garder la droite', { small: true, icon: 'check', onclick: async () => (await confirmBox('Fusionner', `« ${title(table, a)} » sera fusionné dans « ${title(table, b)} » puis supprimé.`, 'Fusionner', false)) && mergeRows(table, b, a) }),
      btn('Différents', { small: true, variant: 'ghost', onclick: () => notSame(table, a, b) })));
}
function duplicatesView(params) {
  renderNav('same');
  const all = duplicates();
  const only = params.get('table');
  const shown = all.filter((d) => !only || d.table === only);
  const counts = new Map();
  for (const d of all) counts.set(d.table, (counts.get(d.table) || 0) + 1);
  fill($main,
    h('div', { class: 'head' }, h('h1', {}, 'Doublons possibles'), h('span', { class: 'sub' }, `${all.length} paire${all.length > 1 ? 's' : ''}`)),
    h('p', { class: 'muted' }, 'Des lignes assez proches pour être la même chose (nom ou texte presque identique, dans la même quête, chez le même PNJ, sur une carte de même taille…). « Même chose » fusionne les deux ; « Différents » ne la propose plus.'),
    h('div', { class: 'chips' },
      h('a', { href: '#/same', class: 'chip' + (only ? '' : ' hi') }, 'Tout'),
      [...counts].map(([table, n]) => h('a', { href: `#/same?table=${table}`, class: 'chip' + (only === table ? ' hi' : '') }, `${tableLabel(table)} ${n}`))),
    !shown.length && h('div', { class: 'banner' }, 'Aucun doublon possible.'),
    shown.slice(0, 50).map(pairCard),
    shown.length > 50 && h('p', { class: 'muted' }, `Et ${shown.length - 50} autres : traite d'abord celles-ci.`));
}

// ── Dialogues ──
/** The quests a dialogue is said in. */
const placesOf = (d) => live('dialog_places').filter((p) => p.npc === d.npc && p.dialog === d.dialog);
const byOptionId = (a, b) => Number(a.option_id) - Number(b.option_id) || String(a.option_id).localeCompare(String(b.option_id));
/**
 * One dialogue as the player meets it: its text, its reminders (said instead until the step is done), and each
 * answer with the dialogue it leads to, shown in place when that one has no place of its own.
 */
function dialogBlock(d, { showNpc = false, showQuest = false, seen = new Set(), leadIn = false } = {}) {
  seen.add(`${d.npc}|${d.dialog}`);
  // What comes just before, when it has no place of its own: the opening line whose answer leads here.
  const before = leadIn ? live('dialog_options').filter((o) => o.npc === d.npc && o.next === d.dialog)
    .map((o) => ({ o, from: get('dialogs', [o.npc, o.dialog]) })).filter(({ from }) => from && !placesOf(from).length && from.variant_of == null) : [];
  const mine = live('dialogs').filter((x) => x.npc === d.npc);
  const reminders = mine.filter((x) => x.variant_of === d.dialog);
  const answers = live('dialog_options').filter((o) => o.npc === d.npc && o.dialog === d.dialog).sort(byOptionId);
  const head = h('div', { class: 'qhead' },
    showNpc && h('a', { class: 'chip npc', href: linkTo('npcs', get('npcs', [d.npc]) || { id: d.npc }) }, refLabel('npcs', d.npc)),
    d.opens && h('span', { class: 'chip' }, 'Début de conversation'),
    showQuest && placesOf(d).map((p) => h('a', { class: 'chip', href: linkTo('quests', get('quests', [p.quest]) || { id: p.quest }) },
      `${refLabel('quests', p.quest)}${p.step != null ? ` · étape ${p.step}` : ' · propose la quête'}`)),
    checkChip('dialogs', d),
    h('a', { class: 'muted', href: linkTo('dialogs', d), title: 'Modifier' }, icon('edit', 12)));
  return h('div', { class: 'card dialog', id: `dlg-${d.npc}-${d.dialog}` }, head,
    before.map(({ o, from }) => h('div', { class: 'leadin' }, h('p', { class: 'dtext muted' }, from.text),
      h('div', { class: 'dopt' }, '» ', h('b', {}, o.label)))),
    h('p', { class: 'dtext' }, d.text),
    reminders.map((r) => {
      seen.add(`${r.npc}|${r.dialog}`);
      return h('div', { class: 'reminder' }, h('div', { class: 'muted' }, 'Ensuite, tant que ce n’est pas fait : ', checkChip('dialogs', r),
        h('a', { class: 'muted', href: linkTo('dialogs', r), title: 'Modifier' }, ' ', icon('edit', 11))), h('p', { class: 'dtext' }, r.text));
    }),
    answers.map((o) => {
      const next = o.next && get('dialogs', [d.npc, o.next]);
      const inline = next && !placesOf(next).length && next.variant_of == null && !seen.has(`${next.npc}|${next.dialog}`) && seen.size < 40;
      return h('div', { class: 'dopt' }, '» ', o.label,
        o.quest_option != null && h('span', { class: 'chip hi' }, 'choix de la quête'),
        next && !inline && h('a', { class: 'muted', href: '#', onclick: (e) => { e.preventDefault(); document.getElementById(`dlg-${next.npc}-${next.dialog}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, ' → suite'),
        inline && dialogBlock(next, { seen }));
    }));
}
/** Dialogues that are reached from an answer of another: shown under it rather than on their own. */
function followUps(npc) {
  return new Set(live('dialog_options').filter((o) => o.npc === npc && o.next).map((o) => o.next));
}
/** An NPC's dialogues: quest by quest in the order they are said, then the others. */
function dialogTree(npc) {
  const all = live('dialogs').filter((d) => d.npc === npc.id);
  if (!all.length) return null;
  const after = followUps(npc.id);
  const seen = new Set();
  const places = live('dialog_places').filter((p) => p.npc === npc.id);
  const placed = new Set(places.map((p) => p.dialog));
  const top = all.filter((d) => d.variant_of == null && (placed.has(d.dialog) || !after.has(d.dialog)));
  const quests = [...new Set(places.map((p) => p.quest))];
  const others = top.filter((d) => !placed.has(d.dialog)).sort((a, b) => (b.opens ? 1 : 0) - (a.opens ? 1 : 0));
  return h('div', { class: 'section' },
    h('div', { class: 'section-head' }, h('h3', {}, `Dialogues (${all.length})`),
      btn('Ajouter', { icon: 'plus', small: true, href: `#/new/dialogs?prefill=${encodeURIComponent(JSON.stringify({ npc: npc.id }))}` })),
    quests.map((q) => h('div', { class: 'dialogs' }, h('h4', {}, h('a', { href: linkTo('quests', get('quests', [q]) || { id: q }) }, refLabel('quests', q))),
      places.filter((p) => p.quest === q).sort((a, b) => (a.step ?? -1) - (b.step ?? -1)).map((p) => [p, get('dialogs', [p.npc, p.dialog])])
        .filter(([, d]) => d && d.variant_of == null).map(([p, d]) => [
          h('div', { class: 'muted small' }, p.step == null ? 'Propose la quête' : `Pendant l’étape ${p.step}`), dialogBlock(d, { seen })]))),
    others.length > 0 && h('div', { class: 'dialogs' }, quests.length > 0 && h('h4', {}, 'Hors quête'), others.map((d) => dialogBlock(d, { seen }))));
}

// ── Carte ──
/** Cells of a map in a base64 bitmap; with `unset`, the cells it leaves out. */
function mapCells(map, b64, unset = false) {
  if (!map.width) return [];
  const bytes = b64 ? atob(b64) : '';
  const out = [];
  for (let i = 0; i < map.width * map.height; i++) {
    if (!!(bytes.charCodeAt(i >> 3) & (1 << (i & 7))) !== unset) out.push([i % map.width, Math.floor(i / map.width)]);
  }
  return out;
}
/** Cells not seen yet: in neither bitmap. Only once the map has started being walked. */
function unseenCells(map) {
  if (!map.free) return [];
  const seen = new Set([...mapCells(map, map.blocked), ...mapCells(map, map.free)].map(String));
  return mapCells(map, null, true).filter((c) => !seen.has(String(c)));
}
/** Everything placed on a map, optionally for one variant only ('' = base map). */
function onMap(mapId, variant = null) {
  const v = (r) => variant === null || (r.variant ?? '') === variant;
  return {
    spawns: live('spawns').filter((r) => r.map === mapId && v(r)),
    warps: live('warps').filter((r) => r.map === mapId && v(r)),
    npcs: live('npcs').filter((r) => r.map === mapId),
  };
}
function warpLabel(w) {
  return `→ ${refLabel('maps', w.to_map)}${w.min_level ? ` (niv. ${w.min_level}+)` : ''}`;
}
function mapPanel(map, { focus = [], compact = false } = {}) {
  const variants = live('map_variants').filter((r) => r.map === map.id);
  let variant = '';
  let picked = focus.length === 1 ? focus[0] : null;
  const wrap = h('div', { class: compact ? '' : 'mapwrap' });
  const side = h('div', { class: 'card cellbox' });
  const board = h('div');

  const draw = () => {
    const at = onMap(map.id, variant);
    const cells = new Map();
    const cell = (x, y) => {
      const k = `${x},${y}`;
      if (!cells.has(k)) cells.set(k, { x, y, spawns: [], npcs: [], warps: [] });
      return cells.get(k);
    };
    for (const s of at.spawns) cell(s.x, s.y).spawns.push(s);
    for (const n of at.npcs) if (n.x != null) cell(n.x, n.y).npcs.push(n);
    for (const w of at.warps) cell(w.x, w.y).warps.push(w);
    const focusSet = new Set(focus.map((c) => c.join(',')));
    const image = (variant && variants.find((v) => v.variant === variant)?.image) || map.image;

    if (!map.width || !map.height) {
      fill(board, h('div', { class: 'banner' }, 'Dimensions inconnues : renseigne la largeur et la hauteur dans la fiche pour voir le plan.'));
    } else {
      const W = map.width;
      const H = map.height;
      const el = h('div', { class: 'map' + (image ? '' : ' noimg'), style: { aspectRatio: `${W} / ${H}`, maxWidth: `calc(${compact ? 46 : 72}vh * ${W / H})` } });
      if (image) {
        const img = h('img', { src: '/img/' + image, alt: '' });
        img.addEventListener('error', () => { img.remove(); el.classList.add('noimg'); });
        el.append(img);
      }
      el.append(h('div', { class: 'grid-lines', style: {
        backgroundImage: 'linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px)',
        backgroundSize: `calc(100% / ${W}) calc(100% / ${H})`,
      } }));
      const unseen = unseenCells(map);
      for (const [cls, list] of [['blocked', mapCells(map, map.blocked)], ['unseen', unseen]]) {
        for (const [x, y] of list) {
          el.append(h('div', { class: cls, style: { left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, width: `${100 / W}%`, height: `${100 / H}%` } }));
        }
      }
      for (const c of cells.values()) {
        if (c.x < 0 || c.y < 0 || c.x >= W || c.y >= H) continue;
        const n = c.spawns.length + c.npcs.length + c.warps.length;
        const first = c.warps[0] ? 'warp' : c.npcs[0] ? 'npc' : 'mob';
        const pic = first === 'npc' ? c.npcs[0].map_icon : first === 'mob' ? get('mobs', [c.spawns[0].mob])?.image : null;
        const mk = h('div', { class: `mk ${first}${pic ? '' : ' dot'}` }, pic && thumbImg(pic), n > 1 && h('span', { class: 'pill' }, n));
        const tip = [...c.warps.map(warpLabel), ...c.npcs.map((x) => `${x.name} (PNJ)`),
          ...c.spawns.map((s) => `${refLabel('mobs', s.mob)}${s.group_size ? ` ×${s.group_size}` : ''}`)].join('\n');
        const k = `${c.x},${c.y}`;
        const onlyWarp = c.warps.length === 1 && n === 1 && get('maps', [c.warps[0].to_map]);
        el.append(h('div', {
          class: 'cell' + (focusSet.has(k) ? ' focus' : '') + (picked && picked.join(',') === k ? ' picked' : ''),
          title: `${tip}\n(${c.x}, ${c.y})${onlyWarp ? ' · clic : y aller' : ''}`,
          style: { left: `${(c.x / W) * 100}%`, top: `${(c.y / H) * 100}%`, width: `${100 / W}%`, height: `${100 / H}%` },
          onclick: (e) => {
            if (onlyWarp && !e.shiftKey) location.hash = mapHref(c.warps[0].to_map, c.warps[0].to_x != null ? [[c.warps[0].to_x, c.warps[0].to_y]] : []);
            else { picked = [c.x, c.y]; draw(); }
          },
        }, mk));
      }
      // Empty cells: one layer that finds the cell under the pointer.
      el.addEventListener('click', (e) => {
        if (e.target.closest('.cell')) return;
        const r = el.getBoundingClientRect();
        picked = [Math.floor(((e.clientX - r.left) / r.width) * W), Math.floor(((e.clientY - r.top) / r.height) * H)];
        draw();
      });
      fill(board,
        h('div', { class: 'legend muted' },
          h('span', {}, h('span', { class: 'sw mob' }), ' monstre'), h('span', {}, h('span', { class: 'sw npc' }), ' PNJ'), h('span', {}, h('span', { class: 'sw warp' }), ' sortie'),
          map.blocked && h('span', {}, h('span', { class: 'sw blocked' }), ' case bloquée'),
          unseen.length > 0 && h('span', {}, h('span', { class: 'sw unseen' }), ` pas encore vue (${unseen.length})`),
          variants.length > 0 && h('select', { class: 'variant', onchange: (e) => { variant = e.target.value; draw(); } },
            h('option', { value: '' }, 'Carte de base'), variants.map((v) => h('option', { value: v.variant, selected: v.variant === variant }, `Variante : ${v.variant}`))),
          h('span', {}, `Clic sur une sortie : la carte suivante ; sur une case : son contenu${compact ? '' : ' (Maj+clic pour une sortie)'}.`)),
        el);
    }
    drawSide(at, cells);
  };

  const addBtn = (label, table, prefill) => btn(label, { small: true, icon: 'plus', href: `#/new/${table}?prefill=${encodeURIComponent(JSON.stringify(prefill))}` });
  const drawSide = (at, cells) => {
    const exits = h('div', { class: 'exits' }, at.warps.length
      ? [...new Map(at.warps.map((w) => [w.to_map, w])).values()].map((w) => btn(refLabel('maps', w.to_map), { small: true, icon: 'exit', href: mapHref(w.to_map) }))
      : h('span', { class: 'muted' }, 'Aucune sortie relevée.'));
    const arrivals = [...new Set(live('warps').filter((w) => w.to_map === map.id).map((w) => w.map))];
    let here = null;
    if (picked) {
      const [x, y] = picked;
      const c = cells.get(`${x},${y}`) || { spawns: [], npcs: [], warps: [] };
      const variantKey = { variant };
      here = [
        h('h4', {}, `Case ${x}, ${y}`),
        h('ul', {},
          c.warps.map((w) => h('li', {}, icon('exit', 14), h('a', { href: mapHref(w.to_map, w.to_x != null ? [[w.to_x, w.to_y]] : []) }, warpLabel(w)),
            h('a', { class: 'muted', href: linkTo('warps', w), title: 'Modifier la sortie' }, icon('edit', 12)))),
          c.npcs.map((n) => h('li', {}, thumb(n.map_icon, 24, 'npc'), h('a', { href: linkTo('npcs', n) }, n.name),
            live('teleports').filter((t) => t.npc === n.id).map((t) => h('a', { class: 'chip', href: mapHref(t.to_map) }, `→ ${refLabel('maps', t.to_map)}`)))),
          c.spawns.map((s) => h('li', {}, thumb(get('mobs', [s.mob])?.image, 24, 'monster'), h('a', { href: linkTo('mobs', get('mobs', [s.mob]) || { id: s.mob }) }, refLabel('mobs', s.mob)),
            s.group_size && h('span', { class: 'muted' }, `×${s.group_size}`), h('a', { class: 'muted', href: linkTo('spawns', s), title: 'Modifier l’apparition' }, icon('edit', 12)))),
          !c.warps.length && !c.npcs.length && !c.spawns.length && h('li', { class: 'muted' }, 'Rien de relevé ici.')),
        h('div', { class: 'acts' },
          addBtn('Monstre', 'spawns', { map: map.id, x, y, ...variantKey }),
          addBtn('PNJ', 'npcs', { map: map.id, x, y }),
          addBtn('Sortie', 'warps', { map: map.id, x, y, ...variantKey }),
          btn('', { small: true, variant: 'ghost', icon: 'close', title: 'Fermer', onclick: () => { picked = null; draw(); } })),
      ];
    }
    fill(side, h('div', { class: 'body' },
      here || h('div', { class: 'muted' }, 'Choisis une case pour voir ce qu’elle contient et y ajouter un monstre, un PNJ ou une sortie.'),
      h('h4', { class: 'section' }, 'Sorties'), exits,
      arrivals.length > 0 && [h('h4', { class: 'section' }, 'On y arrive depuis'), h('div', { class: 'exits' }, arrivals.map((m) => btn(refLabel('maps', m), { small: true, icon: 'back', href: mapHref(m) })))],
      compact && h('div', { class: 'section' }, btn('Ouvrir la carte', { icon: 'map', href: mapHref(map.id, focus) }))));
  };

  draw();
  return add(wrap, [board, side]);
}
function thumbImg(path) {
  const img = h('img', { src: '/img/' + path, alt: '' });
  img.addEventListener('error', () => { img.parentElement?.classList.add('dot'); img.remove(); });
  return img;
}

// ── Atlas : toutes les cartes, par zone ──
function atlas() {
  renderNav('atlas');
  const q = h('input', { type: 'search', placeholder: 'Filtrer les cartes…' });
  const body = h('div');
  const draw = () => {
    const f = fold(q.value.trim());
    const zones = new Map();
    for (const m of live('maps').filter((m) => !f || fold(m.name).includes(f)).sort((a, b) => a.name.localeCompare(b.name, 'fr'))) {
      const z = m.zone ? refLabel('zones', m.zone) : 'Sans zone';
      (zones.get(z) || zones.set(z, []).get(z)).push(m);
    }
    fill(body, [...zones].sort(([a], [b]) => (a === 'Sans zone') - (b === 'Sans zone') || a.localeCompare(b, 'fr')).map(([z, maps]) => h('div', { class: 'section' },
      h('div', { class: 'section-head' }, h('h3', {}, z), h('span', { class: 'muted' }, `${maps.length} carte${maps.length > 1 ? 's' : ''}`)),
      h('div', { class: 'atlas' }, maps.map((m) => {
        const at = onMap(m.id);
        const known = m.width && m.height;
        return h('a', { class: 'tile' + (known ? '' : ' stub'), href: mapHref(m.id) },
          h('div', { class: 'pic' }, m.image ? thumbImg(m.image) : icon('map', 28)),
          h('div', { class: 'name' }, m.name),
          h('div', { class: 'muted' }, known
            ? `${new Set(at.spawns.map((s) => s.mob)).size} monstres · ${at.npcs.length} PNJ · ${at.warps.length} sorties`
            : 'Pas encore visitée'));
      })))));
  };
  q.addEventListener('input', draw);
  fill($main, h('div', { class: 'head' }, icon('compass', 20), h('h1', {}, 'Atlas des cartes'), q), body);
  draw();
}

// ── Images du jeu ──
function allImagePaths() {
  const out = new Set();
  for (const [t, fields] of Object.entries(IMAGE_OF)) for (const r of live(t)) for (const f of fields) if (r[f]) out.add(r[f]);
  return [...out];
}
function imagesCard() {
  const status = h('div', { class: 'body muted' }, 'Vérification…');
  const box = h('div', { class: 'card section' }, h('div', { class: 'card-head' }, icon('image', 16), h('h2', {}, 'Images du jeu')), status);
  const paths = allImagePaths();
  api('POST', '/v1/admin/images/status', { paths }).then(({ enabled, present, used_bytes: used, quota_bytes: quota }) => {
    if (!enabled) return fill(status, 'Le stockage des images (R2) n’est pas branché.');
    const pct = Math.round((used / quota) * 100);
    const gauge = h('p', { class: pct >= 80 ? 'bad' : '' }, `Stockage : ${(used / 1e6).toFixed(1)} Mo sur ${quota / 1e6} Mo autorisés (${pct} %).`,
      pct >= 80 ? ' Bientôt plein : les copies seront refusées à 100 %.' : '');
    const have = new Set(present);
    const missing = paths.filter((p) => !have.has(p));
    if (!missing.length) return fill(status, gauge, `Les ${paths.length} images utilisées sont copiées.`);
    const go = btn(`Copier les ${missing.length} images manquantes`, { icon: 'download', variant: 'primary', onclick: async () => {
      go.disabled = true;
      const failed = [];
      for (let i = 0; i < missing.length; i += 25) {
        fill(status, `Copie… ${i}/${missing.length}`);
        try {
          const r = await api('POST', '/v1/admin/images/copy', { paths: missing.slice(i, i + 25) });
          failed.push(...r.failed);
        } catch (e) {
          failed.push({ path: missing.slice(i, i + 25).join(', '), error: e.message });
        }
      }
      fill(status, failed.length ? h('div', {}, `${failed.length} image(s) non copiées :`, h('ul', {}, failed.slice(0, 20).map((f) => h('li', { class: 'mono' }, `${f.path} : ${f.error}`))))
        : `Les ${missing.length} images sont copiées.`);
    } });
    fill(status, gauge, h('p', {}, `${paths.length - missing.length} images sur ${paths.length} sont copiées depuis le jeu.`), go);
  }).catch((e) => fill(status, e.message));
  return box;
}

// ── Déroulé d'une quête ──
/** "500 XP", "2 × Potion de vie", "la compétence Escamotage". */
function rewardText(r) {
  if (['xp', 'gold', 'ap', 'mp', 'honor'].includes(r.kind)) return `${r.quantity ?? '?'} ${enumLabel(r.kind)}`;
  const name = display('quest_rewards', 'target', r.target, r);
  const link = refLink('quest_rewards', 'target', r.target, r);
  const label = r.kind === 'item' ? [r.quantity > 1 ? `${r.quantity} × ` : '', link ? h('a', { href: link }, name) : name]
    : [`${enumLabel(r.kind)} `, link ? h('a', { href: link }, name) : name];
  return h('span', {}, label);
}
/** Rewards as chips; those sharing a pool read "A ou B (au hasard)". */
function rewardList(rewards) {
  const pools = new Map();
  const out = [];
  for (const r of rewards) {
    if (r.pool == null) out.push([r]);
    else if (pools.has(r.pool)) pools.get(r.pool).push(r);
    else { const g = [r]; pools.set(r.pool, g); out.push(g); }
  }
  return out.map((g) => h('span', { class: 'chip hi' },
    g.map((r, i) => [i ? ' ou ' : '', rewardText(r), r.class ? ` (${display('quest_rewards', 'class', r.class, r)})` : '',
      r.faction ? ` (${refLabel('factions', r.faction)})` : '']),
    g.length > 1 ? ' — au hasard' : '',
    h('a', { class: 'muted', href: linkTo('quest_rewards', g[0]), title: 'Modifier' }, ' ', icon('edit', 11))));
}
function questWalkthrough(q) {
  const of = (t) => live(t).filter((r) => r.quest === q.id);
  const steps = of('quest_steps').sort((a, b) => a.step - b.step);
  const needs = of('quest_step_needs');
  const extraNpcs = of('quest_step_npcs');
  const choices = of('quest_choices').sort((a, b) => a.choice - b.choice);
  const options = of('quest_options').sort((a, b) => a.option - b.option);
  const rewards = of('quest_rewards').sort((a, b) => a.reward - b.reward);
  const plain = (r) => r.choice == null;
  const npcLink = (id) => h('a', { href: linkTo('npcs', get('npcs', [id]) || { id }) }, refLabel('npcs', id));
  const add = (label, table, prefill) => btn(label, { small: true, icon: 'plus', variant: 'ghost', href: `#/new/${table}?prefill=${encodeURIComponent(JSON.stringify(prefill))}` });
  const nextReward = rewards.reduce((m, r) => Math.max(m, r.reward + 1), 0);

  const choiceBlock = (c) => h('div', { class: 'qchoice' },
    h('div', {}, h('span', { class: 'chip' }, enumLabel(c.kind)), ' ', h('a', { href: linkTo('quest_choices', c) }, c.question || 'Choix'), ' ', checkChip('quest_choices', c)),
    h('ul', {}, options.filter((o) => o.choice === c.choice).map((o) => {
      const own = rewards.filter((r) => r.choice === c.choice && r.option === o.option);
      const path = steps.filter((s) => s.choice === c.choice && s.option === o.option);
      return h('li', {}, c.kind === 'quiz' && (o.correct ? h('span', { class: 'ok', title: 'Bonne réponse' }, icon('check', 12)) : h('span', { class: 'muted' }, '·')),
        h('a', { href: linkTo('quest_options', o) }, o.label),
        own.length > 0 && [' → ', rewardList(own)],
        path.length > 0 && h('span', { class: 'muted' }, ` → étapes ${path.map((s) => s.step).join(', ')}`),
        o.next_step != null && h('span', { class: 'muted' }, ` → étape ${o.next_step}`));
    })),
    add('Option', 'quest_options', { quest: q.id, choice: c.choice, option: options.filter((o) => o.choice === c.choice).length }));

  const qPlaces = live('dialog_places').filter((p) => p.quest === q.id);
  const said = (step) => {
    const list = qPlaces.filter((p) => (p.step ?? null) === step).map((p) => get('dialogs', [p.npc, p.dialog]))
      .filter((d) => d && d.variant_of == null).sort((a, b) => a.npc.localeCompare(b.npc) || a.dialog.localeCompare(b.dialog));
    if (!list.length) return null;
    const unsure = list.filter((d) => d.to_check || live('dialogs').some((r) => r.npc === d.npc && r.variant_of === d.dialog && r.to_check)).length;
    return h('details', { class: 'qdialogs' }, h('summary', {}, `Dialogues (${list.length})`, unsure > 0 && h('span', { class: 'chip warn' }, `${unsure} à vérifier`)),
      list.map((d) => dialogBlock(d, { showNpc: true, leadIn: true })));
  };
  const stepBlock = (s) => {
    const n = needs.filter((x) => x.step === s.step);
    const npcsHere = [s.npc, ...extraNpcs.filter((x) => x.step === s.step).map((x) => x.npc)].filter(Boolean);
    return h('li', { class: 'qstep' },
      h('div', { class: 'qhead' }, h('span', { class: 'num' }, s.step), h('a', { href: linkTo('quest_steps', s) }, s.text || '(étape sans texte)'),
        s.option != null && h('span', { class: 'chip' }, `si « ${options.find((o) => o.choice === s.choice && o.option === s.option)?.label || '?'} »`)),
      npcsHere.length > 0 && h('div', { class: 'muted' }, 'Avec ', npcsHere.map((id, i) => [i ? ', ' : '', npcLink(id)])),
      n.length > 0 && h('div', {}, 'Demande : ', n.map((x) => h('span', { class: 'chip' },
        ['item', 'mob'].includes(x.kind) ? [`${x.quantity ?? '?'} × `, display('quest_step_needs', 'target', x.target, x)] : `${x.quantity ?? '?'} ${enumLabel(x.kind)}`,
        x.class && ` (${x.class})`, x.option != null && ` (si « ${options.find((o) => o.choice === x.choice && o.option === x.option)?.label || '?'} »)`,
        h('a', { class: 'muted', href: linkTo('quest_step_needs', x), title: 'Modifier' }, ' ', icon('edit', 11)), ' ', checkChip('quest_step_needs', x)))),
      said(s.step),
      rewards.filter((r) => plain(r) && r.step === s.step).length > 0 && h('div', {}, 'Terminée, donne : ', rewardList(rewards.filter((r) => plain(r) && r.step === s.step))),
      choices.filter((c) => c.step === s.step).map(choiceBlock),
      add('Besoin', 'quest_step_needs', { quest: q.id, step: s.step, need: n.reduce((m, x) => Math.max(m, x.need + 1), 0), kind: 'item' }));
  };
  const startRewards = rewards.filter((r) => plain(r) && r.step == null);
  const startChoices = choices.filter((c) => c.step == null);
  // A mutual exclusion is stored both ways: shown once.
  const links = live('quest_prereqs').filter((p) => p.quest === q.id
    || (p.required === q.id && !(p.kind === 'excludes' && live('quest_prereqs').some((o) => o.quest === q.id && o.required === p.quest))));
  const qlink = (id) => h('a', { href: linkTo('quests', get('quests', [id]) || { id }) }, refLabel('quests', id));
  return h('div', { class: 'section card' },
    h('div', { class: 'card-head' }, icon('quest', 14), h('h3', {}, 'Déroulé'),
      add('Étape', 'quest_steps', { quest: q.id, step: steps.length }),
      add('Choix', 'quest_choices', { quest: q.id, choice: choices.length, kind: 'path' }),
      add('Récompense', 'quest_rewards', { quest: q.id, reward: nextReward })),
    h('div', { class: 'body' },
      links.length > 0 && h('div', { class: 'qlinks' }, links.map((p) => h('div', {},
        p.quest === q.id
          ? [p.kind === 'excludes' ? 'Ferme la quête ' : 'Demande d’avoir fini ', qlink(p.required)]
          : [p.kind === 'excludes' ? 'Fermée par ' : 'Ouvre ', qlink(p.quest)],
        p.reason && h('span', { class: 'muted' }, ` (${p.reason})`)))),
      (startRewards.length > 0 || startChoices.length > 0 || said(null)) && h('div', { class: 'qend' }, h('h4', {}, 'En acceptant la quête'),
        said(null), startRewards.length > 0 && h('div', {}, 'Donne : ', rewardList(startRewards)), startChoices.map(choiceBlock)),
      steps.length ? h('ol', { class: 'qsteps' }, steps.map(stepBlock)) : h('div', { class: 'muted' }, 'Aucune étape relevée.'),
      !rewards.length && h('div', { class: 'muted qend' }, 'Aucune récompense relevée.')));
}

start();
