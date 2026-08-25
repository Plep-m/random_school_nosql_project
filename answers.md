## Synthèse des requêtes et résultats

| # | Commande | Résultat |
|---|----------|----------|
| **Q1** | `db.restaurants.countDocuments()` | **25359** |
| **Q2** | `db.restaurants.distinct("cuisine").length` | **85** |
| **Q3** | `db.restaurants.countDocuments({borough:"Brooklyn"})` | **6086** |
| **Q4** | `db.restaurants.countDocuments({cuisine:"French"})` | **344** |
| **Q5** | `db.restaurants.countDocuments({borough:"Manhattan", cuisine:"Italian"})` | **621** |
| **Q6** | `db.restaurants.countDocuments({borough:"Bronx", cuisine:"Chinese"})` | **323** |
| **Q7** | `db.restaurants.countDocuments({name:"Subway"})` | **421** |
| **Q7 (top 3)** | `db.restaurants.find({name:"Subway"}, {_id:0, name:1, borough:1}).limit(3)` | `{name:"Subway", borough:"Manhattan"}`, `{name:"Subway", borough:"Manhattan"}`, `{name:"Subway", borough:"Queens"}` |
| **Q8** | `db.restaurants.countDocuments({cuisine:{$in:["Japanese","Korean","Thai","Indian"]}})` | **1623** |
| **Q9a** | `db.restaurants.countDocuments({name:/BBQ/})` | **0** |
| **Q9b** | `db.restaurants.countDocuments({name:/BBQ/i})` | **73** |
| **Q9c (écart)** | `73 - 0` | **73** |
| **Q9c (3 ex.)** | `db.restaurants.find({$and:[{name:/BBQ/i},{name:{$not:/BBQ/}}]}, {_id:0, name:1}).limit(3)` | `"Dallas Bbq"`, `"Virgil'S Bbq"`, `"E-Dah Korean Bbq Lounge"` — orthographiés **"Bbq"** (casse titre), jamais en majuscules `BBQ` |
| **Q9d** | `db.restaurants.countDocuments({name:/House/})` vs `db.restaurants.countDocuments({name:/House/i})` | **387** vs **503** (écart de 116) |
| **Q9d (cause)** | `db.restaurants.find({$and:[{name:/House/i},{name:{$not:/House/}}]}, {_id:0, name:1}).limit(5)` | `"Peter Luger Steakhouse"`, `"Sammy'S Steakhouse"`, `"Roadhouse Restaurant"`, `"Keens Steakhouse"`, `"The Clubhouse"`<br>→ *Cause différente de Q9c : le mot **"house" en minuscules est imbriquet dans un mot composé** (Steak**house**, Road**house**, Club**house**). `/House/` ne matche pas ces occurrences internes, mais `/House/i` oui.* |
| **Q9e** | — | **En prod :** Ni (a) (*faux négatifs*), ni (b) (*scan complet, aucun index utilisable*).<br>**Solution :** Index texte (`$text` / `createIndex({name:"text"})`) ou recherche full-text externe (Atlas Search / Elasticsearch), insensible à la casse et utilisable par un index. |
| **Q10** | `db.restaurants.countDocuments({"address.zipcode":"10462"})` | **150** |
| **Q11** | `db.restaurants.findOne({restaurant_id:"30075445"}, {_id:0, name:1})` | **"Morris Park Bake Shop"** |
| **Q12** | `db.restaurants.countDocuments({"grades.score":{$gt:50}})` | **349** |
| **Q13a** | `db.restaurants.countDocuments({"grades.grade":"C"})` | **2708** |
| **Q13b** | `db.restaurants.countDocuments({"grades.0.grade":"C"})` | **220** |
| **Q13c (écart)** | `2708 - 220` | **2488** |
| **Q13c (analyse)** | `db.restaurants.findOne({}, {_id:0, name:1, grades:1})` | Exemple *"Morris Park Bake Shop"* : dates du tableau `2014-03-03 → 2013-09-11 → 2013-01-24 → 2011-11-23 → 2011-03-10`.<br>→ **`grades.0` = note la plus récente** (tri antéchronologique). **Q13b** répond à « mal notés *actuellement* », tandis que **Q13a** mélange tout l'historique. |
| **Q14** | `db.restaurants.countDocuments({grades:{$size:0}})` | **738** — Tableau vide = restaurant **jamais encore inspecté** (nouvel établissement, inspection en attente). |
| **Q15** | `db.restaurants.countDocuments({"grades.5":{$exists:true}})` | **3864** |
| **Q16** | `db.restaurants.countDocuments({"grades.0.grade":"A"})` | **20687** |
| **Q17a (naïve)** | `db.restaurants.countDocuments({"grades.grade":"B", "grades.score":{$gt:20}})` | **4908** |
| **Q17b (`$elemMatch`)** | `db.restaurants.countDocuments({grades:{$elemMatch:{grade:"B", score:{$gt:20}}}})` | **4280** |
| **Q17c (explication)** | — | **(a)** Teste les deux conditions **indépendamment sur tout le tableau** (grade "B" à une date, score > 20 à une *autre* date).<br>**(b)** Exige **le même sous-document** — c'est `$elemMatch` qui répond réellement à la question. |
| **Q18a** | `db.restaurants.countDocuments({"grades.score":{$lt:0}})` | **13** — Anomalie de saisie (le score d'inspection est une pénalité, toujours ≥ 0). |
| **Q18b (avec négatifs)** | `db.restaurants.aggregate([{$unwind:"$grades"},{$group:{_id:null, moy:{$avg:"$grades.score"}}}])` | **11.434842** (n = 93 463) |
| **Q18b (sans négatifs)** | `db.restaurants.aggregate([{$unwind:"$grades"},{$match:{"grades.score":{$gte:0}}},{$group:{_id:null, moy:{$avg:"$grades.score"}}}])` | **11.436572** (n = 93 437) |
| **Q18b (écart)** | `(11.436572 - 11.434842) / 11.434842 * 100` | **≈ 0,015 %** |
| **Q18c (verdict)** | — | Écart de 0,015 % : **Non**, pas de nettoyage en urgence. Impact statistique négligeable sur la moyenne globale (13/25 359 restaus, 26/93 463 notes). |
| **Q19** | `db.restaurants.find({}, {_id:0, name:1, grades:1}).sort({"grades.score":-1}).limit(1)` | **"Murals On 54/Randolphs'S"**, score **131** |
| **Q20** | `db.restaurants.insertOne({name:"Chez PM", borough:"Montpellier", cuisine:"French", restaurant_id:"99999999", address:{coord:[3.8767,43.6108]}, grades:[{grade:"A", score:7, date:new Date()}]})` | `insertedId: ObjectId('6a8c4e0b28d7ee52ee8ce5b0')` |
| **Q20 (vérif)** | `db.restaurants.findOne({name:"Chez PM"})` | Document trouvé (`borough:"Montpellier"`, `cuisine:"French"`, `grades:[{grade:"A", score:7, date:ISODate(...)}]`). |
| **Q21** | `db.restaurants.updateOne({restaurant_id:"30075445"}, {$push:{grades:{grade:"A", score:3, date:new Date()}}})` | `matchedCount: 1, modifiedCount: 1` |
| **Q21 (compte)** | `db.restaurants.findOne({restaurant_id:"30075445"}).grades.length` | **6** (5 + 1 ajoutée) |
| **Q22** | `db.restaurants.updateMany({"grades.score":{$gt:50}}, {$set:{risque:"eleve"}})` | `matchedCount: 349, modifiedCount: 349` |
| **Q24** | `db.restaurants.countDocuments({borough:"Missing"})` | **51** |
| **Q25** | `db.restaurants.deleteMany({borough:"Missing"})` | `deletedCount: 51` |
| **Q25 (recompte)** | `db.restaurants.countDocuments()` | **25309** |
| **Q26a** | `db.restaurants.countDocuments({grades:{$size:0}}) / db.restaurants.countDocuments() * 100` | **737 / 25309 ≈ 2,91 %** |
| **Q26b (décision)** | — | • **51 `borough:"Missing"` :** Défaut d'export irrécupérable qui fausse l'analyse géographique → **Suppression justifiée**.<br>• **`grades` vides :** État métier plausible (pas encore inspecté), représentant 2,91 % de la collection → **Conservation justifiée**, à traiter côté applicatif. |
| **Q27** | `scripts/rapport.js` | **Total : 25 309.**<br>• *Top 5 cuisines :* American (6173), Chinese (2412), Café/Coffee/Tea (1210), Pizza (1162), Italian (1069).<br>• *Par borough :* Bronx (2338), Brooklyn (6086), Manhattan (10259), **Montpellier (1)**, Queens (5656), Staten Island (969). |
| **Q27 (écart total)** | `25359 (Q1) − 25309 (Q27) = 50` | Écart de **50 documents en moins**, reconstitué ainsi :<br>1. **Q20** (`insertOne` "Chez PM") → **+1** (25 359 → 25 360)<br>2. **Q25** (`deleteMany` borough Missing) → **−51** (25 360 → 25 309)<br>Bilan net : `+1 − 51 = −50` (exactement 25 309). |
| **Q27 (nouveau borough)** | `db.restaurants.distinct("borough")` | **"Montpellier"** (1 document) provient exclusivement de l'insertion de test réalisée en **Q20**. |
| **Q28** | Export `mongoexport` Staten Island | **969 lignes** (un document JSON par ligne) — Fichier : `scripts/staten_island.json`. |

---

## Partie 6 — Réflexion : relier la pratique au cours

### R1. Les 5 V, chiffrés

* **Volume :** La collection compte **25 309 restaurants** (Q27), totalisant **93 463 notes d'inspection** individuelles après `$unwind` (Q18b), soit ~3,7 notes/restaurant. Ce volume de sous-documents répétés réclame l'utilisation de pipelines d'agrégation (`$group`/`$avg`).
* **Variété :** **85 valeurs distinctes** de `cuisine` (Q2) cohabitent avec des tableaux `grades` de tailles très variables (de 0 note pour 738 restaurants [Q14] à 6+ notes pour 3 864 restaurants [Q15]) — un schéma hétérogène géré sans migration grâce à la flexibilité de `$jsonSchema`.
* **Véracité :**
  * *Défaut mineur :* Q18a révèle 13 notes à score négatif, n'impactant la moyenne globale que de 0,015 % (Q18b).
  * *Défaut majeur :* Q24 identifiait 51 documents `borough:"Missing"` (donnée irrécupérable) qui devaient être supprimés (Q25) pour éviter de fausser les agrégations spatiales.

---

### R2. CAP & BASE, appliqué à ce service

**Scénario :** Le restaurant *Morris Park Bake Shop* (Q11, `restaurant_id:"30075445"`) est fermé pour insalubrité. L'inspecteur met à jour ce statut sur le nœud primaire au moment précis où une partition réseau isole un groupe de secondaires servant les lectures publiques.

* **(a) Option Cohérence (C) :** Configurés en `majority` read/write concern, les secondaires isolés refusent de répondre tant que le quorum n'est pas rétabli. L'utilisateur subit une erreur/timeout ("service indisponible") : aucune donnée périmée n'est servie.
* **(b) Option Disponibilité (A) :** Les secondaires isolés répondent avec leur dernière copie connue. L'utilisateur voit l'ancien statut d'avant le `$push` (Q21) : le restaurant fermé pour insalubrité apparaît toujours comme ouvert et valide.

> **Décision : Priorité à la Cohérence ( C ).**
> Dans le cadre de la sécurité alimentaire, délivrer une information fausse (masquer une fermeture sanitaire) est plus critique qu'une indisponibilité temporaire du service. Le score d'inspection pouvant atteindre 131 (Q19) et 349 restaurants étant déjà signalés à risque élevé (Q22), la fraîcheur de la donnée prime.

---

### R3. Embarqué vs référencé — Le calcul

#### (a) Taille d'une note
En mesurant via l'opérateur `$bsonSize` sur le document de la Q11/Q21 (porté à 6 notes) :
* Document complet : **524 octets**
* Document sans le champ `grades` : **235 octets**
* Poids du tableau `grades` : $524 - 235 = 289$ octets pour 6 notes, soit **~48 octets par note**.

#### (b) Projection à 520 notes (10 ans d'inspections hebdomadaires)
* Taille du tableau : $520 \\times 48 \\approx 24\\ 950$ octets
* Taille totale estimée du document : $235 + 24\\ 950 \\approx \\mathbf{25\\ 185\\text{ octets (~24,6 Ko)}}$
* Limite BSON MongoDB : **16 Mo** ($16\\ 777\\ 216$ octets).

*Conclusion :* 24,6 Ko représente **~0,15 % de la limite BSON**. Il faudrait ~345 000 notes (~6 600 ans d'inspections) pour saturer le document. Le modèle embarqué est donc largement viable en matière de stockage.

#### (c) Avantages, limites et seuil de bascule
* **Avantage :** Une lecture unique extrait le restaurant et tout son historique sans jointure (`$lookup`).
* **Limite :** Chaque `$push` (Q21) réécrit la totalité du document en mémoire, augmentant le coût d'écriture au fur et à mesure que le tableau grandit.
* **Seuil de bascule :** La transition vers un modèle référencé (collection `grades` séparée avec `restaurant_id`) s'imposerait non pas pour une contrainte de taille, mais dès lors qu'il devient nécessaire d'effectuer des requêtes ou de la pagination sur les notes de manière indépendante (ex. *"rechercher toutes les notes attribuées par un inspecteur donné sur un mois"*).

---