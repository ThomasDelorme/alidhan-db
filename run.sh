#!/bin/sh
# Runs a command in Node 24 through Docker, for machines without Node: ./run.sh npm test
# Port 8787 is published for `npx wrangler dev --ip 0.0.0.0`.
# Sans CLOUDFLARE_API_TOKEN, le prend dans le trousseau macOS (service alidhan-cloudflare-token), s'il y est.
[ -z "$CLOUDFLARE_API_TOKEN" ] && command -v security >/dev/null && CLOUDFLARE_API_TOKEN=$(security find-generic-password -s alidhan-cloudflare-token -w 2>/dev/null) && export CLOUDFLARE_API_TOKEN
exec docker run --rm -i $( [ -t 0 ] && echo -t ) -e WRANGLER_SEND_METRICS=false -e CLOUDFLARE_API_TOKEN -v "$PWD":/w -w /w -p 8787:8787 -v alidhan-db-wrangler:/root/.config/.wrangler node:24 "$@"
