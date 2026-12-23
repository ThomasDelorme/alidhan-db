# Base partagée Alidhan : proposition de modèle (v1)

Brouillon de travail, à discuter entre alidhan-tools, ali-wiki et alidhan.aika.ovh.

## La proposition

Une base commune pour le **contenu du jeu** : cartes, monstres, PNJ, objets, compétences, quêtes.

- Une base relationnelle (SQLite pour commencer, Postgres si on l'héberge ailleurs) derrière une petite API HTTP.
- Lecture ouverte à tous, plus un export JSON complet et public.
- Écriture avec un jeton personnel par contributeur.
- Une interface d'administration web pour gérer toute la base.
- Chaque fiche garde sa valeur actuelle ; chaque modification est gardée à part, pour pouvoir l'annuler.
- Chaque outil garde son interface et se synchronise par l'API : « donne-moi tout depuis la modification N ».

## Périmètre de la v1

Dedans : cartes, monstres, PNJ, objets, compétences, quêtes, et les liens entre eux.

Dehors : tout ce qui concerne un joueur (coups, stats de personnage, progression de quête, notes),
et les taux de drop. Le lien « ce monstre lâche cet objet » est gardé, sans taux.

Dehors aussi pour la v1, même si nos outils les relèvent déjà :
- les prix de l'hôtel des ventes (fixés par les joueurs, ils changent tout le temps) ;
- les dialogues des PNJ et leurs branches (gros volume, à ajouter dans une v2).

Prendre une sortie de carte coûte toujours 15 PM : c'est une règle du jeu, pas une donnée par sortie.

## Rôles

| Rôle | Peut |
|---|---|
| Contributeur | Ajouter et modifier le contenu depuis son outil |
| Admin | Tout ce que fait un contributeur, plus : l'interface d'administration, les événements et leurs dates, les mises à jour du jeu, l'annulation de modifications, la gestion des contributeurs |

## Interface d'administration

- Parcourir et chercher dans chaque table ; créer, modifier, supprimer n'importe quelle ligne.
- Gérer les événements et leurs éditions, et les mises à jour du jeu (dates saisies à la main).
- Voir l'historique d'une fiche ou d'un contributeur ; annuler une modification, ou tout ce qu'un contributeur a envoyé.
- Créer, révoquer ou changer le rôle d'un contributeur.

## Identifiants

- Quand le jeu donne un identifiant dès qu'on voit la chose, on le prend : cartes, PNJ, recettes.
- Sinon, un slug du nom français : monstres (`araignee-chasseuse-jaune`), objets, quêtes (`penurie-de-fer`),
  compétences (`boule-de-feu-2`, le rang en chiffres). L'id du jeu d'une quête ou d'une compétence, connu plus
  tard, va dans `game_id` : la ligne ne change pas de clé.
- Jamais un texte d'affichage comme `"Araignée chasseuse (jaune)"`.

## Colonnes communes

Sur chaque ligne de contenu et de lien :

| Colonne | Sens |
|---|---|
| `source` | L'outil qui l'a envoyée |
| `contributor` | Qui l'a envoyée |
| `seen_at` | Date du relevé dans le jeu (la version du jeu s'en déduit, voir « Mises à jour du jeu ») |
| `event` | Événement ou saison (vide = permanent) |
| `edition` | Édition précise de l'événement (vide = toutes les éditions) |
| `to_check` | Pourquoi quelqu'un doit vérifier la ligne : une valeur déduite par un outil plutôt que vue (« Place dans la quête déduite par l'outil »). Vide une fois vérifiée ; un import ne la remet pas |
| `created_at`, `updated_at` | Dates |
| `deleted` | Suppression douce : la ligne reste, marquée supprimée |

## Listes de référence

Petites listes gérées par les admins, pour que les trois outils emploient les mêmes valeurs.

| Liste | Valeurs relevées aujourd'hui |
|---|---|
| `classes` | Archer, Moine, Magicien… |
| `stats` | vitality, strength, accuracy, swiftness, magic, wisdom |
| `item_categories` | gear, potion (consommable), object (ressource), questObject |
| `slots` | HEAD, TORSO, LEGS, FEET, RIGHT_HAND, LEFT_HAND, BOTH_HANDS, OTHER |
| `weapon_types` | MELEE, RANGED, MAGIC, et outils de récolte : MINING, SKINNING |
| `rarities` | COMMON… (liste à compléter) |
| `jobs` | BLACKSMITH, TAILOR, ALCHEMIST, TANNER, JEWELER, COOKER, GUNSMITH |
| `job_grades` | DEBUTANT, APPRENTI… |
| `skill_types` | attack, alteration, heal, passive, trap |
| `danger_levels` | NORMAL, HARD, DEADLY |
| `link_behaviours` | NEVER… (quand un objet se lie à son porteur ; liste à compléter) |
| `roles` | rôles de PNJ, voir plus bas |

## Tables de contenu

| Table | Clé | Champs principaux |
|---|---|---|
| `zones` | dossier des images de ses cartes (`cyrosh` pour `maps/cyrosh/…`, `borgovil` pour `maps/strongholds/borgovil/…`) | nom |
| `factions` | premier mot du nom (`cartel`, `royalistes`, `exiles`, `brigands`, `ermites`) | nom, description, image |
| `maps` | id du jeu | nom, description (celle qu'affiche une sortie qui y mène), zone (remplie par la base d'après le dossier de l'image si elle n'est pas donnée et que la zone existe), faction du territoire, largeur, hauteur, image, zone d'XP réduite (oui/non), cases bloquées |
| `map_variants` | carte + variante (`hiver`, `automne`…) | image, déclencheur : événement, quête, ou inconnu |
| `mobs` | slug nom + variante | nom, variante, description, niveau (le jeu ne le donne plus : alidhan-tools ne l'envoie pas), PV (le jeu ne les donne plus : alidhan-tools envoie son estimation, dégâts infligés ÷ part de vie perdue), dégâts, danger (déconseillé : le jeu le calcule selon le niveau de celui qui regarde ; alidhan-tools le laisse vide), temps de réapparition, image |
| `npcs` | type + id du jeu (`questNpc:53`) | nom, description, carte, x, y, `map_icon`, `portrait`, `person` (slug du nom : le même personnage placé ailleurs, sous un autre id, a le même) |
| `items` | slug du nom ; un équipement : slug du nom + code (`insigne-du-conscrit-ufbw`) | voir ci-dessous |
| `skills` | id du jeu (`20`) ; slug du nom (`boule-de-feu-2`) tant qu'il n'est pas vu | id du jeu, nom, rang (I, II…), classe, type, description, coût en PA, coût en mana, recharge, portée, niveau minimum, nombre d'améliorations maximum, image |
| `quests` | id du jeu ; slug du nom (`penurie-de-fer`) tant qu'il n'est pas vu | id du jeu, nom, description, niveau minimum, répétable, faction (quête réservée à ses membres), `mapped` (oui : fiche « Validée », un admin l'a relue et tout y est ; vide : « WIP » ; ne se change qu'à la main, par un admin) ; les gains sont dans `quest_rewards` |
| `dialogs` | PNJ + id du dialogue (donné par la base) | texte ; ouvre la conversation (oui/non) ; dialogue dont il est le rappel ; `step_id` du jeu (seulement s'il a des réponses) ; ses quêtes sont dans `dialog_places` |
| `recipes` | id du jeu ; `métier-résultat` (`tanner-bottes-renforcees`) tant qu'il n'est pas vu | objet obtenu, quantité, métier, grade, niveau, coût en PA, durée |

Les cases bloquées (`blocked`) et libres (`free`) sont des masques de bits en base64 : un bit par case, la case (x, y)
étant le bit n° y × largeur + x, rangé dans l'octet n° bit ÷ 8, bit de poids faible d'abord. Le jeu ne montre que les
cases voisines du personnage : une carte se complète en la parcourant, et une case absente des deux n'a pas encore
été vue. Le jeu peut déplacer des obstacles : pour une case, ce qu'on a vu en dernier l'emporte. Si beaucoup de cases
changent d'un coup (6 ou plus), la carte est marquée à vérifier.

Un dialogue se lit à ses places (`dialog_places`) : une par quête où il est dit, avec l'étape pendant laquelle il
l'est, donc qu'il termine (sans étape : il propose la quête). Les mêmes mots peuvent servir plusieurs quêtes. Seule
une place vue dans le jeu ou posée par une personne y entre, jamais une place devinée. Un rappel (« Où sont mes 20
X ? », dit tant que l'étape n'est pas faite) porte `variant_of`, le dialogue qu'il répète, et prend sa place. Un
dialogue atteint seulement par une réponse n'a pas de place à lui : il suit la réponse (`dialog_options.next`).

Les dialogues gardent les accords du jeu tels quels : `{prêt|prête}`, `{e}`. Un dialogue vu plusieurs fois
avec d'autres nombres (compteurs d'événement) reste un seul dialogue.

Le jeu ne donne pas d'id à un dialogue : la base lui en donne un, tiré de son texte. Un outil n'a rien à calculer :
partout où il nomme un dialogue (clé, `variant_of`, `next`, `dialog_places`), il peut donner `{ "text": "…" }` à la
place de l'id. La base calcule l'id, crée le dialogue s'il n'existe pas (avec ce texte) et renvoie les clés obtenues
(`keys`). `POST /v1/dialog-ids` `{ "texts": [...] }` donne les ids sans rien écrire. Seule chose à faire avant
d'envoyer : remplacer le nom de son personnage par `{perso}`.

Le calcul, pour information :

1. Le texte envoyé par le jeu (`dialog`), sans balises HTML, entités décodées (`&nbsp;` → espace, `&amp;` → `&`…).
2. Le nom du personnage qui parle au PNJ remplacé par `{perso}` ; les accords `{ami|amie}` gardés tels quels.
3. Chaque suite de chiffres remplacée par `#`, chaque suite d'espaces ou de retours à la ligne par une espace, sans
   espace au début ni à la fin.
4. Les 12 premiers caractères hexadécimaux du SHA-256 (UTF-8) du résultat.

`<p>Il me faut 12 os.</p><p>Merci  {ami|amie} !</p>` → `Il me faut # os. Merci {ami|amie} !` → `b3cbe72cd1ba`.

Le même texte donne le même id, qui que ce soit qui l'ait vu et dans n'importe quel ordre. Un nouveau dialogue doit
avoir l'id de son texte ; une fois créé, son id ne change plus, même si une personne corrige le texte. Un texte
reformulé par le jeu est un nouveau dialogue : l'onglet « Doublons » propose de les rapprocher.

Les PNJ ont un id par type dans le jeu : `questNpc:53` et `merchant:53` sont deux PNJ différents.
La clé garde donc le type. Si un même personnage a deux ids (marchand et donneur de quête), on les relie
plutôt que de les fusionner (voir questions ouvertes).

### Objets

| Champ | Sens |
|---|---|
| `name`, `description`, `image` | |
| `category` | équipement, consommable, ressource, objet de quête |
| `slot` | emplacement, pour un équipement |
| `weapon_type` | type d'arme ou d'outil |
| `class` | classe qui peut le porter (vide = toutes) |
| `level` | niveau requis |
| `rarity` | rareté affichée par le jeu |
| `weight` | poids |
| `sell_price` | prix de revente à un marchand |
| `effect` | pour un consommable : texte (« Rend 160 points de vie ») |
| `requires_allegiance` | il faut avoir rejoint une faction pour le porter |
| `link_behaviour` | quand il se lie à son porteur (`NEVER` : jamais) |
| `upgrade_cost` | coût d'amélioration d'un exemplaire neuf (il augmente avec la qualité) |

Un objet, un consommable, une ressource ou un objet de quête n'a qu'un exemplaire par nom : son id est le slug
de son nom (`ailes-de-mouche`).

Un équipement, lui, peut partager son nom avec d'autres : l'Insigne du conscrit existe pour chaque faction et avec
plusieurs bonus, l'Armure du conscrit en homme et en femme, sous la même description. Chaque pièce est donc un
objet à part, dont l'id est calculé à partir d'elle seule, sans regarder si une autre porte le même nom :

- **id** = slug du nom + un code de 4 caractères tiré de son image et de ses bonus de base
  (`armure-du-conscrit-z7ct`). Deux relevés de la même pièce donnent le même code, quel que soit le joueur.
- Un relevé sans bonus (la liste d'un marchand) rejoint la seule pièce de ce nom qui a son image ; sans pièce,
  il en crée une, au code tiré de l'image seule.
- **`game_id`** : le numéro du modèle de la pièce dans le jeu (`GearTemplate:465` → `465`), quand on l'a vu
  (marchand, recette). L'inventaire ne donne que l'exemplaire du joueur, jamais son modèle.
- L'id ne change plus une fois donné. Si le jeu change les bonus d'une pièce, son nouveau code retrouve la ligne
  existante : même `game_id`, même exemplaire vu avant et après, ou seule ligne de ce nom avec cette image.

Un objet n'est créé qu'à partir d'un relevé où on le voit en entier (inventaire, coffre, marchand, recette,
enchères), jamais depuis un butin ou une récompense qui ne donne que son nom. Ce qui nomme un équipement (butin,
récompense, besoin de quête, ingrédient) pointe vers la pièce que désigne son numéro ou son image ; sans ces
indices et s'il y a plusieurs pièces de ce nom, vers la première, à vérifier (`to_check` liste les autres).

`item_variants` et `item_variant_stats` ne servent plus aux équipements (chaque version est une pièce).

Les bonus vont dans `item_stats` : une ligne par objet et par stat, seulement quand le bonus n'est pas nul.

## Tables de liens

Une ligne par lien : ajouter un lien n'écrase jamais celui d'un autre.

| Table | Clé | Sens |
|---|---|---|
| `item_stats` | objet + stat | bonus que donne l'objet |
| `spawns` | monstre + carte + x + y (+ variante de carte) | ce monstre a été vu sur cette case ; taille du groupe |
| `drops` | monstre + objet | ce monstre peut lâcher cet objet ; `tier` facultatif (commun / rare / très rare) ; version, si on la connaît |
| `warps` | carte + x + y (+ variante de carte) | carte et case où mène cette sortie ; niveau minimum |
| `npc_roles` | PNJ + rôle | rôle pris dans `roles` |
| `shop_items` | PNJ + objet | ce que vend un marchand, et son prix ; version de l'objet s'il en a plusieurs |
| `teleports` | PNJ + carte d'arrivée | où envoie un téléporteur ; niveaux min et max ; coût en PM, PA et or (ex. 30 PM pour le Transporteur d'Alidhan) |
| `item_variants` | objet + version | faction, image, description, niveau, rareté, poids, prix de revente de cette version |
| `item_variant_stats` | version + stat | bonus de cette version, quand ils diffèrent de ceux de l'objet |
| `dialog_places` | dialogue + quête | étape pendant laquelle il est dit (vide : il propose la quête) |
| `dialog_options` | dialogue + id de la réponse dans le jeu (`option_id`) | ce que le joueur peut répondre ; dialogue du même PNJ auquel la réponse mène ; option de quête qu'elle choisit |
| `trainers` | PNJ + compétence | ce qu'enseigne un maître ; prix, niveau minimum |
| `recipe_ingredients` | recette + objet | quantité |
| `recipe_teachers` | recette + PNJ | prix pour l'apprendre |
| `quest_givers` | quête + PNJ | qui donne la quête |
| `quest_roles` | quête + n° de rôle | qui parle au joueur (« le garde ») : nom du rôle ; `gives` : il donne la quête |
| `quest_role_npcs` | rôle + PNJ | les PNJ qui tiennent ce rôle ; `seen` : vu dans cette quête (oui), ne la donne pas (non), à confirmer (vide) ; faction, si ce n'est pas celle de sa carte |
| `quest_steps` | quête + n° d'étape | texte de l'étape, PNJ à voir, rôle ; choix et option si l'étape n'existe que sur ce chemin ; `position` : place dans la lecture (vide : le numéro) ; `outcome` et `next_step` : la suite, si ce n'est pas l'étape suivante ; `fixed_name` : le nom du PNJ dans le texte ne change pas |
| `quest_step_texts` | étape + PNJ | le texte exact relevé avec un autre PNJ du rôle |
| `quest_step_npcs` | étape + PNJ | les autres PNJ d'une étape qui en a plusieurs |
| `quest_step_needs` | étape + n° de besoin | objet à apporter, monstre à tuer, XP, or, PA, PM ou honneur à payer ; quantité ; classe ou option dont il dépend |
| `quest_choices` | quête + n° de choix | étape qu'il termine (vide : en acceptant la quête) ; sorte : `path` (change la suite), `quiz` (une bonne réponse, les autres font recommencer), `pick` (récompense au choix) ; question |
| `quest_options` | choix + n° d'option | libellé ; `npc` : le PNJ à voir ou le coffre à ouvrir, si l'option en est un ; bonne réponse (quiz) ; `outcome` : ce qu'elle cause ; étape suivante |
| `quest_option_needs` | option + n° de besoin | ce que coûte la réponse : comme `quest_step_needs` |
| `quest_rewards` | quête + n° de récompense | XP, or, PA, PM, honneur, objet, compétence, classe, accès à une carte ou quête débloquée (`quest`) ; quantité ; étape qui la donne (vide : en acceptant la quête) ; option, classe ou faction dont elle dépend ; tirage au sort ; `quest_item` : objet donné pour la quête elle-même (une lettre à porter), pas une récompense gardée |
| `quest_prereqs` | quête + autre quête | `requires` : quête à finir avant ; `excludes` : prendre l'une ferme l'autre ; raison |

Une quête se lit étape par étape : chaque étape demande des objets ou des ressources, peut poser un choix,
et donne des récompenses quand elle est terminée.

- **Récompense au hasard** (« +5 000 ou +50 000 XP ») : une ligne par issue possible, avec le même numéro de
  tirage (`pool`). Pas de probabilité, comme pour les butins.
- **Chemins** (« option A : ceci, puis cela ; option B : autre chose ») : les étapes propres à un chemin portent
  le choix et l'option qui y mènent ; les récompenses propres à une option aussi. alidhan-tools les déduit : une
  étape vue seulement par des personnages ayant pris la même réponse est de ce chemin (à vérifier).
- **Effet d'une réponse** (`outcome`) : `next` fait avancer (vers `next_step`, sinon l'étape suivante), `end` termine
  la quête, `stay` ne change rien : la question sera reposée, et ce n'est pas un parcours. Vide : pas encore vu.
