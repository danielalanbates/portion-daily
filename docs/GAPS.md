# Known gaps — Portion Daily v0.1

Recorded Dec 10, 2026. Gaps, not bugs to fix silently — Daniel decides.

## 1. No allergy / histamine / kosher / banned-food enforcement (open)

- v0.1 has no allergy, histamine, kosher, or banned-food logic anywhere.
  Verified Dec 10, 2026 by reading `app/core.js`, `app/index.html`, and
  `app/foods.json`: no food carries an allergy/histamine/kosher tag, nothing
  filters or blocks a food, and the starter list includes peanut butter,
  egg, milk, wheat bread, and salmon with no flags at all.
- The Dec 4, 2026 scope required this as code (a banned food cannot be
  planned or logged). The Dec 4 MVP that still serves
  https://batesai.org/portion-daily has a rule engine; this repo's v0.1
  does not.
- Decision needed: port/adapt the Dec 4 rule engine, or design a new rule
  layer for this codebase (food tags + a block check in the diary add path
  and in `estimateDescribe`).

## 2. Live site serves the Dec 4 MVP, not this repo's v0.1 (open)

- https://batesai.org/portion-daily still serves the Dec 4 build (Worker +
  D1, Open Food Facts search, barcode, allergy rules, PWA). This repo's
  v0.1 has never been deployed live. PATHWAYS step 4 only covers copying
  the mount snippet — a deploy decision is still needed.

## 3. ARCHITECTURE.md names a file that does not exist (minor)

- `docs/ARCHITECTURE.md` says the app logic lives in `app/app.js`; the
  actual file is `app/core.js`. Fix when docs are next touched.

## 4. USDA import script added, data file generated and in review (in progress)

- PATHWAYS step 1 adds `scripts/import-usda.mjs`. The generated
  `app/foods-usda.json` (7,928 foods: Foundation 2026-10-29 + SR Legacy
  2018-04) is included in the step-1 PR for review, with provenance in
  `data/SOURCES.md`. It is not yet merged or live.
