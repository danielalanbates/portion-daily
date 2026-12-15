# Portion Daily: roadmap

Written for whoever picks this up next, human or AI. Start with
`ARCHITECTURE.md` (how it is built) and `SCIENCE.md` (what it must do).

## Owner's goal (2026-12-12, in his words, summarized)

A world-class food diary and coach that takes a person of any dieting skill
level to their goal; extremely customisable; every function of a standard food
diary; a simple interface; motivation that fits the type of user (social,
fiscal, self-actualising); a basic trained AI at the heart of the coach so it
is conversational and varied, while coaching, plans and mesocycles stay hard
coded from current science. Home: batesai.org/portion-daily, open beta, every
change goes live.

## Release log

| Date | Release | What changed |
|---|---|---|
| 2026-12-11 | v0.1 live | The standalone repo's v0.1 beta was deployed to /portion-daily (PR #35) |
| 2026-12-12 | v2 live | v2 replaces v0.1 at /portion-daily. Common-foods table completed from committed sources (7,493 foods after repeated names were merged; banana, apple, avocado and other staples now found). v0.1's data stays in the browser under its own `pd.*` keys |
| 2026-12-12 | Skill ladder, v0.1 import | The app suggests a lighter or fuller tracking level (J2, J6, H5). v0.1 diaries and own foods come over once on first load (`core/beta.js`); the `pd.*` keys are kept |
| 2026-12-12 | Account step, email accounts | Right after the setup questions, an optional step offers the BatesAI account by Google or by email (create or sign in), shared with every batesai.org app. Email passwords use PBKDF2; failed sign-ins are limited; a Google sign-in revokes an unproven password on the same address. No password reset yet (`ui/screens/account.js`) |
| 2026-12-12 | Coach picks shown without a tap | Every empty meal on Today shows a ready coach pick (foods, amounts, "Log this meal", "Another idea"); nothing is stored until it is logged or swapped. A meal that already has food gets a "Meal ideas" button, and the Add screen leads with three "Coach picks for {meal}". Hand-portion mode now gets picks too, in palms, fists, cupped hands and thumbs with no calories, and logging one adds to the day's hand counts (rule J3). Picks stay off in habits-only mode and wherever numbers are off for safety (`ui/plan.js` `mealPick`, `mealIdeasCard`, `mealIdeas`) |
| 2026-12-12 | Linked account on profile | A card at the top of More and of More → Profile shows the linked BatesAI account: name, email, how it signs in (Google, Apple or email) and Sign out. `/api/portiondaily/me` now returns `method` (never the password hash). Coming back from Google sign-in shows whether it worked (`?signed_in=1` / `?error=`), so a failed sign-in is no longer silent (`ui/account-summary.js`) |
| 2026-12-12 | BatesAI sign-in | Optional sign-in with the same Google login as every batesai.org app; the diary syncs to the member's account and follows them between devices (`core/account.js`, `/api/portiondaily/*`, D1 `pd_state`). Signed out, nothing changes |
| 2026-12-12 | Coach picks, weekly balance | "Coach pick" on each empty Today meal plans that meal alone from the user's foods, sized to its share of what is left (`ui/plan.js` `pickMeal`, planner `reserve`). Calories over target this week raise the fiber aim, tilt picks toward vegetables and set a step goal inside the M1 range; an opt-in switch spreads the extra over a few days (rule K7a, `engine/balance.js`). Steps can be typed in on Today (More → Food and tracking → Steps). The eating-safety notice on the setup plan shows once (PR #46) |
| 2026-12-13 | Cloud voice default, US spelling | The coach's cloud voice is on by default with a plain off switch in More → Coach; app text uses US spelling (PR #51) |
| 2026-12-13 | Food rules from a list, Learn removed | More → Food rules: type and pick from 1,413 foods and 19 groups (dairy, fried foods, red meat and more); free text cannot be added. A rule can have one exception, chosen meals and chosen days. The Learn section is gone. Egg rules also catch eggnog (PR #52) |
| 2026-12-13 | Meal alarms | One switch per meal in More → Meals → Meal alarms, all off by default; the setup meal step asks once. Rings while the app is open; "Also add to my calendar" gives phone alarms that ring when it is closed (`engine/alarms.js`, `ui/alarms.js`) |
| 2026-12-13 | Habits on Today, icons | Habits explain themselves and one tap adds a habit to Today as a checkbox (PR #54). Icons on card headings, meal cards and choice lists (PR #55) |
| 2026-12-13 | Micronutrients level (code) | A fifth tracking level, Micronutrients: full macros plus 20 vitamins and minerals against the adult reference intake for the person's sex and age, on a Today card and the food sheet (rules V1–V5, `engine/micros.js`). Hidden until the USDA vitamin data is built with `tools/portion-daily/extract_micros.mjs` on a machine that can reach fdc.nal.usda.gov |
| 2026-12-13 | Every setting asked in setup | Setup now asks pace, name, energy unit, body fat, cycle, ways of eating and foods to avoid, weigh-in frequency and display, eating pattern, extra trackers, day start, coach name, tone, review day, cloud voice, theme, accent, larger text, who sets targets and the drink goal. More's first group, "Your setup answers", mirrors setup's order; "A new day starts at" moved to More → Meals (`MORE_LAYOUT`, `ui/options.js`) |
| 2026-12-13 | Recent foods ranked | The Add screen's Recent tab is now "Likely for <meal>": foods ordered by how often, how lately, how often at this meal and how close to this time of day they were logged (rule J11, `rankRecents` in `engine/insights.js`). Entries keep their meal and clock time for this |
| 2026-12-13 | Describe what you ate | Add → Describe: type "2 eggs, toast and a coffee with milk", check the list, tap Log. Split on the device (`engine/describe.js`) or, with the cloud helper on, by Workers AI at `POST /api/portion/parse` (`workers/portion-daily/src/describe.js`, needs `wrangler deploy`). Foods and calories come from the app's own table (rule J12, `ui/describe-sheet.js`) |
| 2026-12-13 | Snap a photo | Add → Photo (or "Snap a photo instead" in Describe): the camera opens, a 768 px copy goes to `POST /api/portion/photo` (`workers/portion-daily/src/photo.js`, Gemma 4 vision on Workers AI, no extra licence step, needs `wrangler deploy`), the foods it names fill the describe box and list for checking (rule J13). API 2.3.0 |
| 2026-12-13 | New app icon | iPhone home screen icon and app icons are now a plate split half vegetables, a quarter protein, a quarter carbs (`icons/icon.svg`; PNGs drawn by `tools/portion-daily/make_touch_icons.py`; `apple-touch-icon.png` is 180 px, opaque, linked with an absolute path and `?v=2`). Social card mark updated. iOS keeps an old icon until the home screen shortcut is deleted and added again. |
| 2026-12-13 | Updates reach phones | A home screen app that stays open in the background now checks for a new version each time it comes to the front (and every 30 minutes while open), reloads itself if the update arrived while it was in the background, or shows a Reload button that stays until tapped. More → About shows the build and has Check for updates. The Photo button now shows before the health check is answered and explains that the check comes first. `_headers` sets no-cache on the app shell and `sw.js`. |
| 2026-12-14 | Today without numbers, and the home screen icon | When Today has no numbers (health check not answered, numbers off for safety under S9, no targets set), each empty meal shows a plate idea: an ordinary, balanced meal in kitchen words with Log this meal and Another idea (`engine/plates.js`, `ui/plate-idea.js`; a fixed list, never ranked by energy, filtered by food rules). A new Your eating rhythm card lists each meal at its planned time and ticks it when logged (S9's regular-eating prompt). The unanswered-health-check line now says what the check unlocks. Home screen icons moved to new file names (`icons/touch-icon-plate-{180,167,152,120}.png`, drawn by `tools/portion-daily/make_touch_icons.py`) because iOS reuses an icon it fetched before, and the service worker no longer answers for them. ED-safe mode itself is unchanged: it is left only as S9 allows. |
| 2026-12-14 | No health note on Today | At the owner's ask, Today no longer shows a coach line in eating-safety or paused mode (the "No numbers here, by design" card with Health check and support). The health check and the support list stay in More → Health check (`ui/screens/more-health.js`). |
| 2026-12-14 | Numbers on, with extra care | At the owner's decision, a positive eating screen (SCOFF ≥2) or a skipped health check no longer hides the numbers. Those users get extra care instead (rule S9a: 500 kcal deficit cap, gentlest pace at most 0.5 %/week, 1,500/1,800 kcal floor, no stakes, fasting, refeeds or low-carb). Numbers stay off only for a past eating-disorder diagnosis or disclosed purging (S9), under 18, or while the age is unknown. New "Hide the numbers" switch in setup and More → How you track (S9b). Extra care lifts by answering the five questions again in More → Health check. `engine/safety.js`, `engine/targets.js`, `ui/screens/more-health.js`, `ui/screens/more-food.js`, `ui/screens/welcome.js`. |
| 2026-12-14 | 12 oz water button; extra-care note | Water card gains a middle step: 8 / 12 / 16 fl oz (250 / 330 / 500 ml). When extra care (S9a) is what limits the deficit, the plan's note now says so ("the daily cut stays at 500 kcal...") instead of the generic C2 cap note, so "Why these numbers?" on Today explains a high target. `ui/screens/today.js`, `engine/targets.js`. |
| 2026-12-14 | Activity: steps or calories | The Steps card is now Activity, with a Steps / Calories switch (on the card, in setup and in More → How you track; `prefs.activityInput`). Calories means the watch's active number, saved as `days[d].activeKcal` with a 7-day average shown. Recorded only, never added to food (rule M4); the switch shows only while numbers are on. `core/schema.js`, `engine/balance.js` (`activeKcalAverage`), `ui/screens/today.js`, `more-food.js`, `welcome.js`, `ui/options.js`. |
| 2026-12-14 | Search always offers a way to log | A breakfast item could not be found or quick-added. (1) Every search now ends with a card: Quick add "<typed words>" (name prefilled), plus Estimate it (opens Describe with the words and looks them up) and Create food when numbers are on. Before, a fallback only showed when all three sources came back empty and the packaged search had finished. (2) Quick add with numbers on keeps the typed name, shows errors inside the sheet instead of a toast, and has "Estimate it from the name" for when no numbers are to hand. (3) Common-food search drops filler words (with, and, a, slice…), folds spellings (omelette, yoghurt, donut, porridge) and, when strict matching finds fewer than 3, adds loose matches spread across the words, so "bagel with cream cheese" or "avocado toast" find their parts. `data/foods.js` (`queryTokens`, `looseMatch`), `ui/screens/add.js`, `ui/food-sheet.js`, `ui/describe-sheet.js` (`text` option). |
| 2026-12-14 | Brand searches find the product | A brand search ("Ben & Jerry’s phish food non-dairy") found nothing in Search and Describe logged brown rice and a vanilla shake. Causes: Open Food Facts' search needs every word and reads Lucene syntax ("-dairy" = NOT dairy; brand words are not in the product name), the iPhone's curly apostrophe split "Jerry’s" into "jerry" + "s", and Describe split on "&". Fixes: (1) `data/packaged.js` cleans the query (no symbols, no possessive s, no filler or amounts), asks OFF for all the words and, if that finds under 10, also for any of them (`a OR b`), then ranks by how many typed words the name + brand cover. Search goes to OFF directly first (the Worker's `/search` times out from Cloudflare), Worker as fallback, results cached on the device for 7 days (`core/api.js`). (2) The Add screen shows Packaged foods above Common foods when a product covers more of the words. (3) Describe keeps "X & Y's" and "M&M" together, marks a match "sure" only when every word is in the food (`sureMatch`), looks unsure items up in packaged foods (`improveWithPackaged`, needs 60% cover), and otherwise offers "Log as typed" instead of a wrong food; packaged picks also offer "Not it? Log as typed". (4) Quick add with numbers on and a name but no numbers now offers "Look it up" or "Add by name only" instead of an error. Tests: `packaged-search.test.mjs`. Worker search could use the same query cleaning at its next deploy. |
| 2026-12-14 | Food in your language; "Ben and Jerry's non dairy phish food" | (A) Food search now only returns results in the user's language. `data/language.js`: `prefs.foodLanguage` (null = the device's language, else en, es, fr, de, it, pt, nl), asked in setup (food step) and More → How you track → Food search (`ui/food-language.js`). Open Food Facts searches send `langs=<lc>` and fetch `lang,lc,product_name_<lc>`; a product counts only with a name in that language (`nameIn`), and the name is also read, because OFF files many products under the wrong language ("Ben et Jerry" and "Ben en Jerry's chocola" were marked English): a name with another language's marker word and none of its own is dropped (`nameFits`, word lists kept clear of words English food names share, like "de", "con", "latte"). Own foods always show; the common-foods list is English; a scanned barcode always shows, in the language's name when there is one. Worker `/search?lang=` does the same from API 2.4.0 (shares `data/language.js`; needs `wrangler deploy`); until then the app filters the Worker's names with `nameFits`. (B) His exact phrase still failed on his phone. Causes: (1) Describe split on "and", so "Ben and Jerry's …" became "ben" and "jerry's non dairy phish food"; now "X and Y's" and "ben and jerrys" stay one food (`engine/describe.js`). (2) The search list's tail query was "non dairy" (two common words), and the any-word search ranked hundreds of "Ben & Jerry's" products above the seven named "Phish Food"; `offQueries` now also asks for each uncommon word alone ("phish" finds all seven) and drops the common-word tail. (3) "jerrys" and "nondairy" matched nothing in OFF: `words()` drops a possessive s typed without the apostrophe (…ys, plus a list like mcdonalds, kelloggs) and splits joined words (nondairy, glutenfree…). (4) A repeated search came from the device cache without its "Found, but without label numbers" row: the cache (now `pd-packaged-cache-v3`) keeps those products too. (5) Describe now prefers the exact product found without label numbers over a near miss with numbers (the non-dairy pint is not the dairy one) and offers "Add from label". The non-dairy Phish Food pint has no label numbers in Open Food Facts, so it is added from the label once; USDA FoodData Central branded foods would fill such gaps but need an api.data.gov key (the owner's to get) stored as a Worker secret. Tests: `language.test.mjs`, `packaged-search.test.mjs`. |
| 2026-12-15 | Quick add estimates calories and macros by itself | The owner: Quick add "didn't try to create a AI generated set of macros as well as estimated calories … do as much work as possible to its best effort, even if it means taking a few seconds". Quick add (numbers on) now estimates as soon as "What was it?" has words (from a search, Describe's "Log as typed", or typing; 0.9 s after typing stops), fills Calories, Protein, Carbs and Fat, and lists each food with its source; typed numbers are never overwritten; Add with empty fields waits for the estimate; "Estimate" reruns it; nothing found offers "Pick foods" (Describe) or "Add by name only". Order per food: sure food-table match or packaged product → AI estimate → closest table match → none (rule J18 in SCIENCE.md). New: `engine/estimate.js` (pure checks, shared with the Worker), `ui/quick-estimate.js`, `api.estimateCloud`, Worker `POST /estimate` (API 2.5.0; first try with thinking on, then without, then the fallback model; safety gate first; daily caps `ESTIMATE_DEVICE_DAILY` 80, `ESTIMATE_DAILY_CAP` 4000; optional `ESTIMATE_MODEL`). Until the Worker is deployed (live is 2.1.0), the estimate runs on the device only (food table + packaged foods), so restaurant dishes the table lacks get a closest match or nothing. Deploy from the repo folder: `cd <website repo>/workers/portion-daily && npx wrangler deploy`. Entries logged straight from an untouched estimate have `source: 'estimate'`. Tests: `quick-estimate.test.mjs`. |
| 2026-12-14 | No measuring when numbers are off | Quick add, search, recent, saved foods, barcode, Describe, Photo and meal ideas all log by name with Small, Regular or Large while numbers are off (eating-safety mode, under 18, health check unanswered, or the habits and hand-portion levels). One switch, `fmt.numbersShown`, now drives Today, Add, the food sheet, Describe, the planner, the weekly review, Progress and More → Saved foods (rule J15). Create food and recipes appear only while numbers are on. Fixes the report that Quick add still asked for amounts after the health check. Tests in `tests/portion-daily/no-numbers.test.mjs`. |
| 2026-12-14 | Specific meal ideas, no repeats | Plate ideas now name exact foods with cup, ounce, tablespoon or slice amounts, in 14 breakfasts, 19 lunches and dinners and 12 snacks (`engine/plates.js`, rule J14). Each food has swaps for common food rules, so a gluten-free or vegan diary still gets a breakfast. `dayPlates` picks the whole day together: nothing repeats within a day, the set changes every day, and Another idea changes only its own meal (`ui/plate-idea.js`). A meal with no idea that fits says why and links to Food rules. Fixes the report of the same pasta at lunch and dinner and an empty breakfast. |
| 2026-12-14 | v2.1.0: holidays, the shape of the week, a wider coach, the diary's own tools | (1) **Holiday at maintenance** (B7): More → Goal → "Holiday or time away" takes two dates (up to 28 days); the plan holds at maintenance, resumes the interrupted phase the day after, and checks in 14 days later. (2) **Shape of your week** (I1, G5): Even days, Higher days (1 to 3 days, up to 15% of the week moved, weekly average unchanged) or Refeed days (2 days at maintenance, trained users in a loss phase); every day stays above the floor and inside the daily deficit limits; Today shows the day's own figure and a tag; setup asks it too (`engine/week.js`). (3) **Coach**: 58 intents (was 49), 99.5% held-out; it now answers holidays and occasions, good news, illness, snacking, "what did I eat yesterday", other people's comments, "am I eating enough", how-to questions, higher days, exercise calories, keto and fasting (explained, never recommended), variety and a change of goal. (4) **Diary**: Nutrition report on Progress (7 or 30 days, J16), a note on each day (J17), one-tap copy of the day before. (5) The browser check was brought back in line with the app (29 checks) and an under-18 lock explains itself on Today again. 383 unit tests. No Worker change. |
| 2026-12-15 | v2.2.0: the full food table | The on-device table went from 7,493 to 12,887 foods and is now built from USDA's bulk downloads (`build_foods.mjs --bulk`, no key needed): every SR Legacy and Foundation food with all its nutrients, plus the 5,263 survey foods (FNDDS) — dishes as people eat them, including fast food, restaurant food and named chain items ("Big Mac (McDonald's)", "Pizza, cheese", "Pad Thai", "Coffee, Latte"). 12,181 foods now carry USDA's own household portions ("1 piece", "1 small", "1 cup"); fiber is known for 3,424 more of the old foods. Brand names read normally ("McDonald's", "Pizza Hut"). The same build writes the vitamin and mineral table (12,825 foods), which turns on the Micronutrients level (rules V1–V5) |
| 2026-12-15 | v2.3.0: brand-name foods from the label | 409,551 packaged products sold in the United States, from USDA's Branded Foods (the label as the manufacturer filed it, public domain), searchable by words and found by barcode. Asked side by side with Open Food Facts; the label wins when both hold a product; results follow the typed word order ("chocolate milk" is the drink, "milk chocolate" the bar). Served as static index files from Cloudflare's edge: no database, no server time, nothing stored about the search. The food sheet now says where a packaged food's numbers come from |
| 2026-12-15 | v2.4.0: body check-ins by choice | The owner's decision: keep weigh-ins, let people log what they want, force nothing. Three optional check-ins beside the scale, each off until chosen (setup's tracking step, or More → How you track → Other check-ins): a **waist** by tape, a **measured body fat** (scan, calipers, scale), and an experimental **photo check-in**. Progress shows waist ÷ height, a body-fat estimate as a range (Relative Fat Mass, ±4 points from a tape, ±6 from photos), and a direction only between like check-ins at least four weeks apart. The photo check-in works from marks the person places on a front and a side photo: the photos never leave the device, no model looks at them, nothing but one ratio is saved, and a new one opens after three weeks. No check-in changes a target. Off for under-18s, in eating-safety mode, in pregnancy and for eight weeks after a birth; no estimate and no photo check-in in the caution and extra-care groups, under BMI 20 and during a pause (S24). The coach explains check-ins, reads back the person's own figures, says it cannot see photos, and answers a message of body dislike with fixed kind text and no figure (60 intents, 99.3% on held-out lines). CSV export of check-ins. 415 unit tests, 31 browser checks. **Honest limit: the hand-marked photo method has not been validated against a tape or a scan.** |
| 2026-12-15 | v2.4.1: the bottom menu stays put, back to the meal, counted foods | Three reports from the owner's phone. (1) "When I'm scrolling on mobile the menu at the bottom of the page floats": the page itself no longer scrolls. The title bar, `<main>` and the bottom menu are three rows that fill the screen and only `<main>` scrolls, so the menu is part of the layout and has nowhere to drift (before, it was `position: fixed` over a scrolling page, which moves on phones when the browser's bars slide and when the page bounces at its ends). Scroll code now talks to `<main>` (`router.js`, `coach.js`, `welcome.js`); `main.js` puts the page back after an iPhone keyboard closes. **Checked in headless Chrome at phone size, not on a physical iPhone.** (2) "When I press add an item I should be returned back to the meal": every way of adding from the Add screen (search, quick add, create, scan, describe, photo, saved meals, coach picks) ends on the day with that meal's card in view and outlined; Undo still shows (`backToMeal` in `ui/screens/add.js`, `showMealOnReturn` in `today.js`). (3) "Items that are units should have a unit value" (rule J21): a food with a counted portion opens on it instead of an abstract serving (1,337 foods: "1 nugget", "1 piece", "1 medium"), a food logged by the count is edited by the count, and a packaged food offers "1 package" when the database gives the package size. 423 unit tests, 32 browser checks |
| 2026-12-15 | v2.5.0: every food says whether its numbers are verified (API 2.7.0) | The owner: "Every food item needs a verified checkmark that is checked for accuracy. If the information for a food comes from the USDA it is probably accurate and can get the checkmark without examination. Anything that is user submitted has to be verified before adding it to the database." **What shows the check:** USDA's own food data (12,887 foods) and the manufacturers' labels filed with USDA (409,551 products) from the start; any other food only after its numbers were compared with the product's label. Open Food Facts entries, a person's own foods, recipes, estimates and quick adds show no check and say why. Rules Q1–Q8 in SCIENCE.md (v1.5); one rule file, `js/engine/verify.js`, shared by the app, the server and the reviewer's tool. **Getting a food verified:** on an unverified packaged food the sheet offers "Offer it to everyone" (own food) or "Check it against your package" (Open Food Facts entry), with an optional photo of the nutrition label. The server refuses impossible numbers, compares with the USDA label for the barcode, has a vision model copy the numbers off the photo, and either verifies at once, refuses, or leaves it for a reviewer. Nobody else sees a food until it passes. Reviewer's tool: `tools/portion-daily/review_foods.mjs`. **Tried on the live server before release:** numbers that disagree with the USDA label were refused and agreeing ones verified; a real photo of a cola can's label was read correctly and the food verified (19 s on the first call, 3 to 4 s after); the same photo with other numbers typed, and a photo with no nutrition table, both went to the reviewer queue. **First reviewed batch (by the AI agent that built this, reading each label photo):** 10 products verified. Of the 10 Open Food Facts records looked at with a readable label, 3 matched their own label photo exactly and 7 differed in at least one value, 3 of them materially (rolled oats 395 kcal against 375 on the label; an oat drink's fat, carbohydrate and fibre; a yeast extract with no fat value). One product's "nutrition" photo was the front of the jar, so it stays unverified. One record carried test text as its ingredient list, so verified records now keep an ingredient list only from the USDA label or when the reviewer read it. **Also in this release:** a starred USDA label food no longer drops out of Favorites after a reload (its id was rewritten; old copies are repaired); when Open Food Facts cannot be reached and a label or verified food matched, the app's own server is still asked; a whole package is the opening amount only when it could be one sitting (at most 600 g or ml and 800 kcal), so a 400 g jar opens on grams again; a redraw asked for in the middle of another now waits (a rare "node is no longer a child" error seen once in the live check of 2.4.1); the coach answers "what does the check mark mean" and "how do I get my food verified" (model retrained, 99.3% on held-out lines). Database migration `0003_checked_foods.sql` applied; Worker secret `REVIEW_TOKEN` set. 458 unit tests, 33 browser checks (33 of 33 against the live site after release; headless Chrome, not a physical phone). Site PR #88, release `portion-daily-v2.5.0`; public mirror PR #9, release `v2.5.0`. |

