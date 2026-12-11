# Known gaps — Portion Daily

Last updated Dec 11, 2026 (v0.2). Gaps, not bugs to fix silently — Daniel decides.

| # | Gap | Status |
|---|---|---|
| 1 | No allergy / histamine / kosher / banned-food enforcement | **Closed in v0.2** — `app/rules.js`, enforced everywhere food can enter the diary; tests in `tests/rules.mjs`. Keyword-based, not a medical guarantee. |
| 2 | Live site serves the Dec 4 MVP, not this repo | **Open (deploy decision)** — v0.2 is ready; see [DEPLOY.md](DEPLOY.md). Dec 4 MVP is Worker + D1 sync + OFF search + barcode + PWA. v0.2 covers search, barcode, PWA and rules locally; it deliberately has no server sync. |
| 3 | ARCHITECTURE.md named a file that doesn't exist | **Closed** — rewritten for v0.2. |
| 4 | USDA data generated, in review | **Closed** — merged (PR #1). |
| 5 | USDA foods carry no fiber value | Open — extend the import script (nutrient 1079). Starter foods do have fiber. |
| 6 | Allergen tagging is keyword-based | Known limitation — labels can be wrong or incomplete; custom foods can be tagged by hand. |
| 7 | Drive branch refs `portion-daily-v2` / `portion-daily-gate-hardening` (Dec 9) point to commits that aren't on GitHub | Open — if that work exists on Daniel's Mac, push it to a branch so it can be reviewed against v0.2. |
| 8 | Camera barcode scan needs `BarcodeDetector` (Chromium / Android); iOS Safari falls back to typing the number | Open |
| 9 | No cloud sync / multi-device | By design for v0.2 (privacy). Use Export/Import JSON. |
