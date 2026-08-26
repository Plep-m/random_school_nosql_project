# Index bench — base `sample_mflix` (collection `movies`)

> Note préalable : le script de seed (`scripts/08-seed-mflix.sh`) créait déjà un index texte sur
> `title`/`plot` pour un usage ultérieur. Il a été supprimé (`dropIndex`) avant Q7 pour repartir d'un état
> propre (seul l'index `_id_` par défaut existe), afin que les mesures « avant tout index » soient réelles.

## Q7. Index multi-clés sur `genres`

Requête : `db.movies.find({ genres: "Film-Noir" })`

| Étape | stage | totalDocsExamined | nReturned |
|---|---|---|---|
| (a) avant index | **COLLSCAN** | **23539** | **105** |
| (b) après `db.movies.createIndex({genres:1})` | **FETCH ← IXSCAN** | **105** | **105** |

**(a)** Sans index, `COLLSCAN` : Mongo lit les 23 539 films pour n'en retenir que 105.
**(b)** `genres` est un tableau ⇒ l'index créé est automatiquement un **index multi-clés** (multikey) : chaque valeur du tableau reçoit sa propre entrée dans le B-tree. Le plan passe à `FETCH` (récupération des documents) piloté par un `IXSCAN` : `totalDocsExamined` tombe de 23 539 à **105**, c'est-à-dire exactement `nReturned` — Mongo n'examine plus que les documents qui matchent réellement.

## Q8. Index composé & règle ESR

Filtre : `{ genres: "Drama", year: { $gte: 2000 } }`, tri : `{"imdb.rating": -1}`

**(a)** Nombre de films correspondant au filtre (sans le tri) :
`db.movies.countDocuments({genres:"Drama", year:{$gte:2000}})` → **7761**

**(b)** Ordre ESR (**E**quality, **S**ort, **R**ange) appliqué aux 3 champs :

| Ordre | Champ | Rôle |
|---|---|---|
| 1 | `genres` | **Equality** — égalité exacte (`"Drama"`) |
| 2 | `imdb.rating` | **Sort** — champ du tri (`-1`) |
| 3 | `year` | **Range** — filtre d'intervalle (`$gte`) |

Index créé : `db.movies.createIndex({genres:1, "imdb.rating":1, year:1})`

*Justification* : l'égalité doit venir en premier pour que Mongo puisse sauter directement au bon sous-arbre du B-tree (un seul point d'entrée, `genres:"Drama"`). Le champ de tri vient en second : dans ce sous-arbre, les entrées sont déjà ordonnées par `imdb.rating`, donc **aucun tri en mémoire** n'est nécessaire — l'index restitue directement les résultats dans l'ordre demandé. Le champ de range est placé en dernier : une comparaison d'intervalle (`$gte`) ne peut de toute façon parcourir qu'une plage continue de l'index, donc la placer avant le champ de tri casserait l'ordre trié et forcerait un `SORT` en mémoire.

| Étape | stage | totalKeysExamined | totalDocsExamined | nReturned |
|---|---|---|---|---|
| avant index composé (avec seulement l'index `genres_1` de Q7) | **SORT ← FETCH ← IXSCAN** | 13789 | **13789** | 7761 |
| (c) après l'index composé ESR | **FETCH ← IXSCAN** (pas de `SORT`) | 7834 | **7761** | 7761 |

**(c)** Avant l'index composé, le plan contient une étape `SORT` explicite : Mongo récupère les 13 789 films `genres:"Drama"` (grâce à l'index simple de Q7), les filtre en mémoire sur `year`, puis **trie 7 761 résultats en mémoire**. Après création de l'index composé `{genres:1, "imdb.rating":1, year:1}`, l'étape `SORT` **disparaît totalement** du plan (`FETCH ← IXSCAN` uniquement) : le tri est **couvert par l'index**, Mongo lit directement les entrées dans l'ordre de `imdb.rating` décroissant. `totalDocsExamined` tombe à 7761 (= `nReturned`, aucun document superflu lu).

## Q9. Index texte — l'alternative au `$regex` du Jour 1

**(a)** `db.movies.countDocuments({title:{$regex:/Godfather/}})` → **5** films : *The Godfather*, *The Godfather: Part II*, *The Godfather: Part III*, *Godfather*, *Tokyo Godfathers*.

