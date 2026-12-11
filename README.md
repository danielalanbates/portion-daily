# Portion Daily

World-class food diary + coaching. Any skill level, to their goal. Private by design: no account, no server, your data stays in your browser.

- © All rights reserved. Daniel Alan Bates. See [LICENSE.md](LICENSE.md).
- Project home: https://batesai.org/portion-daily — contact help@batesai.org
- Status: **v0.2 beta** (this repo). Not tagged as a release yet — see [docs/PATHWAYS.md](docs/PATHWAYS.md).
- Deployment: https://batesai.org/portion-daily currently serves **v0.1** (byte-identical to `main` before v0.2). Decision: **v0.2 replaces it** once the site repo is attached and the deploy is approved — see [docs/DEPLOY.md](docs/DEPLOY.md).

## What it does

| Area | Behavior |
|---|---|
| Diary | Four meal slots, any day, grams / oz / servings / cups, edit + undo delete, copy yesterday, favorites + recents, streaks |
| Targets | Mifflin–St Jeor + activity + goal; macros + fiber; safety floor; metric or imperial |
| Search | Fast offline token search over ~8k USDA foods + curated starter foods + your own foods |
| Describe-your-food | “2 eggs, 2 slices of bread and a banana” → itemized, editable estimate; save as your own food; optional AI-provider refine (opt-in, URL only, no keys) |
| Safety rules | Allergens, vegan / vegetarian / pescatarian, kosher, low-histamine, banned list — **blocked foods cannot be logged or suggested** (keyword check; read labels, not medical advice) |
| Coach | Rule-based insights + Q&A over your real data; skill-level aware (beginner hand portions → advanced adherence scoring); never invents numbers |
| Adaptive targets | Weight trend (EMA + regression) → stall rule: suggests ±10% kcal, you accept or ignore |
| Progress | Weight trend chart, 14-day calorie chart vs target, adherence, streak |
| Plan | Targets “how made”, hand-portion guide, 8-week cut + 2-week break mesocycle timeline, motivation tracks (social / fiscal / self) |
| Online (opt-in) | Open Food Facts search, barcode lookup and camera scan (ODbL attributed, never bundled) |
| Privacy | Local storage per profile, export/import JSON, delete anytime; installable offline PWA |
| Design | Responsive (rail on desktop, tab bar on phone), light/dark, accessible (labels, focus, reduced motion) |

## Quick start

```sh
npm start          # = npx serve app   (any static server works; no build step)
npm test           # node tests/*.mjs  (run once; not a watch loop)
```

Open the served URL. Onboarding takes ~30 seconds.

## For future AIs (Muse-remote)

Read in order: [docs/PLAN.md](docs/PLAN.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
[docs/COACHING_SCIENCE.md](docs/COACHING_SCIENCE.md), [docs/PATHWAYS.md](docs/PATHWAYS.md), [docs/GAPS.md](docs/GAPS.md).
Keep this README current. Never commit `.env`, keys, or personal data. Open a PR for each piece of work.
