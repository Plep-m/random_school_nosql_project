# failover.md — Mesures de bascule (Partie 3, Jour 3)

Méthode : `watch_primary.py <hôte-observateur>` lancé en mode non bufferisé (`python -u`) 2 secondes avant chaque panne, interrogeant `hello()` toutes les 300 ms. Le "délai mesuré" est le temps entre le début de l'observation (donc ~ le moment de la commande de panne) et le premier changement de primary détecté.

## Tableau de synthèse (Q22)

| Scénario | Commande | Délai mesuré | Nœud élu | Écritures perdues ? |
|---|---|---|---|---|
| Arrêt propre | `docker stop <primary>` | **~2,12 s** (watcher) — la commande `docker stop` elle-même retourne en ~10,3 s (mongod termine proprement : stepDown puis flush/checkpoint avant de quitter) | mongo1 (ex-secondary) | 0 — mongod flushe et se retire du rôle primary avant même de terminer son arrêt |
| Panne brutale | `docker kill <primary>` | **~12,10 s** | mongo2 puis mongo3 (selon le cycle) | 0 au niveau du protocole de réplication en soi (élection propre), mais fenêtre d'indisponibilité **applicative** plus longue et écritures `w:1` en vol potentiellement perdues (cf. Q26/Q31 dans `reponses_jour3.md`) |
| Retour du nœud | `docker start <nœud arrêté>` | immédiat (< 15 s pour rejoindre en `SECONDARY`, aucune nouvelle élection) | — (pas de *priority takeover*, priorités égales à 1 sur les 3 membres) | 0 — rattrapage via rejeu de l'oplog (Q20) |

## Détail des mesures brutes

### Arrêt propre (Q17-Q18) — `docker stop mongo2`, observé depuis `mongo1`

```
$ docker exec mongo1 mongosh --port 27021 --quiet --eval 'rs.status().members.map(m=>m.name+" "+m.stateStr).join(" | ")'
mongo1:27021 SECONDARY | mongo2:27022 PRIMARY | mongo3:27023 SECONDARY

$ python -u watch_primary.py localhost:27021 &
$ docker stop mongo2   # durée mesurée côté shell : 10.27s

==> watching via localhost:27021 (Ctrl+C to stop)
[t+  0.003s] primary = mongo2:27022
[t+  2.119s] primary = mongo1:27021
```

État de `mongo2` vu depuis `mongo1` pendant la bascule (Q18) :

```
{ name: 'mongo2:27022', stateStr: '(not reachable/healthy)', health: 0 }
```

Retour du nœud (Q19-Q20) :

```
$ docker start mongo2
$ rs.status().members...  →  mongo1 PRIMARY | mongo2 SECONDARY | mongo3 SECONDARY
```

mongo2 revient directement `SECONDARY`. `rs.conf().members.map(m=>m.priority)` = `[1, 1, 1]` — pas de priorité asymétrique, donc pas de *priority takeover* attendu ni observé. Une seule bascule au total depuis le `docker stop` initial.

Écriture pendant l'absence de mongo2, vérifiée après son retour :

```
$ docker exec mongo1 mongosh --port 27021 census --eval 'db.marks.insertOne({label:"written-while-mongo2-recovering", ts:new Date()})'
$ docker exec mongo2 mongosh --port 27022 census --eval 'db.marks.findOne({label:"written-while-mongo2-recovering"})'
{ _id: ObjectId('6a914c2d5447f56fa282fc63'), label: 'written-while-mongo2-recovering', ts: ISODate('2026-08-28T08:51:57.684Z') }
```
→ présent, rattrapé via l'oplog.

### Panne brutale (Q21) — `docker kill mongo1`, observé depuis `mongo2`

```
$ docker exec mongo1 mongosh --port 27021 --quiet --eval 'rs.status()...'
mongo1:27021 PRIMARY | mongo2:27022 SECONDARY | mongo3:27023 SECONDARY

$ python -u watch_primary.py localhost:27022 &
$ docker kill mongo1   # durée mesurée côté shell : 0.213s (SIGKILL, immédiat)

==> watching via localhost:27022 (Ctrl+C to stop)
[t+  0.003s] primary = mongo1:27021
[t+ 12.104s] primary = mongo2:27022
```

Comparaison arrêt propre / panne brutale : **2,12 s vs 12,10 s → rapport ≈ 5,7×**. `electionTimeoutMillis = 10000` (Q6) : notre mesure de panne brutale (12,10 s) est **légèrement supérieure** au timeout brut — le décompte ne démarre pas au kill mais au dernier heartbeat reçu (jusqu'à `heartbeatIntervalMillis` = 2 s plus tôt), donc pire cas ≈ `electionTimeoutMillis + heartbeatIntervalMillis` = 12 s, cohérent avec l'observation.

### Quorum (Q23) — `docker stop mongo2 mongo3` (2 nœuds sur 3)

```
=== immédiatement ===
$ docker exec mongo1 mongosh --port 27021 --eval 'print(db.hello().isWritablePrimary, rs.status().myState)'
true 1

=== 15s plus tard ===
false 2
```

Écriture refusée (`codeName: NotWritablePrimary`), lecture directe toujours acceptée (`db.zips.countDocuments({})` → 29470).

### R3 — `electionTimeoutMillis` abaissé à 2000 ms

```
$ rs.reconfig({...settings.electionTimeoutMillis = 2000...})
$ python -u watch_primary.py localhost:27021 &
$ docker kill mongo3

[t+  0.004s] primary = mongo3:27023
[t+  2.128s] primary = None
[t+  3.339s] primary = mongo1:27021
```

**3,339 s** avec timeout à 2000 ms, contre **12,104 s** avec le timeout par défaut à 10000 ms — rapport ≈ **3,6×** (pas 5×, car la détection du heartbeat manqué, ~2,1 s, est un délai incompressible commun aux deux mesures). Valeur remise à 10000 ms après le test.

## Conteneurs arrêtés proprement en fin de séance

```
docker compose -f docker-compose-rs.yml down -v
```

Port 27021-27023 libérés (notre cluster n'utilise pas 27017, donc pas de conflit direct avec le Jour 4, mais on nettoie quand même par hygiène).
