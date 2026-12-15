#!/bin/bash
# Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
# https://batesai.org · help@batesai.org
#
# Portion Daily — download the USDA FoodData Central bulk files (public domain)
# that the food tables are built from. No API key is needed.
#
#   tools/portion-daily/fetch_usda.sh <folder>             SR Legacy, Foundation, survey foods (about 18 MB zipped, 290 MB unzipped)
#   tools/portion-daily/fetch_usda.sh <folder> --branded   also the branded foods zip (about 200 MB; left zipped, read as a stream)
#
# Then:
#   node tools/portion-daily/build_foods.mjs --bulk <folder>
#   node tools/portion-daily/build_branded.mjs <folder>     (with --branded)
#
# Keep <folder> outside the repository: the files are large and are not committed.
# New releases: https://fdc.nal.usda.gov/download-datasets (change the dates below).
set -euo pipefail

SR_LEGACY="FoodData_Central_sr_legacy_food_json_2018-04.zip"       # final release, never changes
FOUNDATION="FoodData_Central_foundation_food_json_2026-10-29.zip"
SURVEY="FoodData_Central_survey_food_json_2024-10-31.zip"          # FNDDS 2021-2023
BRANDED="FoodData_Central_branded_food_json_2026-10-29.zip"
BASE="https://fdc.nal.usda.gov/fdc-datasets"

dir="${1:?usage: fetch_usda.sh <folder> [--branded]}"
mkdir -p "$dir"
cd "$dir"

get() {
  if [ -s "$1" ]; then echo "have $1"; return; fi
  echo "downloading $1"
  curl -fsSL --retry 2 -A "portion-daily food table build" -o "$1.part" "$BASE/$1"
  mv "$1.part" "$1"
}

for f in "$SR_LEGACY" "$FOUNDATION" "$SURVEY"; do
  get "$f"
  unzip -o -q "$f"
done
if [ "${2:-}" = "--branded" ]; then get "$BRANDED"; fi
echo "done: $dir"
