#!/bin/sh
# Phase 9: one-shot helper run by the "mongo-setup" service.
#   keyfile  - creates the replica-set key (once) in the mongo-key volume.
#   initiate - turns the single MongoDB server into replica set "rs0" (once),
#              so multi-document transactions are available.
set -eu

case "${1:-}" in
  keyfile)
    if [ ! -s /keys/replica.key ]; then
      head -c 756 /dev/urandom | base64 | tr -d '\n' > /keys/replica.key
      echo "Created the replica-set key"
    fi
    chmod 400 /keys/replica.key
    # 999 is the "mongodb" user in the official image.
    chown 999:999 /keys/replica.key
    ;;
  initiate)
    mongosh --quiet --host mongo -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \
      --authenticationDatabase admin --eval '
        try {
          rs.status();
          print("Replica set already set up");
        } catch (error) {
          rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "mongo:27017" }] });
          print("Replica set rs0 created");
        }'
    ;;
  *)
    echo "usage: replica-set.sh keyfile|initiate" >&2
    exit 2
    ;;
esac
