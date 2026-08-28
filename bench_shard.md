# bench_shard.md — Partie A, Jour 4 (`census.zips` shardé)

Cluster : `cfg1` (config server, `cfgRS`), `shardA`, `shardB`, `mongos` — voir `docker-compose.shard.yml` / `setup-shard.sh`. Chunk size réduit à **1 Mo** pour ce TP (`db.settings.updateOne({_id:"chunksize"},{$set:{value:1}})`).

## Q1 — Rôle des 4 conteneurs

- **`cfg1`** (config server, replica set `cfgRS`) : stocke la **carte des chunks** — quel intervalle de clé de shard vit sur quel shard (`config.chunks`, `config.collections`). C'est le seul composant qui "sait" où est chaque donnée.
- **`shardA` / `shardB`** : hébergent les données elles-mêmes (chacun un replica set à 1 membre ici, en production ce serait 3 membres par shard).
- **`mongos`** : routeur — n'héberge **aucune donnée**, interroge `cfg1` pour savoir où envoyer chaque requête, puis fusionne les résultats si plusieurs shards sont concernés.
- **Chunk size à 1 Mo** : indispensable dans ce TP pour observer plusieurs chunks et des migrations avec un jeu de données de seulement ~2 Mo (`census.zips`) — avec la valeur par défaut (128 Mo), tout aurait tenu dans un seul chunk, sans jamais rien à équilibrer. En production, ce serait une **très mauvaise idée** : un chunk size trop petit multiplie le nombre de chunks (donc la charge sur `cfg1` et le trafic de migration), déclenchant des ré-équilibrages incessants pour un gain nul.

## Q2 — `getShardDistribution()` après `shardCollection("census.zips", {state:1})`

```
Shard shardB : docs: 9242,  chunks: 1
Shard shardA : docs: 29470, chunks: 1   <- inclut des orphelins (cf. Q5)
Totals        : docs: 38712, chunks: 2
Shard shardB : 31.31 % data / 23.87 % docs
Shard shardA : 68.68 % data / 76.12 % docs
```

Répartition **déséquilibrée** juste après le premier split automatique (76 % / 24 %) — voir Q5 pour l'explication du total > 29470.

## Q3 — Frontières de chunks

```
shardA [KY -> MaxKey]
shardB [MinKey -> KY]
```

La coupure a été faite sur **`KY`** (Kentucky). `K` est la 11ᵉ lettre des 26 : ce n'est **pas** le milieu de l'alphabet (qui serait plutôt `M`/`N`), et ce n'est pas non plus le milieu en nombre de documents (76/24, très inégal). Le split initial automatique se base sur l'**ordre d'arrivée des données pendant l'import** (accumulation de volume de données observée en flux), pas sur un équilibrage a posteriori du nombre final de documents — c'est le balancer qui, ensuite, est censé corriger ce déséquilibre par des migrations de chunks.

## Q4 — Forcer 4 coupures supplémentaires

```
["FL","MI","NY","TX"].forEach(s => sh.splitAt("census.zips", { state: s }))
```

**(a)** 6 chunks au total (4 sur shardA, 2 sur shardB). **(b)** Répartition **inchangée** après les splits (`sh.status()` : *Migration Results for the last 24 hours: { '1': 'Success' }* — une seule migration a eu lieu, celle du split initial ; les 4 nouveaux splits n'ont, dans notre fenêtre d'observation, déclenché aucune migration supplémentaire). **Découper plus n'est donc pas rééquilibrer automatiquement** : un split ne fait que créer une frontière, c'est un cycle de balancer distinct qui doit ensuite déplacer les chunks. **(c)** Comptage par État (`aggregate $group/$sort/$limit:5`) : le plus gros État est **TX avec 1676 codes postaux**. Avec une taille moyenne d'objet de 111 octets, un État entier pèse au plus `1676 × 111 ≈ 186 Ko` — largement sous notre limite de 1 Mo par chunk. Le balancer n'est donc **pas bloqué structurellement** ici (aucun "jumbo chunk" indivisible) ; il n'a simplement pas encore eu l'occasion de migrer les nouveaux chunks au moment de notre relevé.

## Q5 — Le piège du comptage (orphelins)

```
db.zips.countDocuments({})        → 29470   (correct, filtré via la carte des chunks)
db.zips.estimatedDocumentCount()  → 38712   (somme brute des comptes locaux de chaque shard)
```

**(a)** Écart de **9242** documents — qui correspond exactement au nombre de documents que `shardB` a reçus lors de la migration initiale (Q2 : `docs: 9242` sur shardB). **(b)** Comparé à la Q2 : le total `estimatedDocumentCount` (38712) est identique au total déjà affiché par `getShardDistribution()` — les deux commandes lisent la même métadonnée locale par shard, brute, sans filtrage. **(c)** Le phénomène s'appelle des **documents orphelins** (*orphaned documents*) : lorsqu'un chunk migre de `shardA` vers `shardB`, les documents sont d'abord **copiés** sur le shard de destination, puis seulement **supprimés** du shard source après confirmation — entre les deux, le shard source garde une copie qui n'est plus "à lui" selon la carte de `cfg1`, mais reste physiquement présente. `countDocuments()` (agrégation qui respecte la carte de routage) doit être banni pour un comptage exact sur cluster shardé — non, en réalité **c'est l'inverse** qui est vrai ici : `countDocuments()` a donné le compte correct, `estimatedDocumentCount()` (qui ne fait que sommer les statistiques de collection locales de chaque shard, sans consulter la carte de chunks) est celle à proscrire pour un comptage exact — plus rapide, mais fausse tant que le nettoyage des orphelins n'est pas passé. **(d)** `orphanCleanupDelaySecs` par défaut = **900 s (15 min)**. Prédiction : `estimatedDocumentCount()` devrait redescendre à 29470 une fois ce délai écoulé depuis la migration. Vérifié en fin de Partie B (cluster resté allumé) : voir plus bas.

