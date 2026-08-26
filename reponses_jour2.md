# Réponses Jour 2 — base `sample_mflix` (`movies` / `comments`)

*Ici on raisonne le modèle, puis on prouve ses limites par la requête.*

## Partie 1 — Modélisation & intégrité référentielle

| # | Commande | Résultat |
|---|----------|----------|
| **Q1 (films)** | `db.movies.countDocuments()` | **23539** |
| **Q1 (commentaires)** | `db.comments.countDocuments()` | **50304** |
| **Q1 (genres distincts)** | `db.movies.distinct("genres").length` | **25** |
| **Q2 (commentaires orphelins)** | `db.comments.aggregate([{$lookup:{from:"movies", localField:"movie_id", foreignField:"_id", as:"m"}}, {$match:{m:{$size:0}}}, {$count:"orphelins"}])` | **9224** commentaires orphelins (soit ~18,3 % des 50 304 commentaires) — `movie_id` sans contrepartie dans `movies`, preuve concrète que MongoDB n'impose **aucune contrainte de clé étrangère** sur une relation en référence : rien n'empêche `comments` de pointer vers un `_id` qui n'existe pas (ou plus) dans `movies` |
| **Q3 (films référencés)** | `db.comments.aggregate([{$group:{_id:"$movie_id"}}, {$count:"nbFilmsReferences"}])` | **14245** films distincts référencés par au moins un commentaire (sur 23 539 films au total, donc 9 294 films n'ont jamais reçu de commentaire) |
| **Q4a (films avec le compteur)** | `db.movies.countDocuments({num_mflix_comments:{$exists:true}})` / `db.movies.countDocuments()` | **15740 / 23539 ≈ 66,87 %** des films portent le champ pré-calculé `num_mflix_comments` |
| **Q4b (compteur du film)** | `db.movies.findOne({title:"The Taking of Pelham 1 2 3"}, {_id:1, num_mflix_comments:1})` | `_id: ObjectId('573a13bff29313caabd5e91e')`, **`num_mflix_comments: 437`** |
| **Q4b (compte réel)** | `db.comments.countDocuments({movie_id: ObjectId('573a13bff29313caabd5e91e')})` | **161** commentaires réellement liés à ce film |
| **Q4c (écart)** | `437 - 161` | Écart absolu de **276** — **le compteur sur-estime** très largement le nombre réel de commentaires : `437` annoncés pour `161` réels, soit +171 % par rapport au réel (ou, vu autrement, 276 des 437 commentaires annoncés — **63 %** — n'existent pas dans `comments`) |
| **Q4d (analyse)** | — | Un utilisateur qui clique sur « 437 commentaires » sous ce film n'en trouvera que **161** en scrollant la page — près des deux tiers du chiffre affiché sont introuvables, ce qui ressemble à un bug ou à une page cassée de son point de vue. Cela révèle le risque structurel du **pattern Computed / dénormalisé** : le compteur est une copie figée, calculée à un instant T (probablement lors de la construction du jeu de données), qui **diverge silencieusement** de la source de vérité (`comments`) dès qu'il n'est plus recalculé à chaque insertion/suppression — sans mécanisme de synchronisation (trigger, job de recalcul, `$inc` transactionnel à chaque écriture), l'écart ne peut que croître avec le temps. L'ampleur du problème sur tout le catalogue est mesurée en **Q16** |
| **Q5 (year en chaîne)** | `db.movies.countDocuments({year:{$type:"string"}})` | **37** films ont `year` stocké comme **chaîne de caractères** plutôt que comme entier |
| **Q5 (pourquoi `$gte:2000` les ignore)** | — | MongoDB compare les opérateurs de plage (`$gte`, `$lt`, …) **par type BSON** (« type bracketing ») : une valeur `"2005"` (string) n'est jamais considérée `$gte` à l'entier `2000`, car la comparaison ne s'opère qu'entre valeurs de même type — il n'y a **aucune coercition implicite** string → number. La requête ne renvoie donc **ni erreur ni avertissement** : les 37 documents sont juste silencieusement absents du résultat, comme s'ils n'existaient pas |
| **Q6 (`imdb.rating` vide)** | `db.movies.countDocuments({"imdb.rating":""})` | **61** films ont `imdb.rating` stocké comme **chaîne vide `""`** au lieu d'un nombre (ou de l'absence du champ) |
| **Q6 (piège pour la moyenne)** | — | `$avg` sur `imdb.rating` **ignore silencieusement** les valeurs non numériques (dont `""`) sans erreur ni avertissement — la moyenne calculée porte donc implicitement sur un sous-ensemble plus restreint que « tous les films », sans que rien ne le signale. Le piège n'est pas que le calcul plante : c'est qu'il **réussit** tout en excluant 61 films en silence, donnant une fausse impression d'exhaustivité — le même symptôme que Q18a/Q18b du Jour 1 (scores négatifs ignorés sans le dire), mais ici via un type incohérent plutôt qu'une valeur hors domaine |

## Partie 2 — Indexation & `explain()`

> Tableaux `stage` / `totalDocsExamined` / `nReturned` avant-après détaillés dans **`index_bench.md`** ;
> synthèse commande + résultat ci-dessous.

| # | Commande | Résultat |
|---|----------|----------|
| **Q7a (avant index)** | `db.movies.find({genres:"Film-Noir"}).explain("executionStats")` | stage **`COLLSCAN`**, `totalDocsExamined: 23539`, `nReturned: 105` |
| **Q7b (après index)** | `db.movies.createIndex({genres:1})` puis re-`explain` | stage **`FETCH ← IXSCAN`** (index **multi-clés**, `genres` étant un tableau), `totalDocsExamined: 105` (= `nReturned`) |
| **Q8a (count du filtre)** | `db.movies.countDocuments({genres:"Drama", year:{$gte:2000}})` | **7761** films |
| **Q8b (ordre ESR + index)** | `db.movies.createIndex({genres:1, "imdb.rating":1, year:1})` — ordre **Equality (`genres`) → Sort (`imdb.rating`) → Range (`year`)** | Égalité en tête pour cibler un sous-arbre unique du B-tree ; tri en second pour restituer les résultats déjà ordonnés ; range en dernier car une comparaison d'intervalle ne peut de toute façon parcourir qu'une plage continue |
| **Q8c (tri couvert)** | `db.movies.find({genres:"Drama", year:{$gte:2000}}).sort({"imdb.rating":-1}).explain("executionStats")` | stage **`FETCH ← IXSCAN`**, **aucun stage `SORT`** — le tri est intégralement servi par l'index |
| **Q9a (regex)** | `db.movies.countDocuments({title:{$regex:/Godfather/}})` | **5** films (`The Godfather`, `The Godfather: Part II`, `The Godfather: Part III`, `Godfather`, `Tokyo Godfathers`) |
| **Q9b (index text + `$text`)** | `db.movies.createIndex({title:"text", plot:"text"})` puis `db.movies.countDocuments({$text:{$search:"godfather"}})` | **12** résultats |
| **Q9c (écart)** | `12 - 5` | **+7** films trouvés uniquement via `$text`, tous grâce à une occurrence de « godfather » dans leur **`plot`** (pas leur titre) — ex. *Jane Austen's Mafia!*, *The Nutcracker in 3D*, *C(r)ook* |
| **Q9d (pluriel)** | `db.movies.countDocuments({$text:{$search:"godfathers"}})` | **12** — identique à (b) : le **stemming** de `$text` réduit singulier/pluriel à la même racine. Un `$regex /godfathers/i` équivalent ne trouve, lui, que **1** film (*Tokyo Godfathers*) : aucun rapprochement morphologique |
| **Q9e (limite du `$text`)** | — | `$text` tokenise en **mots entiers** : il ne peut jamais retrouver une **sous-chaîne interne à un mot** (numéro de série, fragment de code, ex. `241` dans `REF-2415-XZ`). Seul un `$regex` (au prix d'un `COLLSCAN`) matche une sous-chaîne arbitraire |
| **Q10 (inventaire index)** | `db.movies.getIndexes()` | 4 index : `_id_`, `genres_1`, `genres_1_imdb.rating_1_year_1`, `title_text_plot_text`. **`_id_`** est le seul jamais créé explicitement (généré automatiquement par MongoDB) |
| **Q10 (suppression)** | `db.movies.dropIndex("title_text_plot_text")` | Un index inutilisé est un **coût pur** : chaque écriture (`insert`/`update`/`delete`) doit mettre à jour **toutes** les entrées d'index concernées, donc chaque index ralentit toutes les écritures qu'il ne sert jamais en lecture — en plus de consommer RAM et disque sans jamais être compensé par un gain de lecture |

## Partie 3 — Agrégation analytique (`scripts/analyses.js`)

> Exécution : `docker exec -i mongodb_dev mongosh -u admin -p admin --authenticationDatabase admin sample_mflix < scripts/analyses.js`

| # | Pipeline | Résultat |
|---|----------|----------|
| **Q11 (top 5 genres)** | `db.movies.aggregate([{$unwind:"$genres"}, {$group:{_id:"$genres", nbFilms:{$sum:1}}}, {$sort:{nbFilms:-1}}, {$limit:5}])` | 1. Drama (**13789**) 2. Comedy (**7024**) 3. Romance (**3665**) 4. Crime (**2678**) 5. Thriller (**2658**) |
| **Q12 (films par décennie, top 3)** | `db.movies.aggregate([{$match:{year:{$type:"int"}}}, {$project:{decade:{$subtract:["$year",{$mod:["$year",10]}]}}}, {$group:{_id:"$decade", nbFilms:{$sum:1}}}, {$sort:{nbFilms:-1}}, {$limit:3}])` | 1. **2000s : 7749** films 2. **2010s : 5972** films 3. **1990s : 3773** films — (`$match{year:{$type:"int"}}` élimine exactement les 37 films `year` en string de la Q5, confirmés être les 2 seuls types rencontrés : `int` (23502) / `string` (37)) |
| **Q13 (note IMDB moyenne des Drama)** | `db.movies.aggregate([{$match:{genres:"Drama", "imdb.rating":{$type:"number"}}}, {$group:{_id:null, moyenne:{$avg:"$imdb.rating"}, nbFilms:{$sum:1}}}])` | moyenne = **6.8305** sur **13751** films comptés (sur 13789 films `Drama` au total — 38 exclus car `imdb.rating` non numérique : champ absent ou `""`, cf. Q6) |
| **Q14 (top 3 réalisateurs)** | `db.movies.aggregate([{$unwind:"$directors"}, {$group:{_id:"$directors", nbFilms:{$sum:1}}}, {$sort:{nbFilms:-1}}, {$limit:3}])` | 1. **Woody Allen : 40** films 2. **John Ford : 35** films 3. **John Huston : 34** films |
| **Q15 ($lookup inversé, top 5 films les plus commentés)** | `db.comments.aggregate([{$group:{_id:"$movie_id", nbCommentaires:{$sum:1}}}, {$sort:{nbCommentaires:-1}}, {$limit:5}, {$lookup:{from:"movies", localField:"_id", foreignField:"_id", as:"movie"}}, ...])` | 1. **The Taking of Pelham 1 2 3 : 161** commentaires 2. About a Boy : 158 3. Ocean's Eleven : 158 4. Terminator Salvation : 158 5. 50 First Dates : 158 — *on retrouve ici exactement le compte réel (161) du film de la Q4b, qui contrastait avec son `num_mflix_comments` gonflé à 437 : ce film n'est pas juste « inflated », c'est bien le film le plus commenté du catalogue en réalité aussi* |

## Partie 4 — Drivers PyMongo (`scripts/patterns.py`)

> Connexion adaptée à l'environnement réel du TP (au lieu du `admin:ipssi2025`/`mflix` de l'énoncé) :
> `MongoClient("mongodb://admin:admin@localhost:27017/?authSource=admin")`, `db = client["sample_mflix"]`.
> Exécution : `python3 -m venv .venv && .venv/bin/pip install "pymongo>=4.6" && .venv/bin/python scripts/patterns.py`.

| # | Méthode | Résultat |
|---|---------|----------|
| **Q16 (réconciliation)** | `db.comments.aggregate([{$group:{_id:"$movie_id", count:{$sum:1}}}])` chargé dans un `dict` Python, puis comparaison avec `num_mflix_comments` pour chacun des 23 539 films (une seule passe, aucun `count` en boucle) | **12244 films** sur 23 539 ont un compteur incohérent (soit ~52 %) — bien plus que le seul exemple de la Q4 : la dérive touche plus d'un film sur deux du catalogue. Exemples observés : `Winsor McCay...` déclare 1, réel = 0 ; `Traffic in Souls` déclare 2, réel = 1 |
| **Q17 (correction)** | `bulk_write` de 12 244 `UpdateOne({_id: ...}, {$set:{num_mflix_comments: reel}})`, par lots de 1000 | **modifiedCount = 12244** (toutes les opérations envoyées ont modifié un document). Re-exécution de Q16 après correction : **0 incohérence** restante. Vérifié en base : *The Taking of Pelham 1 2 3* passe de `num_mflix_comments: 437` à **`161`**, exactement le compte réel de la Q4b |
| **Q18 (Subset Pattern)** | Top 10 films les plus commentés (`$group`+`$sort`+`$limit 10` sur `comments`) ; pour chacun, `find({movie_id}, {_id:0,name:1,text:1,date:1}).sort("date",-1).limit(3)` embarqué dans `movies.recent_comments` via `update_one` | **10 films** mis à jour. Vérifié sur *The Taking of Pelham 1 2 3* : `recent_comments` contient bien **3 sous-documents** `{name, text, date}`, triés du plus récent (2017-06-28) au plus ancien (2016-09-22) |
| **Q18 (pourquoi 3 et pas 161 ?)** | — | C'est l'essence du **Subset Pattern** : la page d'un film n'a besoin, à l'affichage initial, que d'un **aperçu** des commentaires les plus pertinents (les plus récents), pas de l'historique complet. Embarquer les 161 commentaires ferait grossir le document à chaque nouveau commentaire (écriture amplifiée à chaque `$push`, cf. le calcul de taille du Jour 1 R3) pour un gain de lecture nul la plupart du temps. En gardant un sous-ensemble **borné** (3), on obtient les deux avantages à la fois : une lecture du film **et** de son aperçu de commentaires en une seule requête (pas de `$lookup`), tout en laissant `comments` — la collection référencée, non bornée — gérer la pagination complète et les écritures fréquentes (nouveaux commentaires) sans jamais toucher au document `movies` |

## Partie 5 — Transaction ACID multi-documents (`scripts/transaction.py`)

Instance dédiée avec replica set (les transactions multi-documents l'exigent), déclarée dans
`docker-compose.yml` à côté du service `mongodb` existant, pour éviter tout `docker run` manuel :

```yaml
mongo-rs:
  image: mongo:7.0
  container_name: mongo-rs
  entrypoint: ["bash", "/mongo-rs-entrypoint.sh"]
  ports:
    - "27018:27018"
  volumes:
    - mongo_rs_data:/data/db
    - ./scripts/mongo-rs-entrypoint.sh:/mongo-rs-entrypoint.sh:ro
  restart: unless-stopped
```

`scripts/mongo-rs-entrypoint.sh` lance `mongod --replSet rs0 --port 27018 --bind_ip_all` en tâche de fond, attend qu'il réponde au ping, puis initialise le replica set **seulement s'il ne l'est pas déjà** (`try { rs.status() } catch { rs.initiate(...) }`) — idempotent à chaque redémarrage du conteneur. `docker compose up -d` suffit donc désormais à démarrer les deux instances (`mongodb_dev` sur 27017, `mongo-rs` sur 27018).

> Écart avec l'énoncé : sans préciser `--port 27018` côté conteneur *et* dans la config du replica set,
> `rs.initiate()` enregistre le nœud sous son **hostname interne au conteneur** (`cd7a327d117c:27017`),
> injoignable depuis l'hôte — PyMongo échoue alors la découverte du primaire lors de `start_session()`.
> En faisant écouter mongod directement sur le port publié (`27018`) et en déclarant ce même host:port
> (`localhost:27018`) dans `rs.initiate(...)`, le nœud s'auto-valide et reste joignable en `localhost:27018`
> de bout en bout, y compris depuis un script Python lancé sur l'hôte.

`movies` (23539) et `comments` (50304) réimportés sur cette instance via `mongoimport --port 27018` (le volume `mongo_rs_data` est dédié à cette instance et démarre vide ; un `docker compose down -v` l'effacerait et nécessiterait de relancer les deux `mongoimport`). Connexion applicative : `MongoClient("mongodb://localhost:27018/?replicaSet=rs0")`.

### Q19. Scénario modération : suppression d'un commentaire + décrément atomique

```python
def callback(session):
    db.comments.delete_one({"_id": comment_id}, session=session)
    db.movies.update_one({"_id": movie_id}, {"$inc": {"num_mflix_comments": -1}}, session=session)

with client.start_session() as session:
    session.with_transaction(callback)
```

| Scénario | Avant | Pendant | Après |
|---|---|---|---|
| **Commit** (succès) | commentaire présent, `num_mflix_comments = 2` | `delete_one` puis `$inc` exécutés dans la transaction | commentaire **absent**, `num_mflix_comments = 1` — les deux écritures appliquées ensemble |
| **Abort** (panne simulée juste avant le commit, via `raise` dans le callback pour déclencher `abortTransaction`) | commentaire présent, `num_mflix_comments = 1` | `delete_one` puis `$inc` exécutés, **puis exception levée avant le commit** | commentaire **toujours présent**, `num_mflix_comments` **inchangé (1)** — aucune des deux écritures n'a survécu, rollback complet |

**Ce que garantit chaque lettre d'ACID, sur ce cas précis :**

- **Atomicité (A)** : `delete_one` (sur `comments`) et `update_one $inc` (sur `movies`) — deux documents, deux collections — sont traités comme **une seule unité indivisible**. Le test d'abort le prouve : après l'exception, le commentaire existe toujours **et** le compteur n'a pas bougé, alors que les deux opérations avaient bien été exécutées côté session avant l'échec — sans transaction, le `delete_one` aurait pu être appliqué seul, laissant un compteur figé sur une donnée déjà supprimée.
- **Cohérence (C)** : la transaction fait passer la base d'un état valide (compteur = nb réel de commentaires) à un autre état valide (compteur = nb réel − 1) — jamais à un état intermédiaire où le compteur ne correspondrait plus au contenu réel de `comments`, exactement l'invariant qui était rompu chez 12 244 films avant la correction de la Q17.
- **Isolation (I)** : par défaut MongoDB utilise un isolement en **snapshot** pour les transactions — une lecture concurrente pendant la transaction (avant `commitTransaction`) voit soit l'état complet d'avant, soit l'état complet d'après, **jamais** un état où le commentaire serait déjà supprimé mais le compteur pas encore décrémenté (ou l'inverse).
- **Durabilité (D)** : une fois `commitTransaction()` retourné avec succès, les deux écritures sont journalisées et répliquées (write concern par défaut `majority` sur les transactions) — elles survivent à un redémarrage ou un crash du nœud primaire, au même titre qu'une écriture simple.

## Partie 6 — Réflexion

### R1. Ce que le SGBD ne fait plus pour vous

En référence (`comments.movie_id` → `movies._id`), MongoDB **ne vérifie jamais** qu'une clé étrangère pointe vers un document existant : cette responsabilité d'intégrité référentielle, qu'un SGBD relationnel garantirait via une contrainte `FOREIGN KEY`, **passe entièrement à l'application**. Le chiffre le prouve : sur les **50 304** commentaires, **9224** sont orphelins (Q2), soit **9224 / 50304 ≈ 18,34 %** — près d'un commentaire sur cinq pointe dans le vide, et rien dans le moteur ne l'a empêché ni signalé.

Deux stratégies applicatives pour limiter ça, et leur coût :
1. **Vérifier l'existence du film avant d'insérer le commentaire** (lecture `findOne` sur `movies._id` avant le `insertOne` sur `comments`, ou transaction comme en Q19). *Coût* : un aller-retour réseau supplémentaire à **chaque écriture** (latence), et sans transaction il subsiste une fenêtre de concurrence (le film peut être supprimé entre la vérification et l'insertion) — pour la fermer complètement il faut la transaction multi-documents de la Partie 5, avec son propre coût de complexité (replica set obligatoire, cf. Q19).
2. **Job de réconciliation périodique** (la même agrégation `$lookup` que la Q2, exécutée en tâche planifiée pour détecter/supprimer les orphelins). *Coût* : couverture **partielle et différée** — un commentaire peut rester orphelin pendant toute la période entre deux exécutions du job ; ce n'est pas de la prévention mais du nettoyage a posteriori, et le job lui-même consomme des ressources (scan de toute la collection `comments`) à chaque exécution.

### R2. Embed vs reference — la borne

Le film le plus commenté (Q15) porte **161 commentaires**. En reprenant la méthode de taille du Jour 1 (R3) sur ce film précis : un commentaire de ce film pèse en moyenne **~283 octets** (`$bsonSize` moyen sur ses 161 commentaires), et le document du film lui-même (sans commentaires embarqués) pèse **2902 octets**. Si l'on imbriquait la totalité des 161 commentaires : `161 × 283 ≈ 45 563 octets`, soit un document total d'environ `2902 + 45563 ≈ 48 465 octets (~47,3 Ko)` — à peine **0,29 %** de la limite BSON de 16 Mo.

**Ce n'est donc clairement pas la limite des 16 Mo qui tranche** : même le film le plus commenté du catalogue en occuperait moins d'un demi-pour-cent en imbriqué. Ce qui tranche, c'est le **pattern d'accès et d'écriture** : les commentaires sont ajoutés en continu et indépendamment par des milliers d'auteurs différents, sur 23 539 films en parallèle ; l'application a besoin d'agir sur **un commentaire précis** indépendamment du film (le supprimer un par un comme en Q19, le modérer, le paginer, l'indexer par auteur) — autant d'opérations qu'un tableau embarqué rend soit impossibles à indexer efficacement, soit coûteuses en écriture (chaque `$push`/`$pull` réécrit tout le document, cf. l'antipattern du tableau non borné déjà vu au Jour 1 R3c). La référence est donc justifiée par l'**indépendance des entités et la fréquence d'écriture**, pas par une contrainte de taille.

**Cas où l'on imbriquerait quand même** : exactement le **Subset Pattern** déjà mis en œuvre en Q18 — un sous-ensemble **borné et à écriture rare** (les 3 derniers commentaires, recalculés périodiquement plutôt qu'à chaque nouveau commentaire) pour servir l'aperçu de la page film en une seule lecture, sans jamais prétendre remplacer la collection `comments` complète.

### R3. ESR — vérifié par l'expérience

**Pourquoi Equality → Sort → Range est optimal**, avec ses mots : l'égalité (`genres:"Drama"`) permet à l'index de sauter directement à un seul sous-arbre du B-tree — c'est la condition la plus « sélective » au sens structurel, elle doit donc être en tête pour réduire l'espace de recherche au minimum dès la première clé. Une fois dans ce sous-arbre, si le champ de **tri** vient en second, les entrées y sont déjà rangées dans l'ordre voulu (`imdb.rating` décroissant) : l'index restitue directement les résultats triés, sans étape `SORT` séparée. Le champ de **range** doit venir en dernier car une comparaison d'intervalle ne peut de toute façon parcourir qu'une **plage continue** de l'index — le placer avant le champ de tri romprait l'ordre trié à l'intérieur de cette plage et forcerait Mongo à re-trier après coup.

Preuve expérimentale : création de `db.movies.createIndex({genres:1, year:1, "imdb.rating":-1})` (mauvais ordre : Equality-Range-Sort), forcé via `.hint({genres:1, year:1, "imdb.rating":-1})` sur la requête de la Q8.

**(a)**

| Index | Stage | totalKeysExamined | totalDocsExamined | executionTimeMillis |
|---|---|---|---|---|
| ESR correct `{genres:1, "imdb.rating":1, year:1}` | `FETCH ← IXSCAN` (**pas de `SORT`**) | 7834 | 7761 | 68 ms |
| Mauvais ordre `{genres:1, year:1, "imdb.rating":-1}` | `FETCH ← SORT ← IXSCAN` (**`SORT` présent**) | 7761 | 7761 | 116 ms |

Oui, un stage **`SORT`** apparaît avec le mauvais ordre : le tri par `imdb.rating` ne peut plus être servi par l'index (les clés y sont rangées par `year`, pas par note), Mongo doit donc trier en mémoire les 7761 documents après le scan.

**(b)** `totalKeysExamined`/`totalDocsExamined` sont quasi identiques entre les deux plans (7834 vs 7761 clés, 7761 docs dans les deux cas) — l'écart ne se voit **pas** sur ces deux compteurs mais sur le **temps d'exécution** : 116 ms contre 68 ms, soit le mauvais ordre **~70 % plus lent** (+48 ms) sur ce jeu de données pourtant modeste (7761 documents). Le coût du mauvais ordre est spécifiquement celui du `SORT` en mémoire, invisible dans les compteurs de scan mais bien réel en CPU/latence — et il grandirait avec le volume de résultats.

**(c)** Si le tri en mémoire dépasse les **32 Mo** autorisés par défaut (limite `internalQueryMaxBlockingSortMemoryUsageBytes`), MongoDB refuse d'exécuter le tri et renvoie une erreur (`QueryExceededMemoryLimitNoDiskUseAllowed` : *"Sort exceeded memory limit ... but did not opt in to external sorting"*) **sauf** si l'option `allowDiskUse: true` est passée à la requête — auquel cas Mongo déverse les lots triés sur disque (tri externe), ce qui évite le crash mais dégrade fortement la latence (I/O disque). La vraie solution reste la même que dans cet exercice : un index couvrant le tri, pour ne **jamais** avoir besoin de trier en mémoire du tout.

### R4. Patterns — le bénéfice et sa facture

Le **Computed Pattern** (`num_mflix_comments`) a un bénéfice et un risque, tous deux chiffrés :

- **Bénéfice** : sans ce champ pré-calculé, afficher le nombre de commentaires d'un film nécessiterait un `$group` sur `comments` à **chaque affichage**. Cela concernerait potentiellement les **14 245 films** qui ont au moins un commentaire (Q3) — autant de pages où, sans le compteur, il faudrait scanner une partie de la collection `comments` (jusqu'à 161 documents pour le film le plus commenté, Q15) au lieu de lire un unique entier déjà présent sur le document du film.
- **Risque** : sur les **15 740 films** qui portent effectivement le champ (Q4a), **12 244** avaient une valeur fausse avant correction (Q16), soit **12244 / 15740 ≈ 77,79 %** — plus des **trois quarts** des compteurs affichés étaient incorrects. Le pattern n'est donc pas seulement « parfois approximatif » ici : dans ce jeu de données, il a **majoritairement tort**.

**Conclusion** : le Computed Pattern n'est acceptable en production qu'à la condition que le compteur soit **maintenu à jour de façon fiable au moment même de l'écriture** — par exemple via une transaction qui lie l'ajout/suppression du commentaire et l'`$inc` du compteur en une seule unité atomique, exactement comme construit en Q19 — et non par un recalcul occasionnel après coup. Sans ce couplage transactionnel (ou un job de réconciliation assez fréquent pour que la fenêtre de dérive soit négligeable au regard de l'usage), le pattern transforme un gain de performance réel en une source de désinformation majoritaire, comme le montre le taux d'erreur de 77,79 % mesuré ici.

## Pour aller plus loin (facultatif)

### B1. Covered query

| Étape | Commande | Résultat |
|---|---|---|
| Avant | `db.movies.find({year:2000}, {_id:0, year:1, title:1}).explain("executionStats")` | stage `PROJECTION_SIMPLE`, `totalDocsExamined: 23539` (aucun index adapté) |
| Index | `db.movies.createIndex({year:1, title:1})` | — |
| Après | même requête, re-`explain` | stage **`PROJECTION_COVERED ← IXSCAN`** (**pas de `FETCH`**), **`totalDocsExamined: 0`**, `totalKeysExamined: 618`, `nReturned: 618` |

Requête entièrement couverte : les deux champs demandés (`year`, `title`) et le filtre (`year`) sont tous présents dans l'index composé `{year:1, title:1}`, et `_id` est explicitement exclu de la projection (`_id:0`) — Mongo répond en lisant uniquement le B-tree de l'index, sans jamais toucher aux documents. *Note* : ceci n'aurait pas fonctionné avec `genres` (comme en Q7) — un champ **multi-clés** (tableau) ne peut jamais servir une covered query, l'index n'y stocke qu'une entrée par élément du tableau, pas le tableau complet.

### B2. Index partiel

`db.movies.createIndex({title:1}, {partialFilterExpression:{type:"series"}})` — ne porte que sur les **254** documents `{type:"series"}` (confirmé par `db.movies.countDocuments({type:"series"})`, sur 23 539 films au total, le reste étant `type:"movie"`).

| Index | Portée | Taille (`db.movies.stats().indexSizes`) |
|---|---|---|
| `title_1_partial_series` (partiel, `type:"series"` seulement) | 254 documents | **24 576 octets (24 Ko)** |
| Index complet équivalent `{title:1, type:1}` sur toute la collection | 23 539 documents | **647 168 octets (632 Ko)** |

Gain mémoire d'environ **26×** (647168 / 24576 ≈ 26,3) pour un cas d'usage qui ne concerne réellement que les séries — l'index partiel n'entre en jeu, ne consomme de la RAM et ne se met à jour que pour ces 254 documents, jamais pour les 23 285 films classiques.

### B3. TTL

```js
db.sessions.createIndex({ createdAt: 1 }, { expireAfterSeconds: 3600 });
db.sessions.insertOne({ userId: "u42", token: "abc123", createdAt: new Date() });
```

Index confirmé via `getIndexes()` : `{createdAt:1}` avec `expireAfterSeconds: 3600`. Un job de fond MongoDB (`TTLMonitor`) balaie périodiquement cette collection et supprime tout document dont `createdAt` a plus d'une heure — **sans qu'aucune requête applicative n'ait besoin de le faire**. Cas d'usage typique : des **sessions d'authentification** ou des **tokens temporaires** qui doivent expirer automatiquement après une durée fixe, sans job de nettoyage (`cron`) à écrire ni à maintenir côté application.