- **Choix sans dialogue** (« Noir et blanc » : deux coffres, une seule clef) : une option peut être une réponse, un PNJ
  ou une autre action. Un coffre est un PNJ du jeu. Avec `npc`, ce que ce PNJ dit (`dialog_places`) et donne à cette
  étape va avec l'option ; l'import d'alidhan-tools y range seul ses récompenses. Plusieurs PNJ à une même étape ne
  prouvent pas un choix : seule une personne le dit.
- **Numéro d'étape** : c'est son identité, il ne change jamais ; les outils et les dialogues s'y réfèrent. L'ordre de
  lecture est dans `position`.
- **Plusieurs PNJ pour une même quête** (les gardes de Merulik, un par faction) : un rôle tenu par plusieurs PNJ. Le
  même nom sous un autre id ne prouve rien : il faut l'ajouter au rôle. `quest_givers`, `quest_steps.npc` et
  `quest_step_npcs` restent à jour pour qui ne lit pas les rôles.
- **Nom du PNJ dans le texte** : le texte reste lisible tel quel (« Écouter Nicen parler… »). Avec un autre PNJ du rôle,
  on lit `quest_step_texts`, sinon on remplace le nom : c'est alors déduit, pas vu.
- **Récompense selon la classe** : même étape, une ligne par classe, avec `class`.
- **Demande selon la classe** (« Le Noël d'une nouvelle ère » : 15 pommes de pin pour un Moine, des bougies pour
  un Magicien…) : une ligne de `quest_step_needs` par objet et par classe, avec `class`. Selon une option : `choice`
  et `option`.
