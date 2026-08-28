# resilience.md — Résilience applicative (Partie 5, Jour 3)

`writer.py` exécuté dans un conteneur `python:3.12-slim` connecté au réseau du cluster (`--network random_school_nosql_project_mongo-rs-net`), pas depuis l'hôte, pour pouvoir résoudre les hostnames internes `mongo1`/`mongo2`/`mongo3` (cf. Q29).

```
docker run --rm --network random_school_nosql_project_mongo-rs-net \
  -v "$PWD:/app" -w /app python:3.12-slim \
  sh -c "pip install -q 'pymongo>=4.6' && python -u writer.py 'mongodb://mongo1:27021,mongo2:27022,mongo3:27023/?replicaSet=rs0&retryWrites=true' 45"
```

## Q30 — 5 premières lignes

```
==> writer.py started against mongodb://mongo1:27021,mongo2:27022,mongo3:27023/?replicaSet=rs0&retryWrites=true
2026-08-28T08:56:56.376865+00:00 | n=0001 | primary=None | OK
2026-08-28T08:56:57.389741+00:00 | n=0002 | primary=mongo1:27021 | OK
2026-08-28T08:56:58.433953+00:00 | n=0003 | primary=mongo1:27021 | OK
2026-08-28T08:57:00.008044+00:00 | n=0004 | primary=mongo1:27021 | OK
2026-08-28T08:57:01.598910+00:00 | n=0005 | primary=mongo1:27021 | OK
```
Primary vu : `mongo1:27021` (n=0001 affiche `None` car `client.primary` n'est peuplé qu'après la toute première écriture qui force la découverte de topologie).

## Q31 — `docker kill mongo1` pendant que le script tourne (`retryWrites=true`)

Sortie brute complète, horodatée :

```
2026-08-28T08:57:02.620695+00:00 | n=0006 | primary=mongo1:27021 | OK
2026-08-28T08:57:03.654301+00:00 | n=0007 | primary=mongo1:27021 | OK
2026-08-28T08:57:04.687652+00:00 | n=0008 | primary=mongo1:27021 | OK
2026-08-28T08:57:06.236426+00:00 | n=0009 | primary=mongo1:27021 | OK
2026-08-28T08:57:07.890269+00:00 | n=0010 | primary=mongo1:27021 | OK
2026-08-28T08:57:08.933847+00:00 | n=0011 | primary=mongo1:27021 | OK
2026-08-28T08:57:09.965612+00:00 | n=0012 | primary=mongo1:27021 | OK
2026-08-28T08:57:10.999091+00:00 | n=0013 | primary=mongo1:27021 | OK
2026-08-28T08:57:12.465150+00:00 | n=0014 | primary=None | FAIL | ServerSelectionTimeoutError: No primary available for writes, Timeout: 5.0s, ...
2026-08-28T08:57:18.919250+00:00 | n=0015 | primary=None | FAIL | ServerSelectionTimeoutError: No primary available for writes, Timeout: 5.0s, ...
2026-08-28T08:57:25.017512+00:00 | n=0016 | primary=None | FAIL | ServerSelectionTimeoutError: No primary available for writes, Timeout: 5.0s, ...
2026-08-28T08:57:31.131688+00:00 | n=0017 | primary=None | OK
2026-08-28T08:57:34.727685+00:00 | n=0018 | primary=mongo3:27023 | OK
2026-08-28T08:57:35.763162+00:00 | n=0019 | primary=mongo3:27023 | OK
2026-08-28T08:57:37.358146+00:00 | n=0020 | primary=mongo3:27023 | OK
2026-08-28T08:57:38.392056+00:00 | n=0021 | primary=mongo3:27023 | OK
2026-08-28T08:57:39.732916+00:00 | n=0022 | primary=mongo3:27023 | OK
2026-08-28T08:57:40.770312+00:00 | n=0023 | primary=mongo3:27023 | OK
==> done. attempted=23 ok=20 ko=3 (script-side count)
==> real count in collection: 20
```

- **(a)** Secondes consécutives en échec : première ligne en échec `08:57:12.465` (n=14), première ligne revenue OK `08:57:31.132` (n=17) → **≈ 18,67 s** d'indisponibilité continue côté application.
- **(b)** 23 tentatives, **20 réussies, 3 échouées**.
- **(c)** Le driver s'est reconnecté **seul** — le nouveau primary (`mongo3:27023`) apparaît en ligne n=18, sans aucune intervention manuelle sur le script.
- **(d)** Comparée à la mesure « cluster » de la Q21 (`failover.md`, ~12,10 s) : la mesure applicative (~18,67 s) est **plus longue**. Explication : elle inclut, en plus de l'élection elle-même, le temps de détection du driver et surtout chaque tentative avortée qui attend la totalité de `serverSelectionTimeoutMS` (5 s) avant d'être comptée en échec, plus la pause d'1 s entre écritures du script.
- Vérification : `real count in collection = 20 = ok` → aucune écriture fantôme, aucune perte, sur ce run.

