#!/usr/bin/env bash
set -e

until mongosh --host mongo1 --port 27021 --eval "db.adminCommand({ping: 1})" > /dev/null 2>&1; do
  echo "waiting for mongo1..."
  sleep 2
done

mongosh --host mongo1 --port 27021 --eval '
  try {
    rs.status();
    print("replica set already initiated");
  } catch (e) {
    rs.initiate({
      _id: "rs0",
      members: [
        { _id: 0, host: "mongo1:27021" },
        { _id: 1, host: "mongo2:27022" },
        { _id: 2, host: "mongo3:27023" }
      ]
    });
    print("replica set initiated");
  }
'
