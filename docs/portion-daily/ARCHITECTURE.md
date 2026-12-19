# Portion Daily — architecture contract (v2)

Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
For any agent or person changing Portion Daily. Read this first, then
`SCIENCE.md` (the evidence the engine hard-codes) and `ROADMAP.md`.

## Owner's goal (2026-12-04)

- A top-tier food diary and coaching app at https://batesai.org/portion-daily.
- Takes a person of **any dieting skill level** to their goal.
- **Extremely customizable**, with every function of a standard food diary.
- **Simple GUI.**
- Works on **different motivations**: social, fiscal, self-actualizing.
- The coach is **conversational and variable** (a small trained AI at its
  heart), but coaching, plans and mesocycles are **hard code based on the
  latest science**.

## Non-negotiable rules

| Area | Rule |
|---|---|
| Numbers | Every number the user sees comes from `js/engine/` (pure code citing `SCIENCE.md` rule ids). The AI layer phrases and converses; it never invents a target, a plan or a food value |
| Safety | `engine/safety.js` runs before any target is shown. A blocked user gets maintenance guidance and a referral, never a deficit |
| Privacy | Local-first. No analytics, no ads. Signing in with the shared BatesAI account, cloud backup and community are each **opt-in**. The coach's cloud voice is **on by default** (since Dec 2026, the owner's call) with a plain notice and an off switch in More → Coach; it is never used under the safety gate (`allow.cloudAI`) |
| Money | No real money moves through the app. Stakes are pledges the user settles themselves |
| Community | Preset reactions only (no free-text messages), consistency scores only (never weight or weight loss) |
| Code | No framework, no client build step, ES modules, no inline script or style, no `innerHTML` with data, no `alert`/`confirm`/`prompt` |
| Units | SI inside (kg, cm, ml, g, kcal). Convert only at the edge (`engine/units.js`) |
| Dates | Local calendar days as `YYYY-MM-DD` strings from `core/dates.js`; never `toISOString()` for a day key |
| Licence | Copyright line in every new file. Data sources and their licences are listed in `NOTICE.md` |

## Where things live (repo `danielalanbates/website`)

> A public mirror, `danielalanbates/portion-daily`, holds the app, these docs, the unit tests and the tools
> at each release (same paths). The API Worker, the site Functions and the deployment are only here.
> Write these docs so they can be published as they are: say "the owner", never a name or a personal detail.

| Path | What |
|---|---|
| `public/portion-daily/` | The app, exactly as served. A merge to `main` publishes it (Cloudflare Pages Git build) |
| `workers/portion-daily/` | The API Worker (`batesai.org/api/portion/*`), D1 `portion-daily`. Deployed from the Mac with `wrangler deploy`; a merge does **not** deploy it |
| `tests/portion-daily/` | `node --test` unit tests (engine, coach, store) and the browser check |
| `tools/portion-daily/` | Build-time tools: generic food table, NLU training. Their outputs are committed |
| `docs/portion-daily/` | This file, `SCIENCE.md`, `ROADMAP.md`, `PRIVACY.md` |

## App layout

```
public/portion-daily/
  index.html  styles.css  manifest.json  sw.js  icons/
  js/main.js                 boot
  js/core/                   schema.js store.js beta.js account.js dates.js bus.js api.js fmt.js
  js/engine/                 PURE: no DOM, no storage, no network, no Date.now() without an injected `now`
     units.js energy.js trend.js safety.js targets.js phases.js review.js
     ladder.js motivation.js nutrition.js planner.js balance.js habits.js insights.js
     money.js rules.js describe.js (shared with the Worker's /parse)
  js/coach/                  brain.js templates.js nlu.js model.json chat.js
  js/data/                   foods-generic.json foods-micros.json (USDA, public domain) foods.js
                             packaged.js (Open Food Facts queries, ranking) brands.js (USDA label index: reader and format)
  js/ui/                     dom.js router.js charts.js scanner.js describe-sheet.js screens/*.js
```

- `engine/*` and `coach/{brain,templates,nlu}.js` must import nothing outside
  `engine/`, `coach/` and `core/dates.js`, so they run under `node --test`.
- Every engine function takes plain data and returns plain data. Time is an
  argument (`now` as a `Date` or a day key), never read inside.
- Every exported engine function has a JSDoc block naming the `SCIENCE.md`
  rule ids it implements, e.g. `@science E1 E3 S2`.

## State (schema version 2)

One JSON document. `core/schema.js` owns `defaultState()`, `SCHEMA_VERSION`
and `migrate(raw)` (v1 → v2 included: pounds to kg, `days[d].meals` to
`days[d].entries`, `settings` to `prefs` + a manual plan, staples to
favorites). `core/store.js` persists it in IndexedDB (`portion-daily` /
`kv` / key `state`), falling back to `localStorage['portiondaily.v2']`, and
keeps the v1 key untouched as a backup after migrating. `core/beta.js`
brings in, once per device, diaries and own foods from the v0.1 beta that ran
on 2026-12-11 (`localStorage['pd.<name>.day.YYYY-MM-DD']`,
`pd.<name>.userFoods`; whole-entry kcal and protein become per-100 g, fat and
carbs unknown so 0). Days already logged in v2 are kept; `meta.betaImportedAt`
stops a second run; the `pd.*` keys are never deleted.

Coach picks live in `ui/plan.js`. `mealIdeas(ctx, date, meal)` plans one meal
as if it were empty (planner `reserve` keeps the other open meals' share of the
day) and returns up to three different picks, cached by everything that can
change them; it returns null until the everyday-foods table has loaded.
`mealPick` draws the pick inside each empty Today meal (shown at once, nothing
stored until "Log this meal" or a swap), and `mealIdeasCard` draws three picks
at the top of the Add screen for the chosen meal. `suggestAvailable` turns
picks on in the number modes and in hand-portion mode (amounts as palms, fists,
cupped hands, thumbs via `handOf` / `handText`; a logged pick adds
`handCounts` to the day), and keeps them off in habits-only mode and wherever
`safety.allow.manualTargets` is false.

