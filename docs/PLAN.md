# PLAN — Portion Daily

Goal: world-class food diary + coaching for any dieting skill level.

## v0.2 beta (this repo)

- [x] Diary: meal slots, any date, grams/oz/serving/cup, edit/undo, copy yesterday, favorites/recents, streak
- [x] Targets: Mifflin–St Jeor, activity, goal, macros + fiber, safety floor, metric/imperial
- [x] Search: USDA + starter + user foods, offline, ranked
- [x] Describe-your-food: multi-item, units, fractions, editable, save-as-food, optional provider refine
- [x] Safety rules: allergens, diets, kosher, histamine, banned — enforced as code (closes GAPS #1)
- [x] Coach: insights + Q&A + food suggestions, skill-level aware, medical deflection
- [x] Adaptive targets from weight trend (PATHWAYS step 2)
- [x] Progress: weight trend, calories vs target, adherence
- [x] Plan: how-targets-were-made, hand portions, mesocycle timeline, motivation tracks
- [x] Open Food Facts opt-in: search, barcode, camera scan (ODbL attributed)
- [x] PWA: manifest, icons, offline service worker; light/dark; profiles; export/import
- [x] batesai.org mount snippet in `site/`

## Non-goals (v0.2)

- Accounts, cloud sync, micronutrient lab panel
- Copying GPL tracker code (license conflict with poly non-commercial)

## Path to v1

1. Deploy decision + site mount ([DEPLOY.md](DEPLOY.md))
2. Manual QA pass on real phones (iOS Safari, Android Chrome) incl. camera scan
3. iOS share-sheet + HealthKit export, .app beta bundle
4. Public release tag when smoke + manual pass are green
