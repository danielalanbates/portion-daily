# ARCHITECTURE — Portion Daily v0.2

No build step: static files, native ES modules. Engine modules have **no DOM access** and are unit-tested in Node.

```
app/index.html        shell: nav rail / tab bar, sheet <dialog>, toast
app/styles.css        design system (tokens, light/dark, components)
app/app.js            UI: views (Today, Coach, Progress, Plan, You), add-food sheet, onboarding, events
app/core.js           targets, nutrients, describe-your-food estimator, mesocycles, adherence, dates
app/search.js         token search + ranking (curated/user foods beat long USDA names)
app/rules.js          safety layer: allergens, diets, kosher, histamine, banned list → evaluate()
app/trend.js          weight smoothing, weekly rate, adaptive-target (stall rule) suggestions
app/coach.js          insights + Q&A + food suggestions (all numbers from core/trend)
app/store.js          localStorage store per profile, export/import, profile registry
app/charts.js         dependency-free SVG charts
app/sw.js             service worker (offline shell, same-origin only)
app/manifest.webmanifest, app/assets/   PWA manifest, logo + icons
app/foods.json        curated starter foods (original values; fiber, serving sizes, cup weights)
app/foods-usda.json   USDA FoodData Central import (generated, see data/SOURCES.md)
scripts/import-usda.mjs  FDC (CC0) import; OFF is opt-in only, never bundled
tests/                smoke.mjs (v0.1 contract), rules.mjs (safety), engine.mjs (search/trend/store/coach)
```

## Data model (localStorage, per profile `pd.<name>.*`)

| Key | Content |
|---|---|
| `profile` | sex, age, kg, cm, units, activity, goal, skill, motive, kcalAdjust, rules{allergens,diet,kosher,histamine,banned} |
| `day.YYYY-MM-DD` | entries `{id, meal, foodId, name, grams, kcal, protein, carbs, fat, fiber, per100, tags, warn}` |
| `userFoods` | custom + saved-estimate foods (`source:"user"`) |
| `weights` | `[{date, kg}]` |
| `favorites`, `recent` | food ids / usage counts |
| `settings` | theme, offOptIn, providerUrl |
| `start` | mesocycle start (ISO) |
| `pd.users`, `pd.activeUser` | profile registry (global) |

Profiles never merge. Dates are local calendar days.

## Safety design

- `rules.evaluate(food, rules, mealTags)` → `{blocked, reasons[]}` is the single gate. It is called by search results, the portion sheet, Describe (text **and** each item), Online results and coach suggestions.
- `severity: "block"` cannot be added (button disabled). `"warn"` (kosher meat+dairy) asks via “Add anyway”.
- Tags come from name + ingredients + categories (+ tags set by hand on custom foods). Conservative by design (e.g. “gluten-free pasta” still flags wheat).

## Network

Default: none. Opt-in only: Open Food Facts (search/barcode; ODbL attribution shown) and a user-supplied AI-provider URL (receives describe text only; no keys stored in the app).