## Where it stood (2026-12-05)

| Area | State |
|---|---|
| Food diary: search, barcode, quick add, own foods, favorites, food rules, water | Built, tested in Chrome |
| Setup: goal, body, health check, tracking level, motivation, meals | Built |
| Safety engine (rules D, S, version 1.2 of the evidence base) | Built, strict defaults |
| Targets, adaptive energy estimate, weight trend | Built |
| Phases (baseline, loss, breaks, maintenance), weekly review, daily keeper | Built |
| Meal planner from the user's own foods | Built |
| Habits | Built |
| Coach: safety gate, trained intent model, brain, templates, chat, cloud voice (on by default since Dec 13 2026, off switch in More → Coach) | Built |
| Backup by device code, export, erase | Built |
| Motivation mix: what the user said keeps them going sets the order of opt-in features and what the coach leads with | Built (`engine/motivation.js`, More → Your motivation) |
| Social: a partner or a team of up to five, weekly counts of things done only | Built (More → Community, on the live API) |
| Fiscal: a pledge on showing up (never on weight), 8 to 16 weeks, capped at about US$3 a day; the app keeps the tally and never touches money | Built (`engine/money.js`, More → Pledge) |
| Self: the user's own reasons, brought back by the coach after a hard day and at the top of the brief | Built |
| Lessons (More → Learn) | Removed Dec 13 2026 at the owner's ask; `state.lessons` is kept so old diaries load |
| Recipe builder: ingredients, servings, cooked weight | Built (More → My foods and meals) |
| Weighing settings: how often, trend only | Built (More → How you track) |
| Skill ladder (step up or down between tracking levels) | Done 2026-12-12: `engine/ladder.js` suggests a change (J2, J6, H5); the user accepts or snoozes it |
| Common-foods table | Done 2026-12-12: 7,493 foods (SR Legacy plus FDC Foundation foods, one row per name) built with `build_foods.mjs --sources`. Fiber, sugar, saturated fat and sodium are present for the 3,783 foods the API pages covered; the rest carry energy and macronutrients only |

