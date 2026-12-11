# PATHWAYS — for future AIs continuing this work

1. Data: Done — `scripts/import-usda.mjs` (FDC CC0) with source table +
   citation in `data/SOURCES.md`; OFF behind opt-in flag with ODbL
   attribution screen. No OFF data ships by default. (PR #1)
2. Targets: Done (v0.2) — `app/trend.js` weight-trend adapter implements the
   `docs/COACHING_SCIENCE.md` stall rule; user accepts each ±10% step.
3. Describe-food: Done (v0.2, optional) — provider refine via a user-set
   HTTPS URL (Settings → Optional AI provider). The app never stores keys;
   put any key behind your own endpoint. Heuristic stays the fallback.
4. Site: copy `site/portion-daily.astro` into batesai-website
   `src/pages/portion-daily.astro` and publish `app/` — see `docs/DEPLOY.md`.
   Decision still needed: replace the Dec 4 MVP or run side by side.
5. Native: iOS share-sheet read-only first; HealthKit export second.
   (Not started. A local `.app` beta wrapper is the user's preferred beta format.)
6. Release: tag `v1.0.0` only after smoke + full manual pass; keep prior
   builds in `archive/`, one current live version.

## Good next steps (small, PR-sized)

- Fiber for USDA foods: extend `scripts/import-usda.mjs` to include fiber (nutrient 1079) and regenerate `app/foods-usda.json` (currently starter foods report fiber; most USDA entries show 0).
- Recipes / saved meals (a user food made of several foods).
- Weekly email-free review export (PDF / print stylesheet exists).
- Barcode scan fallback for browsers without `BarcodeDetector` (bundle a small decoder; respect license).
- Port any Dec 4 MVP features not covered here (PWA sync via Worker + D1 is intentionally *not* ported: v0.2 is local-first).

Muse-remote: this repo is self-contained (no build). Read README + docs,
edit `app/`, run `npm test` once, commit, open a PR.
