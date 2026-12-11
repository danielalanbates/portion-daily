# Deploy — batesai.org/portion-daily

`app/` is a static site (no build). Two ways to ship it; both need Daniel's go-ahead because the live page currently serves the Dec 4 MVP.

## A. Replace the MVP (recommended)

1. In `batesai-website`, copy this repo's `app/` to `public/portion-daily/app/` (the whole folder, incl. `foods-usda.json`, `sw.js`, `assets/`).
2. Copy `site/portion-daily.astro` to `src/pages/portion-daily.astro` (adjust the layout import path to your site's layout).
3. The service worker scope is `./` of wherever `app/index.html` is served, so it won't touch the rest of batesai.org.
4. Retire the Dec 4 Worker routes (`/api/portion/*`) when ready; v0.2 makes no calls to them.

## B. Side by side

Publish `app/` at `/portion-daily/beta/` and keep the MVP at `/portion-daily`. Change the link in the Astro page.

## Checks before announcing

- Open `/portion-daily/app/` on iPhone Safari + Android Chrome: onboarding, add food, blocked allergen, Describe, install to home screen, airplane-mode reload.
- `npm test` is green.
- Update README status line and `docs/GAPS.md` #2.