`ui/account-summary.js` draws the linked-account card (name, email, sign-in
method from `/api/portiondaily/me` → `user.method`, Sign out) at the top of
More, More → Profile and Backup and data. `main.js` reads the
`?signed_in=1` / `?error=<reason>` the shared OAuth callback
(`functions/membership.js`) adds, toasts the result once the account check has
run (`readAuthReturn`, `authReturnMessage`), and removes them from the address.

`core/account.js` is the shared BatesAI sign-in (the same accounts as every
batesai.org app). Two ways in: Google (`/api/auth/oauth/google?return_to=…`)
or a BatesAI email account (`emailAuth()` → `POST /api/auth/register` or
`/api/auth/login` with `web: true`); both end with the site-wide HttpOnly
`batesai_session` cookie. The screen `ui/screens/account.js`
(`#/account?from=setup|welcome|more&mode=create|signin`) offers both. Setup's
Start goes there when the member is signed out on batesai.org (the step
right after the questionnaire); "I already have a BatesAI account" on the
first screen and More → Backup and data open it too, and `main.js` lets a
fresh device open it before setup. Shared-auth details: email accounts store
PBKDF2-SHA256 hashes (100,000 rounds; older SHA-256 hashes upgrade at the next
sign-in), 8 failed sign-ins per email in 15 minutes lock that email
(`auth_login_failures`, a hash of the address only, made on first use or by
`migrations/0005_auth_login_failures.sql`), and when Google later signs in
with an address that has a password account, the unproven password and its
sessions are revoked before the two are joined. There is no email
verification or password reset yet. Signed out it does nothing and the app is
device-only, as before. Signed in, the whole state document syncs with the
member's account through the Pages Function
`functions/api/portiondaily/[[path]].js` (`GET me`, `GET/PUT/DELETE state`,
site D1 table `pd_state` from `migrations/0004_pd_state.sql`; last write wins
on `meta.updatedAt` inside the upsert). `decide()` holds the whole client
rule: a per-device record (`localStorage['portiondaily.account']`: email,
the account copy's time at the last sync, a dirty flag set by non-quiet store
updates) says who changed what; account unchanged → push local changes;
changed elsewhere and not here → take it; both → newer wins and the loser is
kept in IndexedDB (`account-previous`, "Put back the copy that was replaced");
first meeting → take the account copy onto a device with no diary, otherwise
ask. A document that has not finished setup is never pushed. Device-bound
parts (`meta.deviceId`, `prefs.cloudBackup`, `meta.lastBackupAt`, `social`)
stay with the device. Sync runs on load, when the tab returns or hides, and
three seconds after a change. "Erase everything" turns sync off on the device
so the account copy is not pulled straight back.

```js
{
  version: 2,
  profile: {
    name: '', sex: null,            // 'female' | 'male' | null (null = mean of both equations)
    birthYear: null, heightCm: null, bodyFatPct: null,
    activity: 'light',              // 'sedentary' | 'light' | 'moderate' | 'very' | 'athlete'
    trainingDaysPerWeek: 0, trainingHoursPerWeek: 0, trainingYears: 0, resistanceTraining: false,
    cycle: false,                   // tracks a menstrual cycle (longer comparison windows, rule B5)
    units: { weight: 'lb', height: 'in', energy: 'kcal', volume: 'floz' },
    screen: {                       // engine/safety.js input
      answeredAt: null, declined: false, under18: false, pregnant: false, breastfeeding: false,
      edHistory: false, scoff: [],  // five booleans when taken
      conditions: [],               // ids from engine/safety.js CONDITIONS
      clinicianOk: false,
      rescreenAt: null, paused: null, // paused: { since, reasons } — set when a safety monitor fires (rule D6)
    },
  },
  goal: {
    type: 'lose',                   // 'lose' | 'maintain' | 'gain' | 'recomp' | 'habits'
    startDate: null, startWeightKg: null, targetWeightKg: null,
    ratePctPerWeek: null,           // null = engine default for the goal
    why: '', identity: '', values: [],
  },
  plan: {
    mode: 'auto',                   // 'auto' = engine sets targets; 'manual' = user's numbers, guards still apply
    tdee: { kcal: null, source: 'formula', confidence: 0, updatedAt: null },
    phase: null,                    // { id, kind, startDate, plannedWeeks, reason } — kind: 'loss' | 'maintenance' | 'dietBreak' | 'gain' | 'miniCut' | 'habits'
    phaseHistory: [],
    targets: { kcal: null, proteinG: null, fatG: null, carbsG: null, fiberG: null, waterMl: null, proteinIsFloor: true },
    manualTargets: null,            // same shape, used when mode === 'manual'
    custom: { proteinPerKg: null, fatPct: null, waterMl: null }, // user choices, clamped by the engine
    cycling: { enabled: false, highDays: [], highDeltaKcal: 0 },
    reviews: [],                    // { date, trendKg, ratePctPerWeek, adherence, action, deltaKcal, reasons: [ruleIds], note }
    nextReviewDate: null,
  },
  prefs: {
    skillLevel: 1,                  // 0..3, see engine/ladder.js
    trackingMode: 'calories',       // 'habits' | 'portions' | 'calories' | 'macros' | 'advanced'
    body: { waist: false, bodyFat: false, photo: false },   // which check-ins the person chose; only a literal true switches one on
    motivation: { answeredAt: null, scores: { social: 0, fiscal: 0, self: 0, data: 0 }, primary: null, secondary: null },
    coach: { name: 'Coach', tone: 'warm', cloudAI: true, cloudAIChosen: false, checkInWeekday: 1 }, // cloudAI on by default; normalize() keeps it on until cloudAIChosen // tone: 'warm' | 'direct' | 'tough' | 'playful'
    diet: { style: 'balanced', carbPct: null, fatPct: null }, // 'balanced' | 'highProtein' | 'lowCarb' | 'keto' | 'mediterranean' | 'plantBased' | 'custom'
    meals: { names: ['Breakfast', 'Lunch', 'Snack', 'Dinner'], times: ['07:00', '12:00', '15:30', '18:00'] },
    rules: { presets: [], allergies: [], histamine: [], notKosher: [], bannedOther: [] },
    mealRules: [],                  // { meal, term }
    trackers: { water: true, fiber: true, sugar: false, satFat: false, sodium: false, alcohol: false, steps: false, hunger: true, energy: false, mood: false, sleep: false },
    ui: { theme: 'auto', accent: 'green', homeCards: ['coach', 'targets', 'habits', 'meals', 'water'], dayStartHour: 3, largeText: false },
    reminders: { meals: false, weighIn: false, review: true },
    cloudBackup: false,
  },
  foods: { custom: [], favorites: [], recipes: [], savedMeals: [] },
  days: {},                         // 'YYYY-MM-DD' -> Day
  weights: [],                      // { date, kg, waistCm?, bodyFatPct?, note? }, one per day, sorted
  body: [],                         // { date, waistCm?, bodyFatPct?, photoWhtr? }, one per day, sorted: check-ins by choice (J19, J20). Never read by the engine files that set targets
  journal: [],                      // { id, date, kind: 'reflection' | 'win' | 'lapse' | 'letter', prompt, text }
  habits: { active: [] },           // habit ids from engine/habits.js; completion lives in days[d].habits
  social: { enabled: false, handle: '', emoji: '', code: null, buddies: [], circles: [] },
  money: { currency: 'USD', trackCost: false, stakes: [], wallet: { perDay: 0, rewards: [], ledger: [] } },
  coachLog: [],                     // last 200 { t, role: 'user' | 'coach', text, intent? }
  safetyFlags: [],                  // { date, code } raised by the coach or the log (rule D6)
  lessons: { done: {} },            // unused since the Learn section was removed (Dec 13 2026); kept so old diaries load
  meta: { createdAt, updatedAt, deviceId, appVersion, migratedFrom: null },
}
```

