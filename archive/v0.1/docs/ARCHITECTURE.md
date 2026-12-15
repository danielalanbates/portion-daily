# ARCHITECTURE — Portion Daily v0.1

```
app/index.html   simple GUI, no build step
app/core.js      diary store + estimator + coach + mesocycles + motives
app/foods.json   starter generic foods (original values)
app/foods-usda.json  USDA FoodData Central import (generated, see data/SOURCES.md)
scripts/import-usda.mjs  FDC (CC0) import; OFF is opt-in only, never bundled
data/SOURCES.md  import provenance + citation
site/            Astro snippet to mount at batesai.org/portion-daily
tests/smoke.mjs  node checks: targets, estimator, isolation, mesocycle
```

## Data model

| Entity | Key | Notes |
|---|---|---|
| Profile | `pd.profile` | age, sex, cm, kg, activity, goal, motive |
| Day entry | `pd.day.YYYY-MM-DD` | items: {foodId, grams, meal} |
| User foods | `pd.foods.<user>` | describe-your-food outputs, per-user only |
| Mesocycle | derived | goal + start date + adherence → phase + week |

No server. Per-user isolation = localStorage namespace per profile name.
Provider AI (Groq/OpenRouter/Antigravity) is an optional refinement hook;
the offline heuristic is the source of truth and always works.
