#!/bin/bash
set -e

mongod --replSet rs0 --port 27018 --bind_ip_all &
MONGOD_PID=$!

until mongosh --port 27018 --quiet --eval 'db.runCommand({ ping: 1 })' >/dev/null 2>&1; do
  sleep 1
done

mongosh --port 27018 --quiet --eval '
  try {
    rs.status();
    print("replica set rs0 deja initialise");
  } catch (e) {
    print("initialisation du replica set rs0...");
    rs.initiate({ _id: "rs0", members: [ { _id: 0, host: "localhost:27018" } ] });
  }
'

wait "$MONGOD_PID"
