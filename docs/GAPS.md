# Known gaps — Portion Daily

Last updated Dec 11, 2026 (v0.2). Gaps, not bugs to fix silently — Daniel decides.

| # | Gap | Status |
|---|---|---|
| 1 | No allergy / histamine / kosher / banned-food enforcement | **Closed in v0.2** — `app/rules.js`, enforced everywhere food can enter the diary; tests in `tests/rules.mjs`. Keyword-based, not a medical guarantee. |
| 2 | Live site: what it serves | **Corrected Dec 11.** `batesai.org/portion-daily/` serves **v0.1** — `index.html`, `core.js` and `foods.json` are byte-identical to `main` before v0.2 (checked by download). The earlier note that it served the Dec 4 MVP was wrong. The Worker API at `batesai.org/api/portion/*` is live (`version 2.1.0`), but the page doesn't call it. **Decision: v0.2 replaces the v0.1 page.** Still open: the website repo isn't attached to this session, and the deploy needs approval. See [DEPLOY.md](DEPLOY.md). |
| 3 | ARCHITECTURE.md named a file that doesn't exist | **Closed** — rewritten for v0.2. |
| 4 | USDA data generated, in review | **Closed** — merged (PR #1). |
| 5 | USDA foods carry no fiber value | Open — extend the import script (nutrient 1079). Starter foods do have fiber. |
| 6 | Allergen tagging is keyword-based | Known limitation — labels can be wrong or incomplete; custom foods can be tagged by hand. |
| 7 | Drive branch refs `portion-daily-v2` / `portion-daily-gate-hardening` (Dec 9) point to commits that aren't on GitHub | Open — if that work exists on Daniel's Mac, push it to a branch so it can be reviewed against v0.2. |
| 8 | Camera barcode scan needs `BarcodeDetector` (Chromium / Android); iOS Safari falls back to typing the number | Open |
| 9 | No cloud sync / multi-device | By design for v0.2 (privacy). Use Export/Import JSON. |
