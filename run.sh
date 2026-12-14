#!/bin/sh
# Runs a command in Node 24 through Docker, for machines without Node: ./run.sh npm test
# Port 8787 is published for `npx wrangler dev --ip 0.0.0.0`.
exec docker run --rm -i $( [ -t 0 ] && echo -t ) -e WRANGLER_SEND_METRICS=false -e CLOUDFLARE_API_TOKEN -v "$PWD":/w -w /w -p 8787:8787 -v alidhan-db-wrangler:/root/.config/.wrangler node:24 "$@"