**(b)** `db.movies.createIndex({title:"text", plot:"text"})` puis `db.movies.countDocuments({$text:{$search:"godfather"}})` → **12** résultats.

| Étape | stage | totalDocsExamined | nReturned |
|---|---|---|---|
| (a) `$regex` sur `title` (sans index adapté) | **COLLSCAN** | 23539 | 5 |
| (b) `$text` sur `title` + `plot` (avec index texte) | **TEXT_MATCH ← FETCH ← IXSCAN** | 12 | 12 |

**(c) Écart** : 12 − 5 = **7 films supplémentaires** trouvés uniquement par `$text`. Exemples (dont le titre ne contient pas « Godfather », mais dont le **plot** oui) :
- *Jane Austen's Mafia!* — plot : « Takeoff on **the Godfather** with the son of a mafia king… »
- *The Nutcracker in 3D* — plot : « …a little girl, whose **godfather** gives her a special doll… »
- *C(r)ook* — plot : « …The mafia **godfather** suspects treason. »

Ils ne sortent pas en (a) parce que le `$regex` ne portait que sur `title` ; ils sortent en (b) parce que l'index texte couvre **`title` ET `plot`** simultanément — `$text` cherche le mot dans n'importe lequel des champs indexés, pas seulement dans le titre.

**(d)** `db.movies.countDocuments({$text:{$search:"godfathers"}})` (pluriel) → **12**, **exactement le même résultat qu'en (b)**. Le *stemming* de `$text` réduit « godfather » et « godfathers » à la même racine (« godfath »), donc la recherche est insensible au pluriel/singulier. Un `$regex` équivalent (`/godfathers/i` sur `title`) ne retrouve, lui, qu'**1 seul** film (*Tokyo Godfathers*, seul titre contenant littéralement la sous-chaîne « godfathers ») : le regex ne fait aucun rapprochement morphologique, « godfather » et « godfathers » sont pour lui deux chaînes totalement différentes.

**(e)** Cas où le `$regex` reste préférable : la recherche d'une **sous-chaîne à l'intérieur d'un mot** — un numéro de série, un fragment de code, une partie de SKU (ex. retrouver tous les titres contenant `241` dans une référence `REF-2415-XZ`). `$text` **tokenise en mots entiers** : il ne peut retrouver que des mots complets (après stemming), jamais une sous-chaîne interne à un token. Un `$regex` (par ex. `/241/`) matche n'importe où dans la chaîne, y compris au milieu d'un mot — c'est irremplaçable pour ce cas d'usage, au prix du `COLLSCAN` (pas d'utilisation d'index B-tree classique pour un regex non ancré en début de chaîne).

## Q10. Inventaire des index de `movies`

`db.movies.getIndexes()` (avant suppression du texte) :

| name | key | Créé par nous ? |
|---|---|---|
| `_id_` | `{_id:1}` | **Non** — créé automatiquement par MongoDB à la création de la collection |
| `genres_1` | `{genres:1}` | Oui (Q7) |
| `genres_1_imdb.rating_1_year_1` | `{genres:1, "imdb.rating":1, year:1}` | Oui (Q8) |
| `title_text_plot_text` | `{title:"text", plot:"text"}` | Oui (Q9) |

L'index qu'on **n'a jamais créé explicitly** et qui existe pourtant toujours est **`_id_`** : MongoDB le génère automatiquement dès la création de toute collection, pour garantir l'unicité de `_id` et permettre les recherches/`findOne`/`updateOne` par identifiant en `O(log n)`.

Suppression de l'index texte : `db.movies.dropIndex("title_text_plot_text")` → il ne reste plus que `_id_`, `genres_1` et `genres_1_imdb.rating_1_year_1`.

**Pourquoi un index inutilisé est un coût pur** : un index n'est jamais gratuit. Chaque `insertOne`/`updateOne`/`deleteOne` sur la collection doit **mettre à jour toutes les entrées d'index concernées**, pas seulement le document — donc chaque index supplémentaire ralentit toutes les écritures, même celles qui ne l'utiliseront jamais en lecture. Un index inutilisé consomme aussi de la **RAM** (idéalement, le working set d'index doit tenir en mémoire pour rester performant) et de l'espace disque, sans jamais être compensé par un gain en lecture puisque personne ne l'interroge. C'est un coût strictement négatif : on paie en écriture et en mémoire pour un bénéfice de lecture nul.
