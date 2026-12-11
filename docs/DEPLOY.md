# Deploy — batesai.org/portion-daily

## Facts (checked Dec 11, 2026)

| What | State |
|---|---|
| `batesai.org/portion-daily/` | Serves **v0.1**: `index.html`, `core.js`, `foods.json` are byte-identical to `main` before v0.2 |
| `batesai.org/portion-daily/manifest.webmanifest`, `sw.js` | 404 (v0.1 has no PWA) |
| `batesai.org/api/portion/health` | 200, `version 2.1.0` (Worker still running). The v0.1 page doesn't call it. v0.2 doesn't call it either. |
| Website repo | Not attached to this session (`batesai-website` wasn't in the repo list) |

## Decision

**v0.2 replaces the v0.1 page.** Side by side (screenshots in the Dec 11 session):
- v0.1 is an unstyled form, has no allergy/diet rules, no PWA, and its food selector overflows on phones.
- v0.2 has the full design, the safety rules, offline use, and it reads v0.1 data (see migration below).

## Migration (already in v0.2)

v0.1 data lives on the same origin under the same keys: `pd.<name>.day.*`, `pd.<name>.userFoods`, `pd.<name>.start`, `pd.<name>.offOptIn`.
- Legacy diary entries have no id: v0.2 assigns `legacy-<date>-<index>` on read, so they edit and delete normally (tested in `tests/engine.mjs`).
- The Open Food Facts opt-in (`"1"`) carries over.
- v0.1 never stored the profile, so the user re-enters it once in onboarding. Targets and the mesocycle start date are kept.

## Steps (need the website repo attached and approval)

1. Attach `batesai-website` with push access (not yet done).
2. Replace `public/portion-daily/` with this repo's `app/` (the whole folder, including `foods-usda.json`, `sw.js`, `assets/`, `manifest.webmanifest`). Don't change other paths.
3. Replace `src/pages/portion-daily.astro` with `site/portion-daily.astro`. Check the layout import path first.
4. Open a PR in the website repo. Don't merge without approval.
5. Check on iPhone Safari and Android Chrome: onboarding, add food, a blocked allergen, Describe, install to home screen, reload in airplane mode.
6. Leave `/api/portion/*` running for now. Retire it separately once nothing uses it.

## Rollback

Revert the website PR. The v0.1 files are in `main` history (`git show main:app/index.html`).
