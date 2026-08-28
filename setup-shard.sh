#!/usr/bin/env bash
set -e

echo "==> 1/5 starting containers"
docker compose -f docker-compose.shard.yml up -d
sleep 15

echo "==> 2/5 initiating config server replica set (cfgRS)"
docker exec cfg1 mongosh --quiet --eval "rs.initiate({_id:'cfgRS',configsvr:true,members:[{_id:0,host:'cfg1:27017'}]})"

echo "==> 3/5 initiating shard replica sets (shardA, shardB)"
docker exec shardA mongosh --quiet --eval "rs.initiate({_id:'shardA',members:[{_id:0,host:'shardA:27017'}]})"
docker exec shardB mongosh --quiet --eval "rs.initiate({_id:'shardB',members:[{_id:0,host:'shardB:27017'}]})"
sleep 15

echo "==> 4/5 registering shards with the router (mongos)"
docker exec mongos mongosh --quiet --eval "sh.addShard('shardA/shardA:27017'); sh.addShard('shardB/shardB:27017')"

echo "==> 5/5 reducing chunk size to 1 MB (lab only)"
docker exec mongos mongosh --quiet config --eval "db.settings.updateOne({_id:'chunksize'},{\$set:{value:1}},{upsert:true})"

echo "==> done. sh.status() below:"
docker exec mongos mongosh --quiet --eval "sh.status()"
