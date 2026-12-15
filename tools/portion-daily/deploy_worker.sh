#!/bin/bash
# Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
# https://batesai.org · help@batesai.org
#
# Portion Daily — deploy the API Worker together with the brand-food index.
#
#   tools/portion-daily/deploy_worker.sh            deploy, then check the live site
#   tools/portion-daily/deploy_worker.sh --check    only check the live site
#
# The Worker serves workers/portion-daily/brand-assets/ as static files. That
# folder is built on this machine and is not in git, so a plain
# "wrangler deploy" from a fresh checkout would publish a Worker with no index
# (brand search and label barcodes would quietly stop). This script refuses to
# deploy unless the index is there and whole. To build it:
#
#   tools/portion-daily/fetch_usda.sh <folder> --branded
#   node tools/portion-daily/build_branded.mjs <folder>
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
worker="$here/../../workers/portion-daily"
assets="$worker/brand-assets"
live="https://batesai.org/api/portion"

[ "${1:-}" = "--check" ] || [ -f "$worker/wrangler.toml" ] || { echo "No API Worker in this checkout (the public mirror leaves it out). Use --check to check the live site."; exit 1; }

check() {
  echo "health:  $(curl -fsS -m 20 "$live/health")"
  meta="$(curl -fsS -m 20 --compressed "$live/brands/v1/meta.json")" || { echo "FAILED: the brand index does not answer"; exit 1; }
  echo "index:   $(printf '%s' "$meta" | python3 -c 'import json,sys; m=json.load(sys.stdin); print(m["count"], "products,", m["release"], "release, built", m["built"])')"
  first="$(curl -fsS -m 20 --compressed "$live/brands/v1/i/0.json" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)))')"
  echo "shard 0: $first products"
  none="$(curl -s -m 20 -w ' %{http_code}' "$live/brands/v1/p/zzz.json")"
  echo "a word list that does not exist answers: $none (expected {} 200)"
  [ "$none" = "{} 200" ] || exit 1
  code="$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$live/brands/v1/i/99999999.json")"
  echo "a product file that does not exist answers: $code (expected 404)"
  [ "$code" = "404" ] || exit 1
}

if [ "${1:-}" = "--check" ]; then check; exit 0; fi

meta="$assets/api/portion/brands/v1/meta.json"
if [ ! -s "$meta" ]; then
  echo "No brand index at $assets"
  echo "Build it first (see the top of this script). Not deploying."
  exit 1
fi
want="$(python3 -c 'import json,sys; m=json.load(open(sys.argv[1])); print(len(m["bounds"]))' "$meta")"
have="$(find "$assets/api/portion/brands/v1/i" -name '*.json' | wc -l | tr -d ' ')"
total="$(find "$assets" -type f | wc -l | tr -d ' ')"
if [ "$want" != "$have" ]; then echo "The index is incomplete: $have of $want product files. Rebuild it. Not deploying."; exit 1; fi
if [ "$total" -gt 20000 ]; then echo "$total files: over the 20,000-file limit of a free Worker. Not deploying."; exit 1; fi
[ -s "$assets/_headers" ] || { echo "No _headers file in $assets. Rebuild the index. Not deploying."; exit 1; }
echo "brand index: $have product files, $total files in all"

cd "$worker"
npx wrangler deploy
echo
sleep 5
check