## Decisions the owner needs to make

| Decision | What was done meanwhile |
|---|---|
| Strict safety defaults: no deficit under BMI 20, a block at 75 and over, a caution group for ages 18 to 24 | Implemented as written in `SCIENCE.md` v1.2 |
| A chat message stating an age under 18 locks targets permanently; disclosed purging switches the numbers off | Implemented (rules N10, N11). Questions are not treated as disclosures, and a misunderstanding about purging, pregnancy or a symptom can be corrected in More → Health check. The under-18 lock cannot be undone in the app |
| The fixed safety texts have not been read by a clinician | Shipped as written; `js/coach/gate.js` and `js/engine/safety.js` hold all of them |
| Legal review: age, health data, the wording of health claims, stakes | Not done. Stakes are not built |
| Real-money stakes held by the app | Not built, and not planned: pledges are kept by the user, the app only tallies. Holding users' money would need legal and payment work |
| The photo check-in runs on the device from the person's own marks; no photo is sent anywhere (the owner had accepted sending it to Cloudflare for analysis) | Built that way in v2.4.0, labeled experimental, never a target. Say so if the cloud analysis is wanted anyway: see "Other ways" below for what it would take |
| Rule N13 used to forbid any use of a body photo | Amended (SCIENCE v1.4): adults outside the S24 groups may use the photo check-in; no model looks at the photo; the coach still analyzes food photos only |
| Publish the verified foods as an open dataset on GitHub, and under which licence (the owner asked about MIT) | Not published. The export is built (`tools/portion-daily/export_open_foods.mjs`) and writes two files, because two licences apply: label facts sent by users can go out under a permissive licence (CC0 is the usual choice for data, MIT also works); records that began at Open Food Facts must stay under the Open Database License and cannot be relicensed. USDA data is public domain and is better taken from USDA. A public permissive repository departs from the owner's default licence and cannot be taken back once people have copies, so it waits for a yes. Nothing like it exists already: USDA FoodData Central (public domain) and Open Food Facts (Open Database License) are the free sources; wger's food data is a copy of Open Food Facts; no combined, per-record-verified dataset under MIT or CC0 was found on GitHub (searched 2026-12-15) |
| Who works the review queue, and how often | Nobody is scheduled. A reviewer (the owner, or an AI agent asked to) runs `review_foods.mjs list`. Until then a submission without a matching label photo waits, and its sender sees "waiting to be checked" |
| How far to go in verifying Open Food Facts products ahead of demand | 10 done as a first batch. Each one means a reviewer reading a label photo; the most-scanned products could be worked through a few hundred at a time |
| Current menus of restaurant chains | Not available under an open license (see "Food table: how it is built now"). A paid data license (for example Nutritionix) would be the owner's call; nothing is built for it |

