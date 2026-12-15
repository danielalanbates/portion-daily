#!/usr/bin/env bash
# Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
# Portion Daily — bring the public mirror (danielalanbates/portion-daily) up to
# date with this repository. Copies the app, its docs, unit tests and tools into
# a checkout of the mirror, and leaves out what needs the API Worker or the site.
# It copies and nothing else: review the diff, run the tests there, then open a
# pull request on the mirror yourself.
#
#   tools/portion-daily/make_public_mirror.sh /path/to/portion-daily-checkout
set -euo pipefail

SRC="$(cd "$(dirname "$0")/../.." && pwd)"
DST="${1:?usage: make_public_mirror.sh <checkout of danielalanbates/portion-daily>}"
[ -f "$DST/LICENSE.md" ] || { echo "not a checkout of the mirror: $DST" >&2; exit 1; }

# Tests that import the Worker or read the site's own config.
SKIP_TESTS="describe.test.mjs photo.test.mjs quick-estimate.test.mjs site-config.test.mjs worker-foods.test.mjs worker-social-coach.test.mjs worker-checked.test.mjs"
# Tools that only work against the Portion Daily server with its reviewer token.
SKIP_TOOLS="review_foods.mjs export_open_foods.mjs"

for part in public docs tests tools; do
  rm -rf "$DST/$part/portion-daily"
  mkdir -p "$DST/$part"
  cp -R "$SRC/$part/portion-daily" "$DST/$part/portion-daily"
done
for t in $SKIP_TESTS; do rm -f "$DST/tests/portion-daily/$t"; done
for t in $SKIP_TOOLS; do rm -f "$DST/tools/portion-daily/$t"; done
find "$DST/public" "$DST/docs" "$DST/tests" "$DST/tools" \( -name .DS_Store -o -name '*.pyc' \) -delete
find "$DST/tests" "$DST/tools" -name __pycache__ -type d -prune -exec rm -rf {} +

# The docs are published as they are: stop if a name slipped in outside a copyright line.
if grep -rn "Daniel" "$DST/docs/portion-daily" | grep -v "Copyright (c) 2026 Daniel Bates" | grep -q .; then
  echo "docs mention the owner by name; use \"the owner\" in docs/portion-daily and run again:" >&2
  grep -rn "Daniel" "$DST/docs/portion-daily" | grep -v "Copyright (c) 2026 Daniel Bates" | cut -c1-160 >&2
  exit 1
fi
echo "mirror updated in $DST"
echo "next: cd $DST && node --test tests/portion-daily/*.test.mjs, update the version in README.md, open a pull request"
