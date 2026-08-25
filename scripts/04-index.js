db = db.getSiblingDB("app_db");

// B1 — index simple sur cuisine
db.restaurants.createIndex({ cuisine: 1 });

// B2 — index géospatial sur address.coord
db.restaurants.createIndex({ "address.coord": "2dsphere" });
