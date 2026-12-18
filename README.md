# Base partagée Alidhan

L'API de la base commune du contenu d'Alidhan Renaissance : un Worker Cloudflare devant une base D1 (SQLite).
Le modèle de données et ses raisons : [`docs/data-model.md`](docs/data-model.md).

| Fichier | Rôle |
|---|---|
| `src/schema.ts` | Les tables et leurs champs : la validation, les migrations et `GET /v1/schema` en découlent |
| `src/write.ts` | L'écriture : validation, références, droits, historique champ par champ |
| `src/read.ts` | La lecture : synchronisation, export complet, tables, historique |
| `src/admin.ts` | Contributeurs, jetons, annulation |
| `migrations/` | Le schéma SQL. `0001` et `0002` sont générés par `scripts/gen-sql.ts` ; les suivants s'écrivent à la main |

## Lire

Sans jeton.

| Requête | Réponse |
|---|---|
| `GET /v1/schema` | Les tables, leurs clés et leurs champs |
| `GET /v1/sync?since=N&limit=1000` | Toutes les lignes modifiées après le numéro `N`, supprimées comprises, par table. Redemander avec `since=next` tant que `more` est vrai |
| `GET /v1/dump` | Toute la base, sans les lignes supprimées. Répond 304 si rien n'a changé (`If-None-Match`) |
| `GET /v1/tables/{table}?after=N` | Une table, par pages |
| `GET /v1/history?table=mobs&key=["ent"]` | L'historique d'une ligne (jeton requis) |

