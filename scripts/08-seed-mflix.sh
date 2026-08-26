#!/bin/bash
set -e

CONTAINER="mongodb_dev"
DB="sample_mflix"
TMP_HOST="/tmp/mflix-seed"

MOVIES_URL="https://raw.githubusercontent.com/neelabalan/mongodb-sample-dataset/main/sample_mflix/movies.json"
COMMENTS_URL="https://raw.githubusercontent.com/neelabalan/mongodb-sample-dataset/main/sample_mflix/comments.json"

mkdir -p "$TMP_HOST"

echo "==> Downloading movies.json..."
curl -sL "$MOVIES_URL" -o "$TMP_HOST/movies.json"

echo "==> Downloading comments.json..."
curl -sL "$COMMENTS_URL" -o "$TMP_HOST/comments.json"

echo "==> Copying files into container..."
docker cp "$TMP_HOST/movies.json" "$CONTAINER:/tmp/movies.json"
docker cp "$TMP_HOST/comments.json" "$CONTAINER:/tmp/comments.json"

echo "==> Importing movies..."
docker exec "$CONTAINER" mongoimport \
  --username=admin --password=admin --authenticationDatabase=admin \
  --db="$DB" --collection=movies \
  --file=/tmp/movies.json --drop

echo "==> Importing comments..."
docker exec "$CONTAINER" mongoimport \
  --username=admin --password=admin --authenticationDatabase=admin \
  --db="$DB" --collection=comments \
  --file=/tmp/comments.json --drop

echo "==> Creating indexes..."
docker exec -i "$CONTAINER" mongosh -u admin -p admin --authenticationDatabase admin "$DB" --quiet --eval '
db.comments.createIndex({ movie_id: 1 });
db.movies.createIndex({ title: "text", plot: "text" });
print("movies:", db.movies.countDocuments());
print("comments:", db.comments.countDocuments());
'

echo "==> Cleaning up..."
docker exec "$CONTAINER" rm -f /tmp/movies.json /tmp/comments.json
rm -rf "$TMP_HOST"

echo "==> sample_mflix seed complete."
