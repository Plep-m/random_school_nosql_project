#!/usr/bin/env python3
"""Watches an rs0 member and prints every primary change with a relative timestamp."""
import sys
import time

from pymongo import MongoClient

host = sys.argv[1] if len(sys.argv) > 1 else "localhost:27022"

start = time.monotonic()
last_primary = None

print(f"==> watching via {host} (Ctrl+C to stop)")

while True:
    try:
        client = MongoClient(f"mongodb://{host}/", directConnection=True, serverSelectionTimeoutMS=2000)
        hello = client.admin.command("hello")
        primary = hello.get("primary")
    except Exception as exc:
        primary = f"UNREACHABLE ({exc.__class__.__name__})"
    finally:
        client.close()

    if primary != last_primary:
        elapsed = time.monotonic() - start
        print(f"[t+{elapsed:7.3f}s] primary = {primary}")
        last_primary = primary

    time.sleep(0.3)
