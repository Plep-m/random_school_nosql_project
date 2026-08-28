# diagnostic.md — Partie B5 (Jour 4)

## Q31 — `explain()` sur `db.trips.find({"start station id": 476})`

| | avant index | après index |
|---|---|---|
| `stage` | `COLLSCAN` | `FETCH` ← `IXSCAN` (`start station id_1`) |
| `totalKeysExamined` | 0 | 36 |
| `totalDocsExamined` | **10000** | **36** |
| `nReturned` | 36 | 36 |

**(c)** Ratio `totalDocsExamined / nReturned` : avant = `10000/36 ≈ 277,8` ; après = `36/36 = 1`. La valeur idéale visée est **1** (chaque document examiné est un document retourné, aucun gaspillage). Contrairement à l'intuition du sujet, on **l'atteint bien ici, sans projection** : notre requête est une simple égalité sur un champ indexé, exactement couverte par les bornes de l'index (`indexBounds`), donc `FETCH` ne va chercher que les 36 documents strictement nécessaires. Le cas où l'on ne l'atteint *presque jamais* est différent : dès qu'une requête combine un filtre indexé **et** un filtre supplémentaire non couvert par l'index (ou un tri sur un champ hors index), `FETCH` doit relire des documents qui seront ensuite rejetés par le filtre résiduel, faisant remonter `totalDocsExamined` au-dessus de `nReturned`.

## Q32 — Profiler

```
db.setProfilingLevel(1, { slowms: 0 })
db.trips.find({"end station name": "W 52 St & 9 Ave"}).toArray()
db.trips.aggregate([{$group:{_id:"$usertype", n:{$sum:1}}}])
db.setProfilingLevel(0)
```

Entrées dans `db.system.profile` (base `citibike`) :

| op | ns | millis | planSummary |
|---|---|---|---|
| query | citibike.trips | 2 | COLLSCAN |
| command | citibike.trips | 4 | COLLSCAN |

Les deux passent par un `COLLSCAN` : `end station name` n'est pas indexé, et l'agrégation `$group` sur `usertype` (non indexé non plus) doit lire toute la collection. `planSummary` donne en un coup d'œil, sans avoir à relancer un `explain()`, le plan réellement exécuté — c'est l'intérêt du profiler : il capture ce qui **s'est passé**, pas ce qui *pourrait* se passer.

## Q33 — Niveaux de profiling

- **0** : désactivé (défaut).
- **1** : journalise uniquement les opérations plus lentes que `slowms` (défaut 100 ms).
- **2** : journalise **toutes** les opérations, sans exception.

En production, on utiliserait le **niveau 1** avec un `slowms` ajusté au-dessus de la latence normale de la charge (jamais 0, utilisé ici uniquement pour forcer la capture de nos requêtes très rapides en laboratoire). Deux risques du niveau 2 sur une base chargée :

1. **Surcoût direct** : chaque opération, même triviale, déclenche une écriture supplémentaire dans `system.profile` — sur un serveur à fort débit, cela peut mesurablement dégrader la latence de toutes les requêtes.
2. **Perte silencieuse d'historique** : `db.system.profile.stats()` confirme que cette collection est **`capped: true`**, plafonnée par défaut à **1 Mio** (`maxSize: 1048576`). Au niveau 2 sur une base chargée, ce plafond est atteint en quelques secondes/minutes : les entrées les plus anciennes sont alors **écrasées automatiquement**, sans avertissement. On peut croire disposer d'un historique complet alors que les requêtes lentes qui ont causé l'incident ont déjà été évincées.

## Q34 — Requête tableau de bord : COLLSCAN de plus de N ms

```js
db.system.profile.find(
  { planSummary: "COLLSCAN", millis: { $gt: N } },
  { op: 1, ns: 1, millis: 1, planSummary: 1, _id: 0 }
).sort({ millis: -1 })
```

Testée avec `N = 1` sur nos deux opérations de la Q32 :

```json
[
  { "op": "command", "ns": "citibike.trips", "millis": 4, "planSummary": "COLLSCAN" },
  { "op": "query",   "ns": "citibike.trips", "millis": 2, "planSummary": "COLLSCAN" }
]
```

C'est exactement le filtre à mettre sur un tableau de bord de production : il isole les requêtes qui **auraient pu** être servies par un index (donc actionnables — créer l'index manquant) plutôt que de noyer l'équipe sous toutes les opérations lentes, y compris celles pour lesquelles un `COLLSCAN` est légitime (agrégation volontairement full-scan, petite collection, etc.).
