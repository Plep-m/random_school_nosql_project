#!/usr/bin/env python3
"""Inserts one document per second into census.heartbeat and journals every attempt.

Usage: python writer.py "<mongodb-uri>" [max_seconds] [w]
"""
import sys
import time
from datetime import datetime, timezone

from pymongo import MongoClient, WriteConcern
from pymongo.errors import PyMongoError

uri = sys.argv[1] if len(sys.argv) > 1 else "mongodb://mongo1:27021,mongo2:27022,mongo3:27023/?replicaSet=rs0"
max_seconds = int(sys.argv[2]) if len(sys.argv) > 2 else 60
w = sys.argv[3] if len(sys.argv) > 3 else 1
w = int(w) if str(w).isdigit() else w

client = MongoClient(uri, serverSelectionTimeoutMS=5000)
col = client["census"]["heartbeat"].with_options(write_concern=WriteConcern(w=w, wtimeout=4000))

ok = 0
ko = 0
n = 0
start = time.monotonic()

print(f"==> writer.py started against {uri}")

while time.monotonic() - start < max_seconds:
    n += 1
    ts = datetime.now(timezone.utc)
    try:
        primary = client.primary
        primary_str = f"{primary[0]}:{primary[1]}" if primary else "None"
    except PyMongoError:
        primary_str = "unknown"

    try:
        col.insert_one({"n": n, "ts": ts})
        ok += 1
        print(f"{ts.isoformat()} | n={n:04d} | primary={primary_str} | OK")
    except PyMongoError as exc:
        ko += 1
        print(f"{ts.isoformat()} | n={n:04d} | primary={primary_str} | FAIL | {exc.__class__.__name__}: {exc}")

    time.sleep(1)

print(f"==> done. attempted={n} ok={ok} ko={ko} (script-side count)")
print(f"==> real count in collection: {col.count_documents({})}")