- **Selon la faction** : `quests.faction` réserve la quête à une faction ; `quest_rewards.faction` réserve une
  récompense à ses membres. Un objet à plusieurs versions donné en récompense est celui de la faction du joueur.
- `quests` porte aussi le niveau minimum et si la quête se refait.

`roles` reprend les types de PNJ du jeu : `questNpc`, `merchant`, `guard`, `innkeeper`, `conveyor`
(téléporteur), `craftsman`, `instructor`, `banker`, `arena`, `registrar`, `auctionNpc`, `specialNpc`,
`blacksmith`. Un PNJ peut en avoir plusieurs.

## Événements

| Table | Clé | Champs principaux |
|---|---|---|
| `events` | slug (`noel`, `hiver`) | nom, type (`event` ou `season`) |
| `event_editions` | slug (`noel-2026`) | événement, début, fin |

- `event = noel`, sans édition : revient à chaque Noël (même PNJ, mêmes quêtes).
- `event = noel`, `edition = noel-2027` : n'existe que cette année-là.
- Dans le doute, on reste au niveau de l'événement ; un admin peut préciser l'édition plus tard.
- Sur un lien, l'événement porte sur le lien : un monstre permanent qui lâche un objet seulement à Noël
  a l'événement sur la ligne `drops`.
- Les saisons sont des événements : une variante d'hiver pointe vers `hiver`.
- Hors de ses dates, le contenu d'un événement est inactif, pas supprimé.
- Un outil peut proposer l'événement en cours ; le contributeur confirme.