Chaque ligne porte `seq` (numéro de sa dernière modification), `deleted`, `created_by`, `contributor`
(dernier à l'avoir changée), `created_at`, `updated_at` ; les lignes de contenu aussi `source`, `seen_at`,
`event` et `edition`.

## Écrire

`POST /v1/changes` avec `Authorization: Bearer <jeton>` :

```json
{
  "source": "ali-wiki",
  "ops": [
    { "table": "mobs", "key": { "id": "araignee-chasseuse-jaune" },
      "set": { "name": "Araignée chasseuse", "variant": "jaune", "hp": 120, "seen_at": "2026-12-14T10:00:00Z" } },
    { "table": "spawns", "key": { "mob": "araignee-chasseuse-jaune", "map": "102", "x": 0, "y": 9, "variant": "" },
      "set": { "group_size": 2 } },
    { "table": "drops", "key": { "mob": "ent", "item": "pomme-de-pin" }, "delete": true }
  ]
}
```

- **Créer ou modifier, c'est pareil** : si la ligne n'existe pas, elle est créée (les champs obligatoires doivent
  alors être là) ; sinon seuls les champs de `set` changent.
- **Tout ou rien** : si une opération est refusée, aucune n'est appliquée. La réponse donne l'opération (`op`)
  et le champ (`field`) en cause ; l'outil peut la retirer de sa file et renvoyer le reste.
- **Conflits** : champ par champ, la dernière écriture reçue l'emporte ; l'ancienne valeur reste dans l'historique.
  Une écriture qui ne change rien n'est pas enregistrée.
- **Références** : une ligne citée (monstre, carte, valeur de liste…) doit exister et ne pas être supprimée,
  dans la base ou plus tôt dans la même requête.
- **Vide** : dans une clé, `""` veut dire « aucun » (`variant: ""` = la carte de base). Ailleurs, `""` vaut `null`.
- **`seen_at`** : la date du relevé. Elle n'est mise à jour que si l'opération change autre chose.
- **Supprimer** : `"delete": true` ; restaurer : `"set": { "deleted": false }`. Seul le créateur de la ligne ou
  un admin peut le faire. Une ligne supprimée reste dans `sync`, marquée `deleted: 1`.
- **Limites** : 200 opérations par requête, 1 Mo, 30 requêtes par minute et par contributeur.
- **`source`** : un outil connu de la liste `sources` (`alidhan-tools`, `ali-wiki`, `aika`, `admin`).
- **Dialogues** : un dialogue se nomme par son texte, `{ "text": "…" }`, à la place de son id ; la base calcule l'id
  et le renvoie dans `keys` (voir `docs/data-model.md`). `POST /v1/dialog-ids` `{ "texts": [...] }` donne les ids
  sans rien écrire.
- **Import** : un outil qui envoie ce qu'il a vu dans le jeu ajoute `"import": true`, et chaque ligne de contenu doit
  alors porter `seen_at` (une date future est ramenée à l'heure de réception). Une écriture sans `import` est celle d'une
  personne : une correction. Un champ corrigé n'est remplacé par un import que si ce que l'outil voit a changé depuis
  son relevé précédent **et** a été vu après la correction ; un outil qui répète une ancienne valeur ne l'efface donc
  jamais. Sinon le champ est laissé tel quel, listé dans la réponse (`kept: [{ op, field }]`), et ce que voit l'outil
  est noté dans `game_values`, à revoir s'il diffère de la correction. Une ligne supprimée par une personne n'est pas
  recréée par un import.
- **Tables admin** (`lists`, `events`, `event_editions`, `updates`) : écriture réservée aux admins.

## Administrer

Avec un jeton admin.

| Requête | Effet |
|---|---|
| `POST /v1/admin/contributors` `{ "name": "...", "role": "contributor" }` | Crée un contributeur ; la réponse donne son jeton, une seule fois |
| `GET /v1/admin/contributors` | Liste, avec date et nombre de modifications |
| `POST /v1/admin/contributors/{id}/token` | Nouveau jeton ; l'ancien ne marche plus |
| `POST /v1/admin/contributors/{id}/revoke` | Coupe l'accès |
| `POST /v1/admin/undo` `{ "seq": N }` | Annule une modification |
| `POST /v1/admin/undo` `{ "contributor": id, "since": N }` | Annule tout ce qu'un contributeur a envoyé (après `N`) |

Une annulation ne remet un champ en arrière que si personne ne l'a changé depuis ; une ligne créée par les
modifications annulées est supprimée. La réponse liste ce qui a été sauté et pourquoi.

## Images

Le jeu ne sert ses images qu'à sa propre page : le Worker en garde une copie dans R2 (`alidhan-images`), servie sous `/img/<chemin>` (ex. `/img/monsters/ent.png`). Une écriture qui nomme une image absente la fait copier aussitôt ; un admin copie les autres images manquantes depuis la vue d'ensemble (« Images du jeu »), ou par `POST /v1/admin/images/copy` `{ "paths": [...] }` (25 au plus).

Garde-fous contre la facture (R2 est gratuit jusqu'à 10 Go) :

- seul le Worker écrit dans R2, et refuse toute copie au-delà de `IMAGE_QUOTA_MB` (1000 Mo, dans `wrangler.jsonc`) ; 5 Mo au plus par image ;
- les images passent par le cache de Cloudflare, pour limiter les lectures R2 ;
- la vue d'ensemble affiche le stockage utilisé, en rouge à partir de 80 % ;
- une alerte Cloudflare écrit dès 1 $ de dépense sur le compte (en plus de l'alerte par défaut à 10 $).

## Développer

Sans Node sur la machine, `./run.sh` lance chaque commande dans Docker :

```sh
./run.sh npm install
./run.sh npm test          # tests dans le runtime Workers, sur une D1 locale
./run.sh npm run typecheck
./run.sh npm run dev       # API locale sur http://localhost:8787
```

Changer le schéma : modifier `src/schema.ts`, puis écrire la migration `migrations/000N_….sql` qui va avec.
`test/schema.test.ts` vérifie que les deux concordent.

## En ligne

- API : https://alidhan-db.heritier-de-lombre.workers.dev (par exemple `/v1/schema`)
- Base D1 `alidhan-db`, en Europe de l'Ouest

Mettre en ligne une nouvelle version, avec un jeton d'API Cloudflare (`wrangler login` ne marche pas dans Docker). `run.sh` le prend dans `CLOUDFLARE_API_TOKEN`, sinon dans le trousseau macOS (service `alidhan-cloudflare-token`) :

```sh
./run.sh npm run deploy        # migrations en attente, puis Worker
```

Ranger le jeton dans le trousseau, une fois : `security add-generic-password -U -a alidhan -s alidhan-cloudflare-token -w`

Créer un admin directement dans la base (seulement pour le premier ; les autres passent par l'API) :

```sh
./run.sh npm run create-admin -- <nom>     # affiche le jeton, puis la commande à lancer
```
