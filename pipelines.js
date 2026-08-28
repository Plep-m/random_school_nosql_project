// TP Jour 4 — Partie B1/B2/B3, exécutable via : mongosh citibike < pipelines.js
db = db.getSiblingDB("citibike");

print("=== Q12 — top 5 stations de départ ===");
printjson(db.trips.aggregate([
  { $group: { _id: "$start station name", n: { $sum: 1 } } },
  { $sort: { n: -1 } },
  { $limit: 5 }
]).toArray());

print("=== Q13 — répartition par usertype (count + durée moyenne) ===");
printjson(db.trips.aggregate([
  { $group: { _id: "$usertype", n: { $sum: 1 }, avgDuration: { $avg: "$tripduration" } } },
  { $sort: { n: -1 } }
]).toArray());

print("=== Q14 — trajets par jour ===");
printjson(db.trips.aggregate([
  { $group: { _id: { $dateTrunc: { date: "$start time", unit: "day" } }, n: { $sum: 1 } } },
  { $sort: { _id: 1 } }
]).toArray());

print("=== Q15 — heure de pointe (top 5) ===");
printjson(db.trips.aggregate([
  { $group: { _id: { $hour: "$start time" }, n: { $sum: 1 } } },
  { $sort: { n: -1 } },
  { $limit: 5 }
]).toArray());

print("=== Q16 — distribution des durées ($bucket) ===");
printjson(db.trips.aggregate([
  { $bucket: { groupBy: "$tripduration", boundaries: [0, 300, 600, 1800, 3600, 1000000], default: "hors bornes", output: { n: { $sum: 1 } } } }
]).toArray());

print("=== Q17 — boucles (trajets qui repartent d'où ils sont arrivés) ===");
printjson(db.trips.aggregate([
  { $match: { $expr: { $eq: ["$start station id", "$end station id"] } } },
  { $count: "boucles" }
]).toArray());

print("=== Q18 — birth year en string vs en int ===");
printjson(db.trips.aggregate([
  { $facet: {
      asString: [{ $match: { "birth year": { $type: "string" } } }, { $count: "n" }],
      asInt:    [{ $match: { "birth year": { $type: "int" } } }, { $count: "n" }]
  } }
]).toArray());

print("=== Q19 — âge moyen 2016 (birth year numérique uniquement) ===");
printjson(db.trips.aggregate([
  { $match: { "birth year": { $type: "int" } } },
  { $group: { _id: null, avgAge: { $avg: { $subtract: [2016, "$birth year"] } }, n: { $sum: 1 }, oldest: { $min: "$birth year" } } }
]).toArray());

print("=== Q20 — valeurs aberrantes de durée ===");
printjson(db.trips.aggregate([
  { $match: { tripduration: { $gt: 10800 } } },
  { $count: "plus_de_3h" }
]).toArray());
printjson(db.trips.aggregate([
  { $match: { tripduration: { $gt: 86400 } } },
  { $count: "plus_de_24h" }
]).toArray());
printjson(db.trips.find({}, { _id: 0, tripduration: 1, usertype: 1 }).sort({ tripduration: -1 }).limit(3).toArray());

print("=== Q21 — durée moyenne par usertype en excluant > 3h ===");
printjson(db.trips.aggregate([
  { $match: { tripduration: { $lte: 10800 } } },
  { $group: { _id: "$usertype", avgDuration: { $avg: "$tripduration" }, n: { $sum: 1 } } }
]).toArray());

print("=== Q22 — $match en premier : plan A (match->group) ===");
printjson(db.trips.explain("executionStats").aggregate([
  { $match: { usertype: "Subscriber" } },
  { $group: { _id: "$start station id", n: { $sum: 1 } } }
]));

print("=== Q22 — $match en premier : plan B (group->match) ===");
printjson(db.trips.explain("executionStats").aggregate([
  { $group: { _id: { s: "$start station id", u: "$usertype" }, n: { $sum: 1 } } },
  { $match: { "_id.u": "Subscriber" } }
]));

print("=== Q23 — limite de l'optimiseur ($group puis $match sur l'accumulateur) ===");
printjson(db.trips.explain("executionStats").aggregate([
  { $group: { _id: "$start station id", n: { $sum: 1 } } },
  { $match: { n: { $gt: 50 } } }
]));

print("=== Q24 — $merge : construire la collection stations ===");
db.trips.aggregate([
  { $group: {
      _id: "$start station id",
      nom: { $first: "$start station name" },
      position: { $first: "$start station location" },
      departs: { $sum: 1 }
  } },
  { $merge: { into: "stations", whenMatched: "replace" } }
]);
print("nb stations:", db.stations.countDocuments({}));
printjson(db.stations.find({}).sort({ departs: -1 }).limit(3).toArray());

print("=== Q26 — top 5 stations d'arrivee (lookup sur stations) ===");
printjson(db.trips.aggregate([
  { $group: { _id: "$end station id", n: { $sum: 1 } } },
  { $sort: { n: -1 } },
  { $limit: 5 },
  { $lookup: { from: "stations", localField: "_id", foreignField: "_id", as: "station" } },
  { $project: { _id: 0, stationId: "$_id", n: 1, nom: { $first: "$station.nom" } } }
]).toArray());
