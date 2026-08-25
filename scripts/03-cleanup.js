db = db.getSiblingDB("app_db");

// Q25 — remove
db.restaurants.deleteMany({ borough: "Missing" });
