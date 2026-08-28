// TP Jour 4 — Partie B4 (géospatial), exécutable via : mongosh citibike < geo.js
db = db.getSiblingDB("citibike");

const TIMES_SQUARE = [-73.9855, 40.7580];

print("=== Q27 — $near sans index (doit échouer) ===");
try {
  db.trips.find({ "start station location": { $near: { $geometry: { type: "Point", coordinates: TIMES_SQUARE }, $maxDistance: 500 } } }).toArray();
  print("OK (inattendu)");
} catch (e) {
  print("codeName:", e.codeName);
  print("message:", e.message);
}

print("=== Q28 — index 2dsphere puis relance $near ===");
db.trips.createIndex({ "start station location": "2dsphere" });
const q28 = db.trips.find({ "start station location": { $near: { $geometry: { type: "Point", coordinates: TIMES_SQUARE }, $maxDistance: 500 } } }, { _id: 0, "start station name": 1 }).limit(5).toArray();
print("count total (limit 0):", db.trips.find({ "start station location": { $near: { $geometry: { type: "Point", coordinates: TIMES_SQUARE }, $maxDistance: 500 } } }).toArray().length);
printjson(q28);

print("=== Q29 — countDocuments avec $near (doit échouer) ===");
try {
  db.trips.countDocuments({ "start station location": { $near: { $geometry: { type: "Point", coordinates: TIMES_SQUARE }, $maxDistance: 500 } } });
  print("OK (inattendu)");
} catch (e) {
  print("codeName:", e.codeName);
  print("message:", e.message);
}

print("=== Q29 — remplacement par $geoWithin + $centerSphere (rayon en radians) ===");
const RADIUS_500M = 500 / 6378100;
const RADIUS_1000M = 1000 / 6378100;
print("< 500 m:", db.trips.countDocuments({ "start station location": { $geoWithin: { $centerSphere: [TIMES_SQUARE, RADIUS_500M] } } }));
print("< 1000 m:", db.trips.countDocuments({ "start station location": { $geoWithin: { $centerSphere: [TIMES_SQUARE, RADIUS_1000M] } } }));

print("=== Q30 — $geoNear sur stations (< 1 km de Times Square) ===");
db.stations.createIndex({ position: "2dsphere" });
printjson(db.stations.aggregate([
  { $geoNear: {
      near: { type: "Point", coordinates: TIMES_SQUARE },
      distanceField: "distanceMeters",
      maxDistance: 1000,
      query: {}
  } },
  { $project: { _id: 0, nom: 1, distanceMeters: { $round: ["$distanceMeters", 0] }, departs: 1 } }
]).toArray());