## Mises à jour du jeu

Le jeu n'affiche pas de numéro de version que nos outils sauraient lire. Les admins saisissent donc chaque
mise à jour à la main :

| Table | Clé | Champs principaux |
|---|---|---|
| `updates` | date | nom, notes, numéro de build (facultatif, si on en trouve un un jour) |

La version d'une fiche se déduit de son `seen_at` : « vu après la mise à jour du 3 décembre ».

## Synchronisation et conflits

- Chaque modification reçoit un numéro croissant ; un outil demande tout ce qui suit son dernier numéro.
- La base garde les modifications champ par champ : deux personnes qui changent deux champs différents ne se gênent pas.
- Sur le même champ, la plus récente l'emporte ; l'ancienne valeur reste dans l'historique.
- Une suppression est une modification comme une autre : elle se synchronise et s'annule.
- Une écriture est un import (ce qu'un outil a vu, `"import": true`, avec `seen_at`) ou une correction (une personne).
  Le serveur garde, pour chaque champ corrigé et chaque outil, ce que l'outil y a vu en dernier (`game_values` :
  `value`, `previous`, `seen_at`). Un import ne remplace une correction que si l'outil voit une valeur différente de son
  relevé précédent, vue après la correction : un outil mal réglé ou en retard répète sa valeur et ne l'efface pas ; une
  vraie mise à jour du jeu change ce qu'il voit, et le champ la suit. Sinon, une valeur qui diffère de la correction
  attend dans « À vérifier » (`open`) : prendre celle de l'outil ou garder la sienne.
