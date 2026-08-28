# Réponses Jour 4 — Sharding appliqué, Performances & Diagnostic

> Infra fournie par nous (le TP ne livrait que le PDF) : `docker-compose.shard.yml` + `setup-shard.sh` (Partie A, cluster shardé `cfg1`/`shardA`/`shardB`/`mongos`, ports 27119-27122) ; Partie B réalisée sur un conteneur `mongo:7.0` dédié (`mongo-j4`, port 27017) — l'image `mongodb/mongodb-community-server:latest` utilisée au Jour 1 refuse de démarrer sur le noyau de cette machine (`ERROR: ... tcmalloc allocator ... kernel v6.19+`), un problème d'environnement sans rapport avec ce TP ; `mongo:7.0` (déjà utilisé aux Jours 3-4 pour le replica set et le cluster shardé) fonctionne sans ce problème.

## PARTIE A — Sharding appliqué

*(détail complet, tableaux et `explain()` bruts dans `bench_shard.md`)*

| # | Résultat |
|---|---|
| **Q1** | `cfg1` = carte des chunks (métadonnées seules) ; `shardA`/`shardB` = données ; `mongos` = routeur sans données propres. Chunk size réduit à 1 Mo : indispensable en TP (jeu de données de ~2 Mo, sinon tout tiendrait dans un seul chunk) — désastreux en production (ré-équilibrages incessants). |
| **Q2** | `getShardDistribution()` juste après `shardCollection` : shardA 76,12 % des docs, shardB 23,87 % — déséquilibré, avec un total (38712) supérieur au vrai compte (29470) à cause d'orphelins (Q5). |
| **Q3** | Coupure initiale sur **`KY`** — ni le milieu alphabétique, ni un partage 50/50 des documents ; le split initial suit l'ordre d'arrivée des données pendant l'import, pas un équilibrage final. |
| **Q4** | 4 splits manuels (`FL`,`MI`,`NY`,`TX`) → 6 chunks, mais **répartition inchangée** dans notre fenêtre d'observation (une seule migration au total, celle du split initial). Aucun État ne dépasse 186 Ko (TX, le plus gros, 1676 zips × 111 o) — le balancer n'est pas bloqué structurellement, il n'a simplement pas encore migré. |
| **Q5** | `countDocuments()` = 29470 (correct) vs `estimatedDocumentCount()` = 38712 (compte brut par shard, orphelins inclus). Phénomène : **documents orphelins**, laissés sur le shard source par la copie-puis-suppression d'une migration de chunk. C'est `estimatedDocumentCount()` qu'il faut bannir pour un compte exact sur cluster shardé (plus rapide, mais faux tant que le nettoyage n'est pas passé), pas l'inverse. `orphanCleanupDelaySecs` par défaut = **900 s**. Vérification après le délai : voir en fin de document. |
| **Q6-Q7** | `state:"NY"` (= shard key) → `SINGLE_SHARD`, 1 shard interrogé, `totalDocsExamined = nReturned = 1596`. `city:"NEW YORK"` (hors shard key) → `SHARD_MERGE`, **2** shards interrogés (broadcast), `totalDocsExamined = 38712` pour `nReturned = 40` (ratio ≈ 968). Extrapolé à 20 shards / 500 M docs : la requête non ciblée mobiliserait les 20 machines et pourrait lire jusqu'à l'intégralité des 500 M documents. |
| **Q8-Q9** | Collection shardée à vide sur `{_id:"hashed"}` puis importée : équilibre quasi parfait dès le départ (49,26 %/50,73 %), pré-splittée automatiquement (4 chunks, aucun `splitAt` manuel), **aucun** écart `countDocuments`/`estimatedDocumentCount` (pas de migration post-import = pas d'orphelins). Mais la même requête métier (`state:"NY"`) y devient un **`SHARD_MERGE`** (broadcast) — le hachage a cassé le ciblage. **Compromis fondamental :** une clé qui garantit une répartition d'écriture parfaite est, par construction, une clé sur laquelle aucun filtre métier réel ne peut être ciblé. Tableau de décision complet (`{state:1}` / `{_id:"hashed"}` / `{zip:1}` / `{state:1,zip:1}`) dans `bench_shard.md` — la clé composée `{state:1, zip:1}` est le meilleur compromis (préfixe `state` ciblable + bien meilleure granularité de split). |

## PARTIE B — Performances & Diagnostic (`citibike.trips`, exécutable via `pipelines.js` et `geo.js`)

| # | Résultat |
|---|---|
| **B0 (checkpoint)** | `db.trips.countDocuments({})` = **10000**. Champs à espaces confirmés (`start station id`, `birth year`, etc.). |
| **Q10** | **(a)** Filtre : `db.trips.find({"start station id": 3104})` — guillemets obligatoires. **(b)** Group : `{$group:{_id:"$start station id", ...}}` — toujours entre guillemets après le `$`. Sans les guillemets, c'est une **`SyntaxError` JavaScript pure** (`Unexpected identifier 'station'`) : le shell interprète `station` comme un second identifiant après `start`, avant même d'atteindre MongoDB. |
| **Q11** | Plage réelle : `$min("start time")` → **2016-01-01T00:00:41Z**, `$max("stop time")` → **2016-01-05T21:47:46Z**. Le jeu s'annonce comme « 1ᵉʳ et 2 janvier 2016 » — c'est vrai pour les **départs** (voir Q14 : exactement 2 jours de `start time`), mais la borne haute observée ici porte sur `stop time`, tirée vers le 5 janvier par quelques trajets à durée aberrante (Q20) qui démarrent le 1ᵉʳ/2 janvier mais se terminent des jours plus tard. |
| **Q12** | Top 5 stations de départ : **Central Park S & 6 Ave** (114), Lafayette St & E 8 St (99), Carmine St & 6 Ave (95), Broadway & E 14 St (93), E 17 St & Broadway (86). |
| **Q13** | `Subscriber` : 8011 trajets, durée moyenne **762,4 s** (~12,7 min). `Customer` : 1989 trajets, durée moyenne **2610,7 s** (~43,5 min). Rapport ≈ **3,4×** : les *Customers* (touristes, pass journée/24h) gardent le vélo bien plus longtemps que les *Subscribers* (abonnés, trajets domicile-travail courts et répétés). |
| **Q14** | 2 jours : **2016-01-01 → 6348 trajets**, **2016-01-02 → 3652 trajets**. Cohérent avec Q11 : tous les `start time` tombent bien sur ces 2 jours (6348+3652 = 10000 = le total). |
| **Q15** | Top 5 heures de départ : **13 h (1061)**, 12 h (827), 11 h (778), 15 h (709), 14 h (685) — profil clairement centré sur l'après-midi/heure du déjeuner, **pas** un double pic domicile-travail classique (8h/18h). Le 1ᵉʳ janvier 2016 est un **vendredi (jour férié, Nouvel An)** et le 2 janvier un **samedi** : aucun des deux n'est un jour ouvré normal, ce qui explique l'absence du profil « pointe matin/soir » typique d'un usage domicile-travail. |
| **Q16** | Distribution des durées (`$bucket`, bornes `[0,300,600,1800,3600,1000000]`) : `[0-300s[` → 2009, `[300-600s[` → 3136, `[600-1800s[` → **3953** (la plus peuplée), `[1800-3600s[` → 652, `[3600s+[` → 250. |
| **Q17** | **316** trajets repartent de la station où ils sont arrivés (boucles). |
| **Q18** | `birth year` en chaîne : **1989** documents ; en entier : **8011**. Croisé avec Q13 : 1989 = exactement le nombre de `Customer` (8011 = exactement le nombre de `Subscriber`). Le type dépend donc entièrement du champ `usertype` : les usagers occasionnels (*Customer*, pas de compte, pas de date de naissance réelle collectée) reçoivent une valeur `birth year` par défaut stockée en **chaîne** (probablement un placeholder), tandis que les abonnés ont un entier réel. Une requête `{"birth year": {$lt: 1950}}` est donc **silencieusement fausse** : elle ignore tous les `Customer` (comparaison `$lt` inter-types toujours fausse, cf. Jour 2 Q5) sans erreur ni avertissement. |
| **Q19** | Âge moyen 2016 (uniquement `birth year` numérique, 8011 docs) : **39,86 ans**. Usager le plus âgé : né en **1885** → 131 ans. **Non crédible** — en production, on filtrerait sur une borne réaliste (ex. `birth year >= 1930`) et on documenterait/rejetterait cette valeur en amont plutôt que de la laisser polluer silencieusement les statistiques. |
| **Q20** | Trajets de plus de 3 h : **54**. Plus de 24 h : **9**. Les 3 plus longs : 326222 s (~90,6 h), 279620 s (~77,7 h), 173357 s (~48,2 h) — tous **`Customer`**. Explication métier plausible : un vélo non redocké correctement (oubli, vol, panne de station) fait courir le chronomètre jusqu'au prochain scan, sans rapport avec un usage réel. |
| **Q21** | Durée moyenne hors trajets > 3 h : `Subscriber` **648,6 s** (n=7998, contre 762,4 s en Q13, **-14,9 %**), `Customer` **1717,9 s** (n=1948, contre 2610,7 s, **-34,2 %**). **(b)** Les `Customer` sont **bien plus affectés** — logique, ce sont surtout leurs trajets qui contiennent les valeurs aberrantes (Q20 : les 3 plus longs sont tous `Customer`). **(c)** 10000-7998-1948 = **54 trajets exclus, 0,54 %** du jeu. **(d)** La moyenne "propre" (Q21) est la seule communicable à la direction — la moyenne brute (Q13) est mécaniquement gonflée par une poignée d'anomalies non représentatives de l'usage réel. |
| **Q22** | Plan A (`$match` puis `$group`) et plan B (`$group` sur `{s,u}` puis `$match` sur `{_id.u}`) : les deux ont, dans le plan réellement exécuté, **le même `totalDocsExamined` = 10000**, avec le filtre `usertype` poussé dans le `$cursor`/`COLLSCAN` **dans les deux cas**. L'optimiseur a donc **réécrit le plan B pour le rendre identique au plan A** : il a reconnu que filtrer sur `_id.u` (une copie directe et non transformée de `$usertype` dans la clé de `$group`) après le groupement équivaut à filtrer sur `$usertype` avant — et l'a fait remonter jusque dans le scan de collection. **Les deux plans ne sont donc pas différents à l'exécution**, contrairement à ce qu'on pourrait naïvement redouter en écrivant le pipeline "dans le mauvais ordre". |
| **Q23** | `$group` puis `$match{n:{$gt:50}}` : `totalDocsExamined = 10000` (`parsedQuery: {}`, aucun filtre poussé), **462** groupes produits par `$group`, puis **34** stations retenues après le `$match`. L'optimiseur **ne peut rien faire** ici : `n` est une valeur calculée par l'accumulateur `$sum`, elle n'existe qu'**après** que `$group` ait lu tout le flux — impossible de la connaître avant d'avoir tout compté. **Règle générale :** un `$match` ne peut être remonté avant un `$group` que s'il porte sur un champ déjà présent (éventuellement copié tel quel dans `_id`) **avant** le groupement ; il reste bloqué après dès qu'il porte sur le résultat d'un accumulateur. |
| **Q24** | `$merge` → collection `stations` : **462** stations (= le nombre de groupes de la Q23). Top 3 par `departs` : Central Park S & 6 Ave (114), Lafayette St & E 8 St (99), Carmine St & 6 Ave (95) — identique au classement de départs de la Q12, cohérent. |
| **Q25** | `$out` **remplace** la collection cible en entier à chaque exécution (tout est reconstruit, y compris ce qui n'a pas changé) ; `$merge` peut **fusionner document par document** (`whenMatched`) — seul `$merge` permet un rafraîchissement quotidien **incrémental** (ex. ne recalculer que les stations ayant eu de nouveaux trajets), sans reconstruire tout le tableau de bord depuis zéro à chaque fois. |
| **Q26** | Top 5 stations d'arrivée (`$lookup` sur `stations`) : **E 17 St & Broadway** (96), Central Park S & 6 Ave (95), Broadway & E 14 St (91), West St & Chambers St (85), W 21 St & 6 Ave (85). Comparé aux départs (Q12) : Central Park S & 6 Ave et Broadway & E 14 St apparaissent dans les deux tops, mais **E 17 St & Broadway** est 1ʳᵉ en arrivées alors qu'elle n'était que 5ᵉ en départs — un signal qu'elle reçoit nettement plus de vélos qu'elle n'en émet (rééquilibrage nécessaire côté opérateur, sans quoi elle finira saturée). |
| **Q27-Q30 (géospatial)** | **Q27** : `$near` sans index → `codeName: NoQueryExecutionPlans`, "unable to find index for $geoNear query" — un index est **obligatoire** (pas juste conseillé) car `$near` implique un **tri par distance**, une opération qu'aucun plan sans structure d'index adaptée ne sait exécuter. **Q28** : index `2dsphere` créé, **148** trajets partent à moins de 500 m de Times Square ; la plus proche est **W 45 St & 6 Ave**. **Q29** : `countDocuments` avec `$near` → `codeName: Location5626500`, "$geoNear, $near, and $nearSphere ... require sorting ... consider $geoWithin instead" — `countDocuments` est une agrégation qui ne garantit aucun ordre, incompatible avec un opérateur qui *doit* trier. Remplacé par `$geoWithin`+`$centerSphere` (rayon en radians = mètres / 6378100) : **148** trajets à moins de 500 m (identique à Q28, cohérent), **774** à moins de 1000 m. **Q30** : `$geoNear` sur `stations` (index `2dsphere` sur `position`), premier stage du pipeline (obligatoire) : **33 stations** à moins d'1 km de Times Square, la plus proche **W 45 St & 6 Ave à 256 m** (33 départs). |
| **Q31-Q34 (diagnostic)** | Détail complet dans `diagnostic.md`. Résumé : `explain()` avant/après index sur `start station id` → `totalDocsExamined` passe de **10000** à **36** (= `nReturned`, ratio idéal 1, atteint ici même sans projection car c'est une simple égalité indexée). Profiler (niveau 1, `slowms:0`) : 2 opérations capturées, toutes deux en `COLLSCAN`. Niveaux 0/1/2 : recommandation production = niveau 1 avec `slowms` réaliste ; niveau 2 sur base chargée = surcoût + `system.profile` (**capped, 1 Mio par défaut**) saturée et purgée en quelques instants, perte silencieuse d'historique. Requête tableau de bord isolant les COLLSCAN lents : `db.system.profile.find({planSummary:"COLLSCAN", millis:{$gt:N}})`. |

### Q5 — vérification finale des orphelins (après le délai de 900 s)

*(voir dernière section de ce document — le cluster shardé est resté allumé pendant toute la Partie B, comme demandé)*

## PARTIE C — Réflexion

### R1. Le tableau de bord quotidien

Architecture retenue : un job planifié (cron, 6 h du matin) exécute le pipeline `$group` + `$merge` de la Q24 vers la collection `stations`, elle-même indexée (`2dsphere` sur `position`, éventuellement un index simple sur `departs` pour les tris de tableau de bord). Le dashboard lit **exclusivement** `stations`, jamais `trips` directement.

**Gain chiffré :** l'agrégation complète sur `trips` (Q23) examine **10000** documents à chaque exécution ; lire `stations` directement n'en coûte que **462** (le nombre de documents de la collection dérivée) — un facteur **≈ 21,6×** de moins à chaque affichage du tableau de bord. **Compromis accepté :** la fraîcheur de `stations` est plafonnée à la dernière exécution du job (6 h) — un utilisateur consultant le dashboard à 17 h voit encore la photo de 6 h du matin, pas les trajets de la journée en cours. C'est acceptable pour un tableau de bord de pilotage (tendances, pas temps réel), pas pour une app de disponibilité de vélos en direct.

### R2. La règle d'écriture des pipelines — vérifiée

**Règle en trois phrases**, déduite des Q22/Q23 : *(1)* L'optimiseur peut remonter un `$match` avant un `$group` uniquement quand le champ filtré est une **copie directe, non transformée**, d'un champ déjà disponible avant le groupement (vérifié en Q22 : filtrer sur `_id.u`, copie de `$usertype`, est réécrit en un filtre `usertype` poussé jusque dans le `COLLSCAN`). *(2)* Il ne peut **jamais** le faire quand le filtre porte sur le résultat d'un accumulateur (`$sum`, `$avg`, …), puisque cette valeur n'existe qu'après avoir tout agrégé (Q23 : `totalDocsExamined` reste à 10000, aucun filtre poussé). *(3)* Plus généralement, l'optimiseur ne réordonne un `$match` que lorsqu'il peut **prouver**, par analyse des champs dont chaque stage dépend, que le résultat final reste identique.

**Test réalisé :** pipeline `[{$project:{"start station id":1, _id:0}}, {$match:{usertype:"Subscriber"}}]` — le `$project` supprime le champ `usertype` avant le `$match`. `explain()` confirme : `$cursor -> $match` (le `$match` reste **après** le `$project`, `parsedQuery: {}`, `totalDocsExamined: 10000`), et le résultat final est **`nReturned: 0`** (plus aucun document ne porte `usertype` à ce stade). L'optimiseur **remonte-t-il le `$match` cette fois ? Non** — et c'est heureux : le faire aurait changé le résultat (8011 documents au lieu de 0). Ce troisième cas confirme précisément la frontière : l'optimiseur ne réordonne jamais un stage au prix de casser la sémantique du pipeline, même quand cela coûte cher en performance (ici, un `COLLSCAN` complet pour ne renvoyer... zéro document).

### R3. Le chiffre unique, et son coût

**(a)** *« La durée moyenne d'un trajet Citibike observé sur ce jeu (1ᵉʳ-2 janvier 2016, New York) est de 648,6 secondes pour les abonnés (Subscriber, n=7998) et 1717,9 secondes pour les usagers occasionnels (Customer, n=1948), après exclusion des 54 trajets de plus de 3 heures (0,54 % du jeu, très probablement des vélos non redockés plutôt que des trajets réels). »*

**(b)** Médiane (`$median`, MongoDB 7.0+) sur le jeu non filtré :

```js
db.trips.aggregate([{ $group: { _id: null, med: { $median: { input: "$tripduration", method: "approximate" } } } }])
```
→ résultat mesuré : **médiane ≈ 578,9 s** (~9,6 min), nettement inférieure à la moyenne brute (762 s en Q13 sur le jeu non filtré) mais du même ordre que les moyennes après exclusion (648-1718 s selon le type en Q21). C'est la valeur **la plus robuste des trois** : contrairement à une moyenne, une médiane n'est quasiment pas déplacée par les 54 valeurs extrêmes de la Q20 — elle décrirait le trajet "typique" même si on avait oublié de les filtrer.

**(c)** Une réponse sans précaution serait malhonnête non pas parce qu'elle serait *imprécise*, mais parce qu'elle **cache un choix** : annoncer "762 secondes en moyenne" sans dire qu'on a inclus un trajet de 90 heures fait passer une anomalie de saisie/matériel pour une donnée d'usage — la direction prendrait des décisions (dimensionnement de flotte, tarification) sur un chiffre silencieusement faussé, sans même savoir qu'un choix (inclure ou exclure, moyenne ou médiane) a été fait en amont.

### R4. `explain()` ou profiler ?

- **`explain()`** donne le **plan prévu ou exécuté d'une requête qu'on choisit soi-même de rejouer** — utile quand on sait déjà quelle requête soupçonner.
- **Le profiler** capture **ce qui s'est réellement passé**, sans qu'on ait besoin de deviner la requête coupable à l'avance (Q32 : deux opérations journalisées automatiquement, avec leur `planSummary`, sans relancer `explain()` sur chacune).

**Incident « l'appli est lente depuis 14 h » — ordre de mobilisation :**
1. **`mongostat`** (coût quasi nul, vue immédiate) : un pic de charge (connexions, IOPS, `qr`/`qw` en file d'attente) confirme ou élimine en quelques secondes l'hypothèse d'une surcharge globale du serveur, avant de suspecter une requête précise.
2. **Le profiler** (déjà actif en niveau 1 en production, cf. Q33) : interroger `system.profile` filtré sur `ts >= 14h` isole directement les opérations lentes/`COLLSCAN` réellement exécutées depuis l'heure de l'incident (Q34) — sans avoir à deviner quelle requête blâmer.
3. **`explain()`** en dernier, une fois la requête coupable identifiée par le profiler : sert à comprendre **pourquoi** elle est lente (`COLLSCAN` ? mauvais index utilisé ? tri en mémoire ?) et à valider la correction (recréer l'index, réécrire le filtre) avant de la redéployer.

Cet ordre va du moins coûteux/plus général (`mongostat`) au plus coûteux/plus ciblé (`explain()`), en éliminant des hypothèses à chaque étape plutôt que de lancer des `explain()` au hasard sur des requêtes qui ne sont peut-être pas en cause.

---

## Vérification finale Q5(d) — orphelins après le délai `orphanCleanupDelaySecs`

*(cluster shardé laissé allumé pendant toute la Partie B, comme demandé par le sujet)*

Relevé initial (juste après la migration, Q2/Q5) : `countDocuments() = 29470`, `estimatedDocumentCount() = 38712`.

Relevé après **≥ 900 s** d'attente réelle (16 min écoulées entre l'import/migration à 09:21 et cette vérification à 09:37) :

```
countDocuments:            29470
estimatedDocumentCount:    29470
```

**Prédiction confirmée** : les deux comptes convergent exactement une fois `orphanCleanupDelaySecs` écoulé — les 9242 documents orphelins laissés sur `shardA` par la migration initiale ont bien été nettoyés automatiquement, sans aucune intervention manuelle. Une anomalie qui disparaît ainsi d'elle-même est **plus dangereuse en production** qu'une anomalie permanente : si on l'observe une fois (ex. lors d'un pic de charge suivi d'une migration), on peut la croire résolue ou négligeable alors qu'elle **s'est reproduite** à chaque migration depuis — un `estimatedDocumentCount()` utilisé dans un tableau de bord peut avoir affiché des chiffres faux pendant des fenêtres de 15 minutes, de façon récurrente et invisible, sans jamais laisser de trace une fois le délai passé.

---

*Section « Pour aller plus loin » (B1 à B5, facultative) non traitée — hors périmètre pour ce rendu.*