## Q32 — comparaison `retryWrites`

### (a)/(b) Panne brutale, `retryWrites=false`

```
2026-08-28T08:58:44.757183+00:00 | n=0007 | primary=mongo3:27023 | OK
2026-08-28T08:58:45.780693+00:00 | n=0008 | primary=mongo3:27023 | OK
2026-08-28T08:58:46.804186+00:00 | n=0009 | primary=None | FAIL | ServerSelectionTimeoutError: No primary available for writes, Timeout: 5.0s, ...
2026-08-28T08:58:52.826864+00:00 | n=0010 | primary=None | FAIL | ServerSelectionTimeoutError: No primary available for writes, Timeout: 5.0s, ...
2026-08-28T08:58:58.999674+00:00 | n=0011 | primary=None | FAIL | ServerSelectionTimeoutError: No primary available for writes, Timeout: 5.0s, ...
2026-08-28T08:59:05.075706+00:00 | n=0012 | primary=None | OK
2026-08-28T08:59:08.541410+00:00 | n=0013 | primary=mongo2:27022 | OK
...
==> done. attempted=22 ok=19 ko=3 (script-side count)
==> real count in collection: 39
```

**3 échecs avec `retryWrites=true` (run précédent), 3 échecs avec `retryWrites=false`, même type d'exception (`ServerSelectionTimeoutError`).** Écart quasi nul — attendu : pendant la fenêtre sans aucun primary, le driver n'atteint aucun serveur, donc `retryWrites` n'a rien à rejouer. `real count in collection = 39 = 20 (run précédent) + 19 (ce run)` → toujours 0 écart script/réel.

### (c) `rs.stepDown(20)` (primary vivant qui se rétrograde), `retryWrites=true` puis `retryWrites=false`

**`retryWrites=true` :**
```
2026-08-28T09:00:09.775947+00:00 | n=0008 | primary=mongo2:27022 | OK
2026-08-28T09:00:10.873960+00:00 | n=0009 | primary=None | OK
2026-08-28T09:00:12.650062+00:00 | n=0010 | primary=mongo1:27021 | OK
...
==> done. attempted=22 ok=22 ko=0 (script-side count)
==> real count in collection: 61
```

**`retryWrites=false` :**
```
2026-08-28T09:00:57.537670+00:00 | n=0006 | primary=mongo1:27021 | OK
2026-08-28T09:00:59.168102+00:00 | n=0007 | primary=mongo1:27021 | OK
2026-08-28T09:01:00.749657+00:00 | n=0008 | primary=mongo2:27022 | OK
...
==> done. attempted=22 ok=22 ko=0 (script-side count)
==> real count in collection: 83
```

**Résultat net et honnête : 0 échec dans les DEUX configurations.** Ce n'est pas ce que le sujet laissait attendre (« cette fois l'écart est net »). Explication : `rs.stepDown()` est annoncé via le protocole `hello` en flux continu (*streaming hello*), qui pousse le changement de topologie aux drivers déjà connectés en moins d'une seconde — bien avant la prochaine écriture du script (espacée d'1 s). Ni `retryWrites=true` ni `retryWrites=false` n'ont donc de tentative en vol à retenter : le premier n'a rien à rejouer, le second sait déjà où écrire. Un écart réel nécessiterait une écriture strictement en vol à l'instant du `stepDown` — fenêtre de course bien plus étroite que notre cadence d'1 écriture/s.

## Q33 — décompte final vs réel

| Run | ok (script) | Δ collection réelle | Écart |
|---|---|---|---|
| kill, retryWrites=true | 20 | 20 (0 → 20) | **0** |
| kill, retryWrites=false | 19 | 19 (20 → 39) | **0** |
| stepDown, retryWrites=true | 22 | 22 (39 → 61) | **0** |
| stepDown, retryWrites=false | 22 | 22 (61 → 83) | **0** |
| kill, `w:"majority"` forcé | 9 | 9 (98 → 107) | **0** |

**(a)** Écart nul sur tous les runs, y compris en écriture non forcée (`w:1` par défaut). **(b)** Rejoué avec `writeConcern={w:"majority"}` explicite : écart toujours nul (98 → 107, ok=9). **(c)** *« Lors d'une panne serveur brutale, notre service est indisponible en écriture pendant environ 12 secondes au niveau du cluster (jusqu'à ~19 secondes vues par une application réelle), et perd au plus les écritures acquittées en `w:1` qui n'avaient pas encore atteint un secondary au moment de la panne — aucune perte n'a été observée sur nos runs, mais la garantie formelle ne vaut qu'en `w:"majority"`. »*

## Conteneurs arrêtés proprement en fin de séance

```
docker compose -f docker-compose-rs.yml down -v
```
Port 27017 libéré pour le Jour 4 (notre cluster utilisait 27021-27023, donc déjà sans conflit — nettoyé par hygiène).
