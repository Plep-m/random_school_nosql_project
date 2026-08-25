db = db.getSiblingDB("app_db");

// Q20 — CREATE
db.restaurants.insertOne({
  name: "Chez PM",
  borough: "Montpellier",
  cuisine: "French",
  restaurant_id: "99999999",
  address: { coord: [3.8767, 43.6108] },
  grades: [{ grade: "A", score: 7, date: new Date() }]
});

// Q21 — UPDATE ciblé
db.restaurants.updateOne(
  { restaurant_id: "30075445" },
  { $push: { grades: { grade: "A", score: 3, date: new Date() } } }
);

// Q22 — UPDATE de masse
db.restaurants.updateMany(
  { "grades.score": { $gt: 50 } },
  { $set: { risque: "eleve" } }
);
