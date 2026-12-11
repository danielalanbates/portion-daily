# PATHWAYS — for future AIs continuing this work

1. Data: Done — `scripts/import-usda.mjs` (FDC CC0) with source table +
   citation in `data/SOURCES.md`; OFF behind opt-in flag with ODbL
   attribution screen. No OFF data ships by default.
   (PR branch: `pathways/step-1-usda-off-optin`)
2. Targets: weight-trend adapter (`docs/COACHING_SCIENCE.md` stall rule).
3. Describe-food: provider refine via `PD_PROVIDER_URL` env at runtime only;
   never store keys; heuristic stays fallback.
4. Site: copy `site/portion-daily.astro` into batesai-website
   `src/pages/portion-daily.astro`; keep snippet in sync.
5. Native: iOS share-sheet read-only first; HealthKit export second.
6. Release: tag `v1.0.0` only after smoke + full manual pass; keep prior
   builds in `archive/`, one current live version.

Muse-remote: this repo is self-contained (no build). Read README + docs,
edit `app/`, run `node tests/smoke.mjs`, commit, push.