- Les cases d'une carte corrigée suivent la même règle case par case : une case pas encore vue est ajoutée, seule une
  case bloquée d'un côté et libre de l'autre attend une personne.
- Une étape de quête relevée avec un autre PNJ du même rôle, au même texte au nom près, n'est pas ajoutée : son texte va
  dans `quest_step_texts`, le PNJ à confirmer devient vu, et `same_as` renvoie son numéro vers l'étape connue.
- Annuler une correction rend le champ aux imports ; annuler un import est une correction.
- Deux lignes qui sont la même chose (un texte que le jeu a reformulé, une carte relevée deux fois) : la page
  « À vérifier » propose les paires assez proches (texte ou nom presque identique, dans le même cadre). « Même chose »
  fusionne : la ligne gardée prend les champs vides de l'autre, tout ce qui pointait vers l'autre pointe vers elle, et
  la paire est notée dans `same_as` (`same`) pour que les imports écrivent désormais sur la ligne gardée.
  « Différents » est noté aussi (`different`) : la paire n'est plus proposée.

## Historique

`changes` : numéro, table, clé, champ, ancienne valeur, nouvelle valeur, contributeur, date.

## Questions ouvertes

1. Variantes de monstres : une couleur = un monstre, ou un monstre avec des variantes ?
2. Coordonnées : les trois outils ont-ils la même grille (origine, x, y) ?
3. Version du jeu : le jeu expose-t-il un numéro de build quelque part (noms de scripts, réponses de l'API) ?
4. Images : liens vers les images du jeu, ou copies ? À voir avec les développeurs du jeu.
5. Hébergement : qui fait tourner la base ?
6. Rôles de PNJ : lesquels les autres équipes distinguent-elles déjà ?
7. Variantes de carte : même id du jeu avec une autre image, ou nouvel id ? À vérifier pendant l'hiver.
8. Les monstres ont-ils aussi une petite et une grande image ?
9. PNJ à plusieurs ids : un même personnage peut-il être `questNpc` et `merchant` à la fois ? Si oui, comment les relier ?
10. Objets et monstres : le jeu a-t-il un id interne qu'on pourrait lire, plutôt qu'un slug du nom ?
11. Temps de réapparition : une valeur fixe (comme ali-wiki : 60 s, 224 h) ou un intervalle mesuré (comme alidhan-tools) ?
