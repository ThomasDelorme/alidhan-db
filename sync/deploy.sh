#!/bin/sh
# Deploys the sync to the mini-PC, next to the alidhan-tools sync server (../alidhan-tools checked out beside
# this repo). The first time, create ~/alidhan-dbsync/.env there with DB_TOKEN=<the alidhan-sync contributor's token>.
set -eu
HOST=${ALIDHAN_HOST:-thomas@192.168.8.15}
cd "$(dirname "$0")/.."
ctx=$(mktemp -d)
trap 'rm -rf "$ctx"' EXIT
mkdir "$ctx/scripts"
cp sync/run.mjs sync/Dockerfile sync/docker-compose.yml "$ctx/"
cp ../alidhan-tools/wiki/build.mjs "$ctx/"
cp scripts/extract-alidhan-tools.ts scripts/import-alidhan-tools.ts scripts/questrows.ts "$ctx/scripts/"
COPYFILE_DISABLE=1 tar -czf - -C "$ctx" . | ssh "$HOST" 'mkdir -p ~/alidhan-dbsync && tar -xzf - -C ~/alidhan-dbsync'
ssh "$HOST" 'cd ~/alidhan-dbsync && test -f .env && docker compose up -d --build && sleep 3 && docker compose logs --tail 5'
