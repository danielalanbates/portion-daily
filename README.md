# Portion Daily

World-class food diary + coaching. Any skill level, to their goal.

- © All rights reserved. Daniel Alan Bates. See [LICENSE.md](LICENSE.md).
- Project home: https://batesai.org/portion-daily — contact help@batesai.org
- Live: https://batesai.org/portion-daily (v0.1 + USDA data, deployed Dec 10, 2026)
- Beta: open `app/index.html` locally, or run `npx serve app` from this folder.

## What it does

| Area | Behavior |
|---|---|
| Diary | Log meals by meal slot, servings, grams; daily totals vs targets |
| Describe-your-food | Type a description; AI estimates macros, saves a per-user food |
| Coach | Conversational guidance; plans and mesocycles are hard-coded science |
| Motivations | Social, fiscal, self-actualizing tracks change nudges, not science |
| Privacy | Per-user food DB in localStorage; no account; secrets never committed |
| Data | USDA FoodData Central (CC0) via `scripts/import-usda.mjs`; Open Food Facts (ODbL) opt-in only, never bundled. See `data/SOURCES.md`. |

## Quick start

```sh
cd app && npx serve .   # beta local run
node ../tests/smoke.mjs # verify core
```

## For future AIs (Muse-remote)

Read in order: [docs/PLAN.md](docs/PLAN.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
[docs/COACHING_SCIENCE.md](docs/COACHING_SCIENCE.md), [docs/PATHWAYS.md](docs/PATHWAYS.md).
Keep this README current. Never commit `.env`, keys, or personal data.