```js
// Food — the one shape used by search results, custom foods, recipes and entries
{ id, name, brand, source,          // id: 'usda:<fdcId>' | 'off:<barcode>' | 'custom:<uuid>' | 'recipe:<uuid>'
  per100: { kcal, protein, fat, carbs, fiber?, sugar?, satFat?, sodiumMg?, alcohol? },   // per 100 g (per 100 ml when liquid)
  portions: [{ label, grams }],     // household measures; always usable in grams too
  liquid: false, ingredients: '', categories: '', yieldFactor: null, costPer100: null }

// Day
{ entries: [Entry], waterMl: 0, steps: null, hunger: null, energy: null, mood: null, sleepH: null,
  habits: {}, portions: { protein: 0, veg: 0, carbs: 0, fats: 0 }, note: '', closed: false }

// Entry — a snapshot, so later edits to a food never rewrite history
{ id, foodId, name, brand, meal, grams, portionLabel?, qty?, per100, source, at, quick?: true, cost?: number }
```

## Engine modules (what each owns)

Built and tested unless marked "not built yet".

| Module | Owns | Science topics |
|---|---|---|
| `units.js` | kg/lb, cm/in, ml/fl oz, kcal/kJ, rounding | — |
| `constants.js` | every number the rules use, each with its rule id | all |
| `safety.js` | `evaluate(state, today, trendKg)` → `{ level, mode, reasons, allow{…}, limits{…}, needs{…} }`; the health questions; calorie floors; BMI floor 20; under-18 lock; ED-safe mode; pauses and their resume check; `monitor()` (in-use risk triggers); fixed messages | D, S |
| `energy.js` | resting-energy equations, activity factor, adaptive TDEE (formula prior blended with logged intake and trend), the 8-week forecast | A |
| `trend.js` | exponentially weighted weight trend, weekly rate, noise band, weigh-in coverage | B |
| `targets.js` | `computeTargets(...)` → calories, protein, fat, carbs, fiber, water, each with `because: [ruleIds]`; pace ranges; deficit caps; protein ceilings; manual targets (always floored) | C E F |
| `derive.js` | everything for today from the whole state (`deriveNow`, cached `derive`): trend, safety verdict, energy estimate, phase, targets in force, what is left | — |
| `phases.js` | the nutrition mesocycle state machine: baseline (14 d) → loss (12 wk, a break offered every 6) → maintenance (≥ 4 wk) …; entry and exit triggers; the timeline. A holiday is a maintenance phase with `reason: 'holiday'`, `plannedDays` and `resumeOf` (`holidayWindow`, `holidayPhase`); `phaseLabel` names any phase for the screen | B7 G |
| `review.js` | the weekly review's decision rules (wait, on target, too fast, log more, audit, break, one bounded step) | H |
| `keeper.js` | `tick(state, today)`: runs once a day and after any change. Safety monitors → phase changes → the calorie figure committed until the next review → this week's review. Also `buildReview`, `applyReview`, `acceptOffer`, and the holiday: `setHoliday`, `endHoliday`, `holidayStatus` (the tick starts the holiday phase inside its dates, resumes the interrupted phase after it, and raises one check-in 14 days later) | B7 D G H S |
| `nutrition.js` | sums for entries, days and recipes; per-portion maths | — |
| `planner.js` | builds a day of meals from the user's own foods that lands on the targets (bounded least squares), under their food rules; `reserve` plans one meal and keeps the others' share free (coach picks), `prefer.fiber` leans on vegetables | E I |
| `balance.js` | the weekly balance: net calories over target in the last 7 days → higher fiber aim, step goal inside M1, opt-in capped spread; off without numbers, in no-deficit states, ED-safe and the caution group. `derive` exposes `balance` and `dayTargets` (today's working targets); the targets in force are not changed | I K7a M1 |
| `week.js` | the shape of the week: higher days (I1) and refeed days (G5). `weekShape(...)` returns today's and the low days' figures or null, `shapeOff(...)` says why a shape is not offered, `shapedTargets` gives one weekday's targets; the weekly average is never changed. `derive` exposes `shape`, `highDay`, `holiday` | G5 I1 S5 |
| `report.js` | the nutrition report (`nutritionReport`: averages over logged days, energy by macro and by meal, the foods behind them) and `notedDays` (the days that carry a note). Describes, never grades | J16 J17 |
| `body.js` | body check-ins by choice: waist ÷ height, the Relative Fat Mass range, the photo check-in's geometry from the person's own marks (`waistFromMarks`), direction between like check-ins 28+ days apart, `bodySummary` for the card. Nothing here reaches a target; `keeper.js` reads only the tape waist's change for G9 | J19 J20 S24 |
| `habits.js` | the habit library as if-then plans, progress without streak resets, starter suggestions, hand portions | J |
| `insights.js` | logged-day test, adherence, consistency by week, weekend drift, recent foods | J L |
| `rules.js` | dietary rule matching and presets (major allergens, vegetarian, vegan, halal, kosher-style, low-histamine, gluten-free, dairy-free) | S22 |
| `ladder.js` | the skill ladder: suggests one step lighter when under half the last 14 days were tracked, hand portions from day 15 for a loss goal on habits, and calories and protein after a confirmed plateau on hand portions. Never changes the level by itself; waits 14 days after any change or "Not now"; silent in protected safety modes. Shown as a card in the weekly review area | J2 J6 H5 |
| `micros.js` | the Micronutrients level: 20 vitamins and minerals, adult reference intakes by sex and age (`referenceFor`), day sums looked up by `usda:<fdcId>` with null = unknown (`sumMicros`), screen rows (`microRows`), a food's values for the food sheet (`foodMicros`). Data: `js/data/foods-micros.json`, loaded lazily by `js/data/micros.js`; the level is hidden while `js/data/micros-meta.js` says `MICROS_COUNT = 0` | V1–V5 |
| `motivation.js`, `money.js` | the user's motivation mix (social, money, self-growth), the pledge tally (never moves money) | K |

Safety is evaluated on every derive, never cached across days. If the safety
module throws, the app shows no targets (rule S1).

## Coach

```
the user's text
  → js/coach/gate.js      deterministic safety gate: fixed replies, engine flags set at once (N3, N8–N18)
  → availability          no chat for a minor, in ED-safe mode or during a pause (N7)
  → js/coach/nlu.js       the trained part: an on-device intent model (model.json)
  → js/coach/entities.js  amounts, weights, water, meals, foods (pattern matching)
  → js/coach/brain.js     facts from the rules engine: { key, data, rules } (never sentences)
  → js/coach/templates.js wording, in the user's units and chosen tone
  → optional cloud voice  a hosted model re-words the reply; js/coach/gate.js checkOutput()
                          refuses it on any doubt and the app's own text is shown (N1, N19)
```

- **The trained AI.** `model.json` is a multinomial logistic regression over
  hashed word and character n-gram features (60 intents, 2,048 buckets, 8-bit
  weights, about 173 KB). `tools/portion-daily/train_nlu.mjs` trains it from
  `tools/portion-daily/nlu-corpus.mjs` with a fixed seed; held-out accuracy is
  99.3 % and is re-measured by a unit test. Below its confidence threshold, or
  when most words are unknown to it, the coach asks instead of guessing. To
  teach it something: add lines to the corpus, run the trainer, commit both.
- **What it can talk about (v2.1).** Besides the plan, targets, logging and the
  review: a holiday or one occasion, good news (praise goes to what the user
  did, never to a number), being unwell (it offers the unwell switch and gives
  no advice on the illness), snacking, the diary read back for a day or a week,
  other people's comments, "am I eating enough", how to use each part of the
  app (`HOW_TO` in `brain.js`), higher days and refeeds, exercise calories,
  keto and fasting questions (explained, never recommended), variety, and a
  change of goal. `tests/portion-daily/coach-brain.test.mjs` runs every intent
  in six kinds of state and fails on any template no test reaches.
- **Nothing is logged without a tap.** Food, weight and water come back as a
  proposal with buttons; "yes", "no" and "undo" work too.
- **Numbers.** Every number in a reply comes from the engine or from the food
  table. Foods are matched strictly (a food that only shares a word with what
  was typed is not proposed).
- **Transparency.** Every coach message is labeled "AI assistant" (or "Fixed
  safety text"), shows its rule ids, and, when the cloud voice wrote it, lets
  the user see the app's own wording.
- **Flags raised in chat** (pregnancy, purging, a long fast, under 18 …) are
  set in the engine at once and can be corrected only in More → Health check.
- **The API shares the gate.** `workers/portion-daily/src/coach.js` imports
  `public/portion-daily/js/coach/gate.js`, so the server refuses the same
  topics and applies the same output check.

## UI

- Five destinations: **Today**, **Progress**, **+** (add), **Coach**, **More**.
- **The page never scrolls; `<main>` does** (since v2.4.1). `html` and `body`
  are the height of the screen with `overflow: hidden`; `.app` is a column of
  three rows: the title bar, `<main>` (`overflow-y: auto`) and the bottom
  menu. The menu is a plain row, never `position: fixed`: a fixed bar over a
  scrolling page drifts on phones. Anything that scrolls must use
  `document.getElementById('main').scrollTop`, never `window.scrollTo`
  (`units-shell.test.mjs` fails otherwise; the browser check
  `bottom_menu_stays_put` wheels the content and measures the bar). Sticky
  parts inside a screen (the coach's input) stick to `<main>`.
- **Adding food ends on the meal** (v2.4.1): flows opened from the Add screen
  call `backToMeal`, which names the meal for `today.js` (`showMealOnReturn`)
  and navigates to the day; Today scrolls that card into view once and
  outlines it briefly (`.card.is-fresh`). Pass `onDone` through any new way of
  adding.
- The Today screen changes with `prefs.trackingMode`: habits → a checklist;
  portions → four hand-portion counters; calories → one ring and protein;
  macros/advanced → ring plus bars. Nothing else is shown until asked for.
- `ui/dom.js` exports `h(tag, props, ...children)` and small components
  (sheet, toast, ring, bar, segmented control, stepper). Text goes in as text
  nodes. Styles are classes in `styles.css`; dynamic sizes use CSS custom
  properties set with `el.style.setProperty`.
- Color tokens and spacing are CSS variables; light, dark and auto themes;
  44 px touch targets; visible focus; `prefers-reduced-motion` honored;
  WCAG AA contrast.
- First run: a short setup (`ui/screens/welcome.js`) that can be skipped at
  any step with safe defaults: goal and pace → about you (name, units, energy
  unit, body, body fat, cycle, activity, lifting) → health check (incl.
  allergens) → food you eat (ways of eating, faith, own foods to avoid) → how
  you track (level, weigh-ins, weight display, eating pattern, extra trackers)
  → what keeps you going → meals (count, alarms, day start) → coach and look
  (coach name, tone, review day, cloud voice, theme, accent, larger text) →
  plan (who sets targets, own calories and protein, drink goal).
- **Every setting is a setup answer** (the owner, Dec 13 2026: "The settings
  should only exist to modify question answers"). More's first group, "Your
  setup answers", lists the sections in setup's order (`MORE_LAYOUT` in
  `ui/screens/more.js`); "Your things" holds habits, foods, pledge and
  community; "Account and app" holds backup and about. A new setting must be
  added to setup as well; `tests/portion-daily/setup-answers.test.mjs` checks
  that every More section is placed and that setup writes each answer. Answer
  lists shared by both live in `ui/options.js`. The Today card order is a
  layout choice and stays in More → How you track only.

## Worker API (`workers/portion-daily/`)

All JSON. CORS allow-list: batesai.org, www.batesai.org, the Pages preview
domain, localhost. Device ids are UUIDs made on the device and act as the
bearer secret; nothing is listable. Bodies are size-capped; writes are
rate-limited per device and per IP.

| Route | Purpose |
|---|---|
| `GET /health` | `{ ok, version }` |
| `GET /search?q=&page=` | Open Food Facts search → `{ results: [Food] }` (edge-cached 24 h) |
| `GET /barcode/:code` | Open Food Facts product → `{ product: Food \| null }` (edge-cached) |
| `GET /brands/v1/…` | **Not Worker code**: the brand-food index, static files served by Cloudflare from the Worker's `[assets]` folder without running the Worker (free, unlimited). `meta.json`, `i/<n>.json` (products), `p/<abc>.json` and `t/<word>.json` (word index). A path with no file reaches the Worker: a missing word list (`p/`) answers `{}`, anything else 404, both with open CORS. See "Brand-name foods" below |
| `GET/POST/DELETE /sync` | opt-in backup snapshot, one per device, ≤ 1.5 MB |
| `POST /sync/link` , `POST /sync/claim` | move a backup to another device with a short one-time code |
| `POST /social/profile`, `POST /social/status`, `POST /social/buddy`, `GET /social/feed`, `POST /social/cheer`, `POST /social/circle`, `DELETE /social` | accountless community |
| `POST /coach` | cloud voice rephrase (on by default, user can turn off) (Workers AI), daily caps per device and overall |
| `POST /parse` | "Describe what you ate": splits text into `{ items: [{ food, amount, unit }] }` with Workers AI (only when the cloud helper is on). Same safety gate as `/coach`; output passed through `engine/describe.js` `cleanItems()`; never returns nutrients; caps `PARSE_DEVICE_DAILY` (60) and `PARSE_DAILY_CAP` (3000) |
| `GET /foods/checked?q=`, `GET /foods/checked/:code` | Verified foods (rules Q1–Q8): foods that passed the review, by words (each typed word must start a word of the name or brand) or by barcode → `{ results: [Food] }`, `{ food: Food \| null }`. A Food here has `source: 'checked'` and `check: { method, on }` |
| `POST /foods/submit` | A person offers a packaged food to everyone: `{ device, food, photo? }`. Checked by `engine/verify.js`, compared with the USDA label for the barcode (read from the `ASSETS` binding), with the label photo (a vision model copies the numbers; the photo is not stored) and with Open Food Facts → `{ state: 'approved' \| 'pending' \| 'rejected', reason, food }`. Nothing is shown to anyone else until it is approved |
| `GET /foods/mine?device=` | What became of this device's submissions |
| `GET/POST /foods/review`, `DELETE /foods/checked/:code` | Reviewer only (`Authorization: Bearer <REVIEW_TOKEN>`, a Worker secret; 503 when the secret is not set): the waiting list with its evidence, approve or refuse, add a checked product, list every verified food (`?state=verified`), withdraw one. Use `tools/portion-daily/review_foods.mjs` |
| `POST /photo` | "Snap a photo": `{ device, image }` (a JPEG, PNG or WebP data URL up to 700,000 characters; the app sends a 768 px JPEG). A vision model (`PHOTO_MODEL`, default Gemma 4) names the foods; output passed through `cleanItems()`; never returns nutrients; the image is not stored; caps `PHOTO_DEVICE_DAILY` (20) and `PHOTO_DAILY_CAP` (1000). Code: `src/photo.js` |

Account sync is not in this Worker: it lives at `/api/portiondaily/*` as a
Pages Function, because the sessions and users tables are in the site's own
D1. See `core/account.js` above.

Paths are under `/api/portion`. Food results also carry the v1 field names
(`kcal100`, `barcode` …) so an old cached app keeps working.

## Tests and checks

```bash
node --test tests/portion-daily/*.test.mjs   # 458 tests: engine, keeper, coach (gate, model, brain, chat), schema, worker, verified foods, site files
node tools/portion-daily/serve.mjs 8788      # static server that behaves like Pages for /portion-daily/
python3 tests/portion-daily/browser_check.py http://127.0.0.1:8788/portion-daily/   # 33 checks in the installed Chrome, headless (--only <name>, --verbose, --timeout <s>, --live)
node tools/portion-daily/train_nlu.mjs --dim 2048   # retrain the coach's intent model after editing the corpus
node tools/portion-daily/build_precache.mjs  # after ANY change under public/portion-daily/: stamps sw.js (a test fails if stale)
```

The browser checks seed data relative to the app's own day (which starts at
03:00), so they also pass between midnight and 3 am.

Run the unit tests through a filter, because one failing test prints whole
files: `node --test tests/portion-daily/*.test.mjs 2>&1 | grep -E "^✖|^ℹ (tests|pass|fail)"`.
Stamp `sw.js` first (`build_precache.mjs`), or the precache test fails.

**Keep the browser check in step with the app.** On 2026-12-14 it had fallen
behind several releases (setup gained questions, cards were renamed) and most
checks timed out for reasons that had nothing to do with the app. A UI change
is not finished until `browser_check.py` passes; when a check fails, run it
alone with `--only <name> --verbose` and read the screenshot it leaves before
deciding which side is wrong.

## Release

1. Branch `claude/*` or `muse/*` → pull request → Cloudflare preview build.
2. Worker changes: when `workers/portion-daily/migrations/` has a new file,
   apply it first (`cd workers/portion-daily && npx wrangler d1 migrations apply portion-daily --remote`;
   the Worker's new routes fail without their tables). Then
   `tools/portion-daily/deploy_worker.sh` (Mac). It deploys
   the Worker **and** the brand-food index, refuses when the index folder is
   missing or incomplete, then checks the live site. Never run a bare
   `wrangler deploy` from a fresh checkout: it would publish a Worker without
   the index. `deploy_worker.sh --check` only checks the live site.
3. Run `node tools/portion-daily/build_precache.mjs` and commit `sw.js`. Bump
   `APP_VERSION` in `js/core/schema.js` for a release users should notice.
4. Merge to `main` → live in about two minutes.
5. Check https://batesai.org/portion-daily/ in a real browser:
   `python3 tests/portion-daily/browser_check.py https://batesai.org/portion-daily/ --live`.
6. For a numbered release: `gh release create portion-daily-vX.Y.Z` here, then
   bring the public mirror up to date. In a checkout of
   `danielalanbates/portion-daily` run
   `tools/portion-daily/make_public_mirror.sh <that checkout>` from this repo,
   run the unit tests there, open a pull request, merge, and
   `gh release create vX.Y.Z` on the mirror. The script copies the app, docs,
   tests and tools and leaves out everything that needs the Worker.

### Verified foods (Dec 15 2026, v2.5.0)

The owner: "Every food item needs a verified checkmark that is checked for
accuracy. If the information for a food comes from the USDA it is probably
accurate and can get the checkmark without examination. Anything that is user
submitted has to be verified before adding it to the database." The rules are
SCIENCE.md Q1–Q8; read them before changing anything here.

- **One rule file:** `js/engine/verify.js` (pure). `checkmark(food)` says
  whether a food carries the mark and the line the food sheet shows;
  `checkNumbers` is the arithmetic; `sameLabel` compares two readings of a
  label; `verdict` decides; `reviewProblems` says what a reviewer's decision
  still lacks. The app, the Worker and the reviewer's tool import this file.
- **Sources and the mark:** `usda` (on-device table) and `fdc` (USDA label
  index) carry it from the start. `checked` is a food that passed the review;
  it carries `check: { method, on }`. `off`, `custom`, `recipe`, `estimate`
  and quick adds never carry it.
- **Drawing it:** `js/ui/verified.js`. `nameWithMark(food)` in search rows and
  diary rows, `verifiedNote(ctx, food)` in both food sheets (it keeps
  `data-source` and adds `data-verified`), `openShareFood` for "Offer it to
  everyone" (a person's own packaged food) and "Check it against your package"
  (an Open Food Facts entry). The mark is a picture; rows say "Verified" for a
  screen reader at their end.
- **Server:** `workers/portion-daily/src/checked.js`, tables in migration
  `0003_checked_foods.sql`: `food_submissions` (waiting and decided
  submissions; `who` is a hash of the device code) and `foods_checked` (the
  verified snapshots, one per barcode, with origin `community` or `off`,
  method, reviewer, note and date). Search and barcode lookups read only
  `foods_checked`.
- **Order in the app** (`core/api.js`): search = USDA labels, then verified
  foods, then bundled restaurant dishes, then Open Food Facts, with the same barcode shown once (the earlier
  source wins); barcode = USDA label, then verified, then Open Food Facts.
- **Restaurant dishes, bundled** (`js/data/restaurants.js`, Dec 19 2026):
  menu items are in none of the other sources — no USDA menus, no retail
  label index, and the one Open Food Facts entry for the first dish claimed
  an impossible 1,160 kcal per 100 g (pure fat is 900), so the app drops it
  and the search came back empty. Each entry is read off the restaurant's
  own published panel, passes `checkNumbers`, and carries `source:
  'checked'` with `check: { method: 'manufacturer-site', on }` under a
  `rest:` id, so it ranks with the verified foods, shows the mark, and works
  offline. First dish: IHOP Big Steak Omelette (556 g: 1,010 kcal, 64 g
  protein, 68 g fat, 37 g carbs). The same entry belongs in the Worker's
  `foods_checked` table when a reviewer confirms it there; the bundled table
  is what the app searches until then.
- **Reviewing** (a person or an AI agent; this is the "checked by you" part):

  ```bash
  node tools/portion-daily/review_foods.mjs list                 # what is waiting, with the evidence found
  node tools/portion-daily/review_foods.mjs off <barcode> --photo <folder>   # an Open Food Facts product: numbers, checks, its label photo saved to read
  node tools/portion-daily/review_foods.mjs approve <id> --method label-photo --note "what was compared"
  node tools/portion-daily/review_foods.mjs add <barcode> --method off-label-photo --note "…" [--per100 '<json>']
  node tools/portion-daily/review_foods.mjs reject <id> --note "why, for the submitter"
  node tools/portion-daily/review_foods.mjs withdraw <barcode>
  ```

  Open the label photo and read every row before approving: calories, fat,
  saturated fat, carbohydrate, sugars, fiber, protein and sodium (or salt ÷ 2.5),
  on the per-100 g column or converted from the serving. Where the label and
  the record differ, give the label's numbers with `--per100`. A product with
  no readable label photo cannot be verified from Open Food Facts alone.
- **The reviewer token** is the Worker secret `REVIEW_TOKEN`. The tool reads
  it from `PORTION_REVIEW_TOKEN`, or from the file named by
  `PORTION_REVIEW_TOKEN_FILE` (default `../.secrets/portion-review-token`
  beside the repository, outside git). To make a new one from any machine
  with Cloudflare access: `openssl rand -hex 32 > <file> && chmod 600 <file>`,
  then `cd workers/portion-daily && npx wrangler secret put REVIEW_TOKEN < <file>`.
  The old token stops working at once. Never commit it.
- **Open dataset (staged, not published):**
  `tools/portion-daily/export_open_foods.mjs <folder>` writes the verified
  foods as two files, because two licences apply: label facts sent by users
  (free to publish under a permissive licence) and records that began at Open
  Food Facts (Open Database License, cannot be relicensed). Publishing is the
  owner's decision; see ROADMAP.md.
- **Tests:** `verify.test.mjs` (the rules), `worker-checked.test.mjs` (the
  routes against a real SQL database in memory, `node:sqlite`, with the
  Worker's own migration files), `verified-app.test.mjs` (saved foods, search
  order, what leaves the device), browser check `verified_mark`.

### Body check-ins by choice (Dec 15 2026, v2.4.0)

The owner's decision: keep weigh-ins, let people log what they want, force
no measurement and no photo. Rules J19, J20 and S24 in `SCIENCE.md`.

- **Where.** `engine/body.js` (all maths), `ui/body.js` (the card on Progress,
  the waist, body-fat, history and "About these numbers" sheets),
  `ui/body-photo.js` (the photo check-in), `BODY` in `engine/constants.js`,
  `BODY_CHECKINS` in `ui/options.js` (the three switches, shown in setup's
  tracking step and in More → How you track), `exportBodyCSV` in
  `core/store.js`.
- **State.** `prefs.body` says which check-ins the person chose (all off by
  default); `state.body` holds one row a day. Older `weights[].waistCm` and
  `bodyFatPct` values are read too (`bodyRows`), so nothing is migrated.
- **Safety keys** (set in `engine/safety.js`, rule S24): `allow.bodyCheckins`
  (false: no card, no entry, no settings), `allow.bodyEstimate` (false: no
  body-fat range), `allow.bodyPhoto` (false: no photo check-in). Screens test
  `=== false`, like the other keys.
- **The photo check-in sends nothing and keeps nothing.** The photos are drawn
  on canvases in the page (`photoToCanvas`, at most 1,280 px); the person moves
  four marks on each; `waistFromMarks` turns the marks into one ratio; the
  canvases are emptied (`canvas.width = 0`) when the sheet closes. No `fetch`,
  no storage call and no model exist in `ui/body-photo.js`, and a unit test
  fails if one is added. The marks are `role="slider"` handles that work by
  pointer and by arrow keys (Shift for bigger steps), which is also how the
  browser check drives them.
- **Not a target, ever.** `body.test.mjs` asserts that the files that set
  targets (`derive.js`, `energy.js`, `review.js`, `phases.js`) do not read
  `state.body`, and that adding check-ins leaves every target unchanged. The
  one bridge is the person's own switch "Use it in my plan" on a measured
  body fat, which copies it to `profile.bodyFatPct` (rule A2).
- **Coach.** Intent `body_checkin` (how to start, the person's own latest
  figures, "I cannot see photos") and intent `body_image` (a message that the
  person dislikes their body: fixed kind text, no figure, the help list). The
  `HOW_TO` table has a `bodyCheckin` row for the same questions when they
  arrive as "how do I…".
- **Why not a vision model.** The owner allowed sending the photo to
  Cloudflare for analysis. It was not done: no model on Workers AI is
  validated for body fat from a photo, a body photo is the most sensitive
  thing this app could ever transmit, and the wording rule (N13) keeps every
  model away from pictures of people. The hand-marked method is weaker and
  says so on the screen; if the owner wants the cloud path anyway, it would be
  a new Worker route beside `/photo` plus a change to N13 and S24, and the
  result should still be a range and never a target.

### Brand-name foods (Dec 15 2026)

- Source: USDA FoodData Central "Branded Foods" (public domain): the label as
  each manufacturer filed it, 434,001 products in the 2026-10-29 release.
  409,551 are kept (left out: no energy or macronutrients, a label that cannot
  be right by `plausibleLabel`, a serving not in g or ml, not sold in the US,
  baby food and supplements).
- Why static files: a database search would run Worker code on every
  keystroke (10 ms CPU on the free plan) and a bulk import would pass D1's
  free limit of 100,000 rows written a day, which blocks every D1 query,
  account sync included. Static assets are served from Cloudflare's edge
  without running the Worker, free and unlimited; the limits are 20,000 files
  and 25 MiB a file (the index is about 13,000 files, 170 MB, largest 138 KB).
- `js/data/brands.js` defines the format and reads it; the build script
  imports the same functions to write it, so the two cannot drift.
  - Products are sorted by barcode (GTIN-14), 64 to a file `i/<n>.json`. A
    barcode starts with the maker's prefix, so one brand's products sit
    together. `meta.json` lists the first barcode of each file: a barcode
    lookup is a binary search and one file.
  - Words of "brand name" are indexed with a plural rule (`stem`,
    `indexStems`). `p/<first three letters>.json` holds every word with that
    start: its postings, or a count when the word is in 300 products or more
    and has its own `t/<word>.json`. A posting packs the gap to the previous
    product, the word's place in the name (0 to 7) and the name's word count.
  - A search downloads the word files, intersects them, orders the hits by
    words-in-typed-order and then fewest words, and downloads at most 8
    product files for the best 24. A half-typed last word stands for the most
    used longer words. If no product has every word, products missing one
    word are accepted. The same product in several package sizes is indexed
    once; each barcode still resolves.
- `core/api.js`: `searchPackaged` asks the label index and Open Food Facts
  side by side, puts label products first so `dedupe` keeps the label when
  both hold a barcode, and ranks with `rankPackaged` (words covered, then
  label before crowd-sourced, then words in the product's own name, then
  typed order, then the shorter name). A product Open Food Facts holds
  without numbers is looked up in the label index by barcode. `lookupBarcode`
  tries the label index first. A missing or failing index never breaks a
  search: it answers empty and Open Food Facts carries on. Label names are
  English, so text search skips the index in other food languages.
- A label product is a Food with `source: 'fdc'`, id `fdc:<fdcId>`, the
  label's serving as its one portion, the ingredient list (so food rules can
  read it; `engine/rules.js` treats `fdc` like `off` for the allergy check)
  and no vitamin data. The food sheet says where the numbers come from
  (`sourceNote`).
- Build and deploy (Mac; the files are not in git):
  `tools/portion-daily/fetch_usda.sh <folder> --branded`,
  `node tools/portion-daily/build_branded.mjs <folder>` (one minute, writes
  `workers/portion-daily/brand-assets/`), `tools/portion-daily/deploy_worker.sh`.
  A new USDA release (April and October): change the date in `fetch_usda.sh`,
  rebuild, deploy. A format change: bump `BRANDS.VERSION`, so old cached apps
  keep reading the old folder until they update.
- Tests: `tests/portion-daily/brands.test.mjs` builds an index from fifteen
  invented products (`fixtures/make_brand_fixture.mjs`) and reads it back; the
  same small index is committed under `fixtures/brand-assets/` and served by
  the browser check (`mock_api(s, brands=True)`).

### Food rules (Dec 13 2026)

More → Food rules has the ready-made switches (allergens, ways of eating, faith) and **Your own food rules**. A rule is picked from a fixed list only (`ui/dom.js` `pickBox`): `js/data/rule-words.js` (about 1,400 words, built by `tools/portion-daily/build_rule_words.mjs` from USDA food-name heads and preset terms) plus the rule groups in `engine/rules.js` `CATEGORIES` (dairy, red meat, fried foods, added sugar, …). Text with no match cannot be added (the owner: "if they type EGGO … it wouldn't be enterable"), so a sentence can never become a rule that silently matches nothing. Each rule can carry one allowed exception, a meal and days of the week:

- every meal and every day → `prefs.rules[group]` plus `prefs.rules.except[term]`
- otherwise → `prefs.mealRules: [{ meal | null, term, days | null (0 = Sunday), except }]`

Callers narrow meal rules to the date with `activeMealRules(mealRules, dayKey)` before `checkFood`. Older free-text entries still work as before and are labeled "not recognized" in the list so they can be removed.

### Meal alarms (Dec 13 2026)

The owner asked for "an option to set an alarm or not under the meals section".

- **Setting:** `prefs.reminders.mealAlarms` is `{ [meal name]: true }`. Every meal is off by default. The setup questionnaire's meal step asks once ("Want an alarm at each meal time?", default No) and turns all meals on or none; More → Meals → Meal alarms has one switch per meal.
- **Engine:** `js/engine/alarms.js` (pure): `cleanAlarms` (used by `normalize`), `nextMealAlarm` (a meal already logged today rings tomorrow), `alarmsIcs` (a calendar file with one daily repeating event and reminder per meal).
- **Browser:** `js/ui/alarms.js` keeps one timer (re-armed after every state change, on tab return and at least every 30 minutes) and shows a service-worker notification; `sw.js` opens `#/add?meal=…` on tap. Without notification permission it shows an in-app toast.
- **Limits:** with no push server, web alarms ring only while the app is open (foreground, background tab or installed window). On iPhone/iPad notifications need the app on the Home Screen (iOS 16.4+); the screen says so. "Also add to my calendar" downloads the `.ics` file so the phone itself rings even when the app is closed.
- **Later (needs a Worker deploy from the owner's Mac):** true background alarms through Web Push (VAPID keys plus a cron trigger on the API Worker).

### Icons (Dec 13 2026)
- `ui/dom.js` holds every line icon in `ICONS` (24×24 stroke paths, no image files).
- `card({ title })` adds an icon by title from `CARD_ICONS`; pass `iconName` to override or `false` for none. `cardTitle(title, icon)` is the same heading for hand-built cards.
- `mealIcon(name)` picks sunrise / sun / apple / moon / utensils from a meal's name.
- Choice rows (tracking level, goals, motivation) take an optional `icon`, drawn in a soft circle that fills when selected.

### Micronutrients level (Dec 13 2026)
- Tracking mode `micros` (level 4, ladder tier 3, so the ladder never suggests it). The legacy mode `advanced` is migrated to `micros` in `core/schema.js`. Every list of "number" modes includes `micros`.
- It behaves like Full macros plus a Today card "Vitamins and minerals" (`microsCard` in `ui/screens/today.js`, Today key `micros`, placed after the weekly balance) and a vitamins line on the food sheet (`ui/food-sheet.js`).
- Data: `node tools/portion-daily/build_foods.mjs --bulk <folder>` writes `js/data/foods-micros.json` and `js/data/micros-meta.js` together with the food table (since v2.2.0: 12,825 foods, so the level is on). `tools/portion-daily/extract_micros.mjs <FDC csv folder> [...]` is the older way from USDA's CSV download and shares the writer (`writeMicros`). Run `node tools/portion-daily/build_precache.mjs` after either. With `MICROS_COUNT` 0 the option is hidden in setup and More → How you track, and the card never shows.
- Values are looked up at render time by the entry's `foodId`, so nothing new is stored in entries and old diaries count. Packaged (Open Food Facts), custom and quick-add foods have no vitamin data; the card states the share covered.