## A3 — Q6-Q7 : *targeted* vs *broadcast*

| | filtre = shard key (`state:"NY"`) | filtre = champ non-clé (`city:"NEW YORK"`) |
|---|---|---|
| `stage` | **`SINGLE_SHARD`** | **`SHARD_MERGE`** |
| shards interrogés | `shardA` uniquement | `shardA` **et** `shardB` |
| `nReturned` | 1596 | 40 |
| `totalDocsExamined` | 1596 | 38712 |

**(a)** La requête sur `city` est un **broadcast** (scatter-gather) : signe précis, `stage: SHARD_MERGE` et `winningPlan.shards` liste les **deux** shards, alors que la requête sur `state` (la shard key) donne `SINGLE_SHARD` avec un seul shard listé. **(b)** Ratio `totalDocsExamined / nReturned` pour le broadcast : `38712 / 40 ≈ 968`. **(c)** Extrapolé à un cluster de **20 shards / 500 millions de documents** : une requête non ciblée mobiliserait les **20 machines** (broadcast systématique) et lirait potentiellement jusqu'à l'intégralité des **500 millions de documents** pour n'en retourner qu'une poignée — le coût d'une requête mal shardée croît avec la **taille totale du cluster**, pas avec la taille du résultat. C'est l'antithèse de ce que le sharding est censé apporter.

## A4 — Q8-Q9 : clé hachée

`census.zips_hashed`, shardée à **vide** sur `{_id:"hashed"}` avant import (pré-répartition) :

```
Shard shardA : 49.26 % data / 49.26 % docs   (14517 docs, 2 chunks)
Shard shardB : 50.73 % data / 50.73 % docs   (14953 docs, 2 chunks)
countDocuments = estimatedDocumentCount = 29470   (aucun écart : aucun orphelin, car
   sharding effectué AVANT import, donc écriture directe au bon endroit — aucune migration a posteriori)
```

**Q8** : équilibre **quasi parfait dès le départ** (49,26 % / 50,73 %), 4 chunks créés automatiquement (*pre-splitting*) sans le moindre `splitAt` manuel — c'est la propriété clé d'une clé hachée : elle disperse uniformément les valeurs sur tout l'espace des shards, indépendamment de tout motif dans les données réelles. Contraste avec Q5 : ici, **aucun écart** `countDocuments` / `estimatedDocumentCount` — logique, il n'y a jamais eu de migration post-import, donc jamais d'orphelins.

**Q9** — même requête métier (`state:"NY"`) sur la collection hachée :

```
stage: SHARD_MERGE, shards: [shardA, shardB], nReturned: 1596, totalDocsExamined: 29470
```

**(a)** Le `stage` racine n'est **pas** le même que pour `census.zips` : `SHARD_MERGE` au lieu de `SINGLE_SHARD` — le hachage a **cassé le ciblage** de la requête métier réelle du cluster. **Compromis fondamental du sharding en une phrase :** une clé qui garantit une répartition d'écriture parfaite (hachée) est, par construction, une clé sur laquelle aucun filtre d'égalité "métier" ne peut jamais être ciblé, puisque des valeurs voisines de la vraie clé finissent dispersées sur des hashs sans aucun rapport.

**(b) Tableau de décision :**

| Clé candidate | Cardinalité | Distribution mesurée | Requêtes métier ciblées ? | Verdict |
|---|---|---|---|---|
| `{state:1}` | 51 valeurs (Jour 3, Q3) | 76 % / 24 % au départ (avant équilibrage complet) | **Oui** — `state:"NY"` → `SINGLE_SHARD` | Bon choix si les requêtes filtrent surtout sur `state` ; déséquilibre transitoire tant que le balancer n'a pas terminé |
| `{_id:"hashed"}` | très élevée (≈unique) | quasi parfaite (49/51 %) | **Non** — `state:"NY"` → `SHARD_MERGE` | Idéal pour l'écriture, inutilisable pour nos requêtes métier réelles |
| `{zip:1}` | 29467 valeurs distinctes, **non unique** (3 doublons, Jour 3 Q4) | probablement bonne (quasi unique) mais non mesurée ici | **Non** pour nos requêtes (elles filtrent sur `state`, pas `zip`) | Bonne cardinalité technique, mauvais axe métier — même défaut que la clé hachée |
| `{state:1, zip:1}` | très élevée (composée) | bonne, tout en subdivisant chaque État par `zip` (évite un "jumbo chunk" par État) | **Oui** — `state` est le préfixe de la clé composée, donc une requête filtrant seulement sur `state` reste ciblable | **Meilleur compromis** : cible les requêtes sur `state` comme `{state:1}` seul, tout en offrant une bien meilleure granularité de split (chaque État peut être subdivisé en plusieurs chunks via `zip`) |

## Vérification finale de la Q5(d) (fin de Partie B, cluster resté allumé)

*(voir `reponses_jour4.md`, section Q5 vérification, pour le relevé après le délai de 900 s)*
