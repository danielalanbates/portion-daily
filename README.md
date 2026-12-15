# Portion Daily

A free food diary with a coach, for any level of experience: from one habit a day to full macro tracking.

- **Use it:** https://batesai.org/portion-daily (installs to a phone's home screen from the browser)
- **Version:** 2.5.0 (see [Releases](../../releases))
- **Contact:** help@batesai.org · https://batesai.org
- © 2026 Daniel Bates / Bates LLC. All rights reserved. See [LICENSE.md](LICENSE.md): non-commercial use allowed; commercial use needs a license and carries a 10% revenue share.

## What it does

| Area | What you get |
|---|---|
| Diary | Search, barcode, "describe what you ate", photo, quick add, recipes, saved meals, copy a meal or a whole day, a note on each day |
| Foods | 12,887 common foods and restaurant dishes with household portions (USDA); 409,551 brand-name products from the manufacturers' labels (USDA Branded Foods), by name or barcode; other packaged foods from Open Food Facts |
| Verified foods | A check after a food's name means its numbers are verified: USDA's data from the start, any other food only after its numbers were compared with the product's label. Unverified foods say so, and a packaged food can be sent to be checked, with a photo of its label. Nobody else sees a submitted food until it passes (rules Q1–Q8 in `docs/portion-daily/SCIENCE.md`) |
| Tracking levels | Habits only, hand portions, calories and protein, full macros, vitamins and minerals. Switch at any time |
| Plan | Targets from your own weight trend and food log; phases (baseline, loss, maintenance, gain) with breaks; a weekly review that changes one thing at a time |
| Check-ins | Weigh-ins are optional. So are a waist by tape, a measured body fat and an experimental photo check-in that works from marks you place yourself: the photos never leave the device and no model looks at them. None of these sets a target |
| Your week | Even days, higher days or refeed days; a holiday at maintenance for set dates |
| Coach | A small on-device language model reads the message; every number and every piece of advice comes from written rules tied to published research |
| What keeps you going | Your own reasons, a partner or small team, a pledge you keep yourself |
| Reports | Weight trend, consistency, a nutrition report for the last 7 or 30 days |
| Safety | A health check before any deficit, calorie floors, no numbers where numbers could harm, fixed texts for emergencies |
| Privacy | The diary stays on the device unless you sign in. No ads, no analytics |

## Run it

```bash
node tools/portion-daily/serve.mjs 8788        # then open http://127.0.0.1:8788/portion-daily/
node --test tests/portion-daily/*.test.mjs     # unit tests
python3 tests/portion-daily/browser_check.py http://127.0.0.1:8788/portion-daily/   # browser check (Playwright + Chrome)
```

No build step and no framework: plain ES modules under `public/portion-daily/`.
Without the API (not in this repository), food search uses the built-in table of common foods; barcode, photo, the coach's cloud voice and accounts are off.

## Where to read

| File | What it holds |
|---|---|
| [docs/portion-daily/ARCHITECTURE.md](docs/portion-daily/ARCHITECTURE.md) | Rules of the code base, modules, state, commands |
| [docs/portion-daily/SCIENCE.md](docs/portion-daily/SCIENCE.md) | Every rule the engine applies, with its evidence grade and sources |
| [docs/portion-daily/ROADMAP.md](docs/portion-daily/ROADMAP.md) | Release log, what is next, paths not taken and why |
| [docs/portion-daily/PRIVACY.md](docs/portion-daily/PRIVACY.md) · [NOTICE.md](docs/portion-daily/NOTICE.md) | Privacy and third-party data notices |

## For whoever continues this (people and AI agents)

1. Read ARCHITECTURE.md first: it has the non-negotiable rules (the safety engine runs first; every number comes from `js/engine/`; every health statement traces to SCIENCE.md).
2. After any change under `public/portion-daily/`, run `node tools/portion-daily/build_precache.mjs`. After editing the coach's corpus, run `node tools/portion-daily/train_nlu.mjs --dim 2048` and commit the model with it.
3. This repository is a mirror made at each release. The API Worker, the site and the deployment are kept in the site's private repository; tests that need them are left out here.
4. Never commit keys, `.env` files or anyone's personal data.

## Older versions

`archive/v0.1/` holds the first beta (December 2026) as it was.