## Food table: how it is built now

- `tools/portion-daily/fetch_usda.sh <folder>` downloads USDA's bulk files
  (public domain, no key): SR Legacy, Foundation Foods and the survey foods
  (FNDDS). Keep the folder outside the repository: 290 MB unzipped.
- `node tools/portion-daily/build_foods.mjs --bulk <folder>` builds
  `foods-generic.json` (12,887 foods) and, in the same run, the vitamin table
  `foods-micros.json` with `micros-meta.js`. It streams the files
  (`tools/portion-daily/usda_bulk.mjs`), so it runs in a few seconds on a
  small laptop.
- Then `node tools/portion-daily/build_rule_words.mjs` and
  `node tools/portion-daily/build_precache.mjs`.
- What the build adds to USDA's data, and nothing else: plain names and a
  "common" rank for everyday foods (`food-curation.mjs`), a few everyday
  portions ahead of USDA's own, tidy capitals in brand names, and the survey
  jargon ("NFS", "NS as to …") taken out of names. Nutrient values are never
  edited.
- One name, one food. Where a name repeats, SR Legacy (analysed) wins over
  Foundation, and both over a survey food (calculated from a recipe); a
  curated everyday food always stays.
- Left out: baby food, infant formula, human milk, protein and nutrition
  powders from the survey set; any food with macronutrients over 101 g or
  energy over 905 kcal per 100 g.
