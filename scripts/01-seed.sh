#!/bin/bash
set -e

DATA_URL="https://raw.githubusercontent.com/mongodb/docs-assets/refs/heads/primer-dataset/primer-dataset.json"
TEMP_FILE="/tmp/restaurants.json"

echo "==> Downloading dataset..."
wget -q "$DATA_URL" -O "$TEMP_FILE"

echo "==> Setting up collection schema validation..."
mongosh -u "$MONGO_INITDB_ROOT_USERNAME" \
        -p "$MONGO_INITDB_ROOT_PASSWORD" \
        --authenticationDatabase admin <<EOF
use app_db;

db.createCollection("restaurants", {
  validator: {
    \$jsonSchema: {
      bsonType: "object",
      required: ["name", "borough", "cuisine", "restaurant_id"],
      properties: {
        name: { bsonType: "string" },
        borough: { bsonType: "string" },
        cuisine: { bsonType: "string" },
        restaurant_id: { bsonType: "string" },
        address: {
          bsonType: "object",
          properties: {
            building: { bsonType: "string" },
            street: { bsonType: "string" },
            zipcode: { bsonType: "string" },
            coord: { bsonType: "array" }
          }
        }
      }
    }
  },
  validationAction: "error",
  validationLevel: "strict"
});

db.restaurants.createIndex({ restaurant_id: 1 }, { unique: true });
EOF

echo "==> Importing dataset via mongoimport..."
mongoimport \
  --username="$MONGO_INITDB_ROOT_USERNAME" \
  --password="$MONGO_INITDB_ROOT_PASSWORD" \
  --authenticationDatabase=admin \
  --db=app_db \
  --collection=restaurants \
  --file="$TEMP_FILE" \
  --type=json

echo "==> Cleaning up temporary dataset file..."
rm -f "$TEMP_FILE"

echo "==> Import and validation complete!"