- The older modes (`--sources`, a folder of API pages) still exist for a
  machine with no network. They make a smaller table, so they refuse to
  replace a `--bulk` table unless `--force` is given.
- Brand-name foods are a separate build: see "Brand-name foods" in
  `ARCHITECTURE.md` (`build_branded.mjs`, `deploy_worker.sh`).
- Restaurant chains: USDA's sets hold about 300 named chain items, most
  analysed around 2010 to 2015. No open-license source of current chain menus
  was found: MenuStat (New York City's database) was offline on 2026-12-14,
  and chains' own nutrition pages are their copyright. The survey foods
  ("Cheeseburger, from fast food, 1 medium patty") are the dependable way to
  log a restaurant meal; packaged brand items come from the branded sources.

## On a branch, not merged

- **Safety-gate hardening**: branch `wip/portion-daily-gate-hardening`. It
  folds lookalike letters, spaced-out words and common misspellings before the
  gate matches, and reads the language check before folding. It is not merged:
  four gate and chat tests fail on it, and its commit message lists each cause
  (a week count not grouped, a dropped disclosure pattern, a dropped symptom
  pattern, questions setting flags, emergencies still setting screens). Fix
  them by comparing each pattern with the one it replaces on `main`
  (`js/coach/gate.js`), not by adding new ones. Merge only with the full
  suite green and the browser check passing.

## Next, in order

Read this first if you are picking the work up (Muse or any other agent):
`docs/portion-daily/ARCHITECTURE.md` has the rules and the commands, and a
merge to `main` is the release. Everything below can be done from a remote
checkout except `wrangler deploy` for the Worker.

0. Ideas that came out of the v2.1 work, smallest first:
   - Body check-ins (built in v2.4.0): check the hand-marked photo method
     against a tape on real people (twenty volunteers, both methods the same
     morning, would give the first honest error figure; until then it stays
     labeled experimental). A waist field inside the weigh-in sheet was not
     added: the check-ins live in their own card on purpose, so nobody who
     only weighs is shown them.
   - Report: a 90-day span and a CSV of the report; fiber per 1,000 kcal is
     already computed (`fiberPer1000`) and not shown.
   - Verified foods (built in v2.5.0): work the review queue
     (`node tools/portion-daily/review_foods.mjs list`), and verify the
     most-scanned Open Food Facts products in batches (`off <barcode> --photo
     <folder>`, read the label, `add`). Read ARCHITECTURE.md "Verified foods"
     first. A "My submissions" list in More → My foods would show a person all
     the foods they offered; today the state shows on the food itself. A food
     can be offered only when it has a barcode, which today means it was made
     from a scan that found nothing (the food form has no barcode field: add
     one). Reading
     the ingredient list off the label photo (for the food rules) is not built.
   - Coach: `recap` reads back one day or the last 7; let it take a named
     weekday ("what did I eat on Tuesday"). `how_to` topics live in one table
     (`HOW_TO` in `coach/brain.js`): add a row when a feature is added.
   - Holiday: more than one planned holiday at a time (today: one), and a
     reminder the day before it starts.
   - Shape of the week: a per-weekday amount (today: one amount for all
     higher days).

1. Per-weekday meal times and a longest-gap rule. (The vitamin data is built: v2.2.0.)
2. Community: invitations by link, a weekly digest. Leaderboards are allowed
   by the evidence only on process counts and only opt-in; none are built.
3. Region-specific help resources; languages other than English (the coach
   refuses non-Latin scripts for now rather than guess).
4. A clinician's review of every fixed text, and a regular review of gate
   triggers (rule N20 asks for one; nothing is collected off the device today,
   so that review needs a design first).

## Other ways this could go (not chosen, and why)

| Path | What it would give | Why it was not taken |
|---|---|---|
| A large language model as the coach's brain | Freer conversation | Numbers and advice would no longer be traceable to a rule; the owner asked for hard-coded science with a small trained model on top. The cloud voice only re-words text the engine wrote, and is refused on any doubt |
| Calorie banking ("save up" for an event) | Popular in other apps | F11 and N13 rule out compensation; the flex week moves energy inside fixed limits and is never offered for that purpose |
| Fasting or eating-window plans | Requested often | S13: the engine never generates a fasting day or a window under 8 hours. The coach explains the evidence and leaves meal times to the user |
| Public leaderboards, weight shared with partners | Stronger social pull | K rules allow process counts only, opt-in; partners see that someone logged, never what or how much |
| Real money movement for pledges | A harder commitment | Legal and safety cost; `engine/money.js` keeps a tally and never moves money |
| Brand foods in a database (D1 full-text search) instead of static index files | Fuzzier matching, one request per search | A bulk import passes D1's free limit of 100,000 rows written a day, which blocks every D1 query, account sync included, and each search would spend Worker CPU. Worth revisiting only on a paid Workers plan |
| A vision model reading a body photo (Cloudflare Workers AI), or automatic outline detection on the device | No marking by hand | The owner accepted sending the photo for analysis; it was still not built. No available model is validated for body fat from a photo, a body photo is the most sensitive thing the app could transmit, and rule N13 keeps models away from pictures of people. The photo check-in (J20) works from the person's own marks on the device and says it is experimental. Revisit only with a validated model and a clinician's view on S24 |
| A waist or photo result adjusting calories when someone does not weigh | A plan that adapts without a scale | J19: the methods cannot tell a real change from noise within a month, and the plan never lowers a target without a weight trend (S14). The check-ins stay a record |
| A reminder or streak for check-ins | More check-ins | S24: body checking is spaced, not encouraged |
| Use wger's database or code | A ready-made open food database | Its code is AGPL-3.0, which cannot be mixed into this repository's licence, and its 3 million ingredients are a copy of Open Food Facts, which the app already reads at the source (checked 2026-12-15) |
| Give the check to an Open Food Facts entry when its arithmetic passes | A check on millions of products at once | Passing arithmetic is not accuracy: in the first reviewed batch 7 of 10 entries differed from their own label photo. The owner asked for checked, not plausible |
| Let the vision model's reading of a label photo be the record | No typing | A model can misread small print; today a misreading only delays a food (photo and typing disagree), it cannot create a wrong verified record by itself |
| Keep the label photos as evidence | A reviewer could re-check later | Storage, and a photo can show more than the label (a hand, a kitchen). The photo is read once and dropped; the stored evidence is the numbers read |
| Relicense Open Food Facts data as MIT in an open dataset | One simple licence | Not allowed: the Open Database License requires the same licence for a derived database |
| A CC BY 4.0 dataset of 3,085 menu items from 50 U.S. restaurant chains (github.com/liadeliyahu11/us-restaurant-nutrition-dataset, published 2026-12-06 by a commercial app) | Chain menus without a paid licence | Found on 2026-12-15 and not examined: its numbers are unchecked against the chains' own published nutrition, and under rules Q1–Q8 they would show without a check until a reviewer compared each one. A lead, not a source yet |
| A paid nutrition data license (current restaurant-chain menus) | Chain menus as they are today | Costs money and binds the app to a vendor's terms; the owner's call |
| A native app | Health-app data, background alarms | The PWA installs from the browser and needs no store review; revisit if watch data becomes a must |

## Known limits

- **The verified check covers little beyond USDA so far.** USDA's 12,887
  common foods and 409,551 U.S. label products carry it; 10 other products
  have been reviewed. Everything else from Open Food Facts shows without a
  check until someone sends it for checking or a reviewer works through it.
- The label-photo reading was tried on three real photos (one match, one
  mismatch, one photo without a table) and behaved correctly each time; its
  error rate on small or curved print has not been measured.
- A verified record's serving and package sizes come from the source record;
  the check covers the per-100 numbers. Its ingredient list is empty unless it
  came from the USDA label or a reviewer read it.
- Verified lookups are cached for five minutes, so a withdrawn food can show
  for that long.
- v2.4.1's bottom-menu fix was checked in headless Chrome at phone size, not
  on a physical iPhone.

- The coach understands English only.
- The intent model was trained on about 4,600 sentences written for it, not
  on real conversations. Add real misunderstandings to
  `tools/portion-daily/nlu-corpus.mjs`.
- The cloud voice depends on Workers AI models that change; if both models
  fail, the app's own wording is shown (that is the design).
- Account sync sends the whole diary as one JSON document (up to about
  1.9 MB). A very large diary is refused with a message to use a backup file;
  compressing the document is the next step if that happens.
- The weekly review needs four weigh-ins a week and 80 % logged days before
  it will lower calories; people who log less get advice to log more.
