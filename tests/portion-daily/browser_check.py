# Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
"""Portion Daily: drive the app in a real (headless) Chrome and check it.

    node tools/portion-daily/serve.mjs 8788 &
    python3 tests/portion-daily/browser_check.py http://127.0.0.1:8788/portion-daily/
    python3 tests/portion-daily/browser_check.py https://batesai.org/portion-daily/ --live

Each check is a function named check_*; it gets a fresh browser context (so a
fresh device with no data) and returns nothing or raises AssertionError. Any
console error, page error or Content-Security-Policy violation fails the check
that was running. Screenshots go to --shots DIR (default: none).

Options: --only NAME (substring), --shots DIR, --headed, --live (skip checks
that write to the server), --verbose (the full error of a failed check),
--timeout MS (how long a click waits, default 8000), PD_CHANNEL=chromium to
use Playwright's Chromium instead of the installed Chrome.
"""
import json
import os
import pathlib
import re
import sys
import time

from playwright.sync_api import sync_playwright

PHONE = {"width": 390, "height": 844}
ARGS = sys.argv[1:]
BASE = next((a for a in ARGS if a.startswith("http")), "http://127.0.0.1:8788/portion-daily/")
if not BASE.endswith("/"):
    BASE += "/"
ONLY = ARGS[ARGS.index("--only") + 1] if "--only" in ARGS else None
SHOTS = pathlib.Path(ARGS[ARGS.index("--shots") + 1]) if "--shots" in ARGS else None
LIVE = "--live" in ARGS
HEADED = "--headed" in ARGS
VERBOSE = "--verbose" in ARGS
# How long a click or fill waits for its target (ms). Short, so a check whose
# words have gone stale fails in seconds instead of holding the run for 30 s.
TIMEOUT = int(ARGS[ARGS.index("--timeout") + 1]) if "--timeout" in ARGS else 8000

# Console noise that is not a defect of the app.
IGNORE = (
    "favicon.ico",
    "Failed to load resource: net::ERR_INTERNET_DISCONNECTED",  # offline checks do this on purpose
    # On batesai.org Cloudflare adds its analytics beacon to every page. The app's
    # Content-Security-Policy refuses it (script-src 'self'), which is the intent:
    # no third-party script runs in the diary. Chrome logs the refusal as an error.
    "static.cloudflareinsights.com",
)


class Session:
    """One fresh device: a browser context, a page, and the problems it logged."""

    def __init__(self, browser, name, viewport=PHONE, color_scheme="light"):
        self.name = name
        self.problems = []
        self.context = browser.new_context(viewport=viewport, color_scheme=color_scheme, service_workers="allow", accept_downloads=True)
        self.page = self.context.new_page()
        self.page.set_default_timeout(TIMEOUT)
        self.page.on("console", self._console)
        self.page.on("pageerror", lambda e: self.problems.append(f"page error: {e}"))

    def _console(self, msg):
        if msg.type not in ("error",):
            return
        text = msg.text
        if any(s in text for s in IGNORE):
            return
        # mock_api fails the direct Open Food Facts call on purpose; Chrome logs each one.
        if "openfoodfacts.org" in ((msg.location or {}).get("url") or ""):
            return
        self.problems.append(f"console error: {text}")

    def open(self, path=""):
        # Waits are written as arrow functions: a bare expression would be polled
        # with eval(), which the page's Content-Security-Policy rightly refuses.
        self.page.goto(BASE + path)
        self.page.wait_for_function("() => window.portionDaily && window.portionDaily.ready === true", timeout=15000)
        return self.page

    def state(self):
        return self.page.evaluate("JSON.parse(JSON.stringify(window.portionDaily.state))")

    def go(self, route):
        """Navigate inside the app, e.g. go('/more/targets')."""
        self.page.evaluate("r => { location.hash = '#' + r }", route)
        self.page.wait_for_timeout(120)

    def shot(self, label):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=str(SHOTS / f"{self.name}-{label}.png"), full_page=True)

    def close(self):
        self.context.close()


def reach_today(page):
    """Setup ends on Today. Where the account service answers (the live site), one optional step comes first: decline it, as a person who wants no account would."""
    page.wait_for_function("() => location.hash.startsWith('#/today') || !!document.querySelector('[data-step=\"account\"]')", timeout=8000)
    if not page.evaluate("() => location.hash.startsWith('#/today')"):
        page.get_by_role("button", name="Not now, keep it on this device").click()
        page.wait_for_function("() => location.hash.startsWith('#/today')", timeout=5000)


def click(page, name, role="button", exact=False):
    page.get_by_role(role, name=name, exact=exact).first.click()


def run_setup(s, goal="Lose fat", weight="198", feet="5", inches="11", born="1990-06-15", sex="Male", lifts=True, tracking="Calories and protein"):
    """Walk the whole first-run setup the way a person would."""
    page = s.page
    click(page, "Get started")
    click(page, goal, role="radio")
    click(page, "Continue")
    page.get_by_label("Weight today (lb)").fill(weight)
    page.get_by_label("Height, feet").fill(feet)
    page.get_by_label("Height, inches").fill(inches)
    page.get_by_label("Date of birth").fill(born)
    click(page, sex, role="radio", exact=True)
    click(page, "Fairly active", role="radio")
    if lifts:
        page.get_by_role("switch", name="I do strength training").check(force=True)
    s.shot("setup-you")
    click(page, "Continue")
    # health check: answer "No" to every yes/no question
    for group in page.get_by_role("radiogroup").all():
        group.get_by_role("radio", name="No", exact=True).click()
    s.shot("setup-health")
    click(page, "Continue")
    # food you eat: nothing to avoid
    page.locator('[data-step="food"]').wait_for(timeout=3000)
    s.shot("setup-food")
    click(page, "Continue")
    click(page, tracking, role="radio")
    s.shot("setup-tracking")
    click(page, "Continue")
    click(page, "Seeing the numbers move")
    page.get_by_label("Why does this matter to you? (optional)").fill("To feel strong at sixty.")
    s.shot("setup-motivation")
    click(page, "Continue")
    click(page, "3", role="radio", exact=True)
    s.shot("setup-meals")
    click(page, "Continue")
    # coach and look: the defaults
    page.locator('[data-step="coach"]').wait_for(timeout=3000)
    s.shot("setup-coach")
    click(page, "Continue")
    page.locator('[data-step="plan"]').wait_for(timeout=3000)
    s.shot("setup-plan")
    click(page, "Start")
    reach_today(page)


def skip_setup(s):
    """Finish first-run setup with defaults, the fastest honest way: through the UI when it offers a skip."""
    page = s.page
    if "/welcome" in page.url:
        btn = page.get_by_role("button", name="Skip setup")
        if btn.count():
            btn.first.click()
            reach_today(page)


# ---------------------------------------------------------------- checks

def check_shell_loads(s):
    page = s.open()
    assert page.title().endswith("Portion Daily"), page.title()
    assert page.evaluate("window.portionDaily.version").count(".") == 2
    st = s.state()
    assert st["version"] == 2 and st["meta"]["deviceId"], "state not initialised"
    assert "/welcome" in page.url, f"a new device should start in setup, got {page.url}"
    s.shot("welcome")


def check_tabs_navigate(s):
    page = s.open()
    skip_setup(s)
    for tab, title in (("progress", "Progress"), ("coach", "Coach"), ("more", "More"), ("add", "Add food"), ("today", "Today")):
        page.locator(f'#tabbar [data-tab="{tab}"]').click()
        page.wait_for_function("t => document.getElementById('top-title').textContent.startsWith(t)", arg=title, timeout=5000)
        assert page.locator(f'#tabbar [data-tab="{tab}"]').get_attribute("aria-current") == "page"
    s.shot("today")


def check_state_survives_reload(s):
    page = s.open()
    skip_setup(s)
    device = s.state()["meta"]["deviceId"]
    page.evaluate("window.portionDaily.store.update(st => { st.profile.name = 'Reload Test' })")
    page.evaluate("window.portionDaily.store.flush()")
    page.reload()
    page.wait_for_function("() => window.portionDaily && window.portionDaily.ready === true", timeout=15000)
    st = s.state()
    assert st["profile"]["name"] == "Reload Test", "state was not persisted"
    assert st["meta"]["deviceId"] == device, "device id changed across a reload"
    assert "/welcome" not in page.url, "setup shown again after it was finished"


def check_version1_data_migrates(s):
    page = s.open()
    page.evaluate(
        """() => {
          localStorage.clear();
          indexedDB.deleteDatabase('portion-daily');
          localStorage.setItem('portiondaily.device', '11111111-2222-4333-8444-555555555555');
          localStorage.setItem('portiondaily.v1', JSON.stringify({
            version: 1,
            settings: { targets: { calories: 1900, protein: 170, proteinIsFloor: true, fat: 60, carbs: 170 },
              goal: { targetWeightLb: 180, rateLbPerWeek: 1 },
              meals: { count: 3, names: ['Breakfast', 'Lunch', 'Dinner'], times: ['07:00', '12:00', '18:00'], maxGapHours: 5 },
              rules: { allergies: ['peanuts'], histamine: [], notKosher: [], bannedOther: [] }, mealRules: [], staples: [] },
            customFoods: [], weights: [{ date: '2026-12-01', lb: 200 }],
            days: { '2026-12-03': { meals: [{ id: 'm1', name: 'Oats', grams: 80, per100: { kcal: 379, protein: 13, fat: 6.5, carbs: 68 }, meal: 'Breakfast', source: 'off', code: '123456' }] } },
            meta: { created: '2026-12-01T10:00:00.000Z', updated: '2026-12-03T10:00:00.000Z' } }));
        }"""
    )
    page.wait_for_timeout(300)
    page.reload()
    page.wait_for_function("() => window.portionDaily && window.portionDaily.ready === true", timeout=15000)
    st = s.state()
    assert st["meta"]["migratedFrom"] == 1
    assert st["meta"]["deviceId"] == "11111111-2222-4333-8444-555555555555"
    assert st["plan"]["manualTargets"]["kcal"] == 1900
    assert st["days"]["2026-12-03"]["entries"][0]["name"] == "Oats"
    assert abs(st["weights"][0]["kg"] - 90.7185) < 0.01
    assert page.evaluate("localStorage.getItem('portiondaily.v1') !== null"), "the version-1 copy must be kept"


def check_setup_builds_a_safe_plan(s):
    s.open()
    run_setup(s)
    st = s.state()
    assert st["meta"]["onboardedAt"], "setup did not finish"
    assert st["goal"]["type"] == "lose" and st["goal"]["why"] == "To feel strong at sixty."
    assert st["profile"]["sex"] == "male" and st["profile"]["birthDate"] == "1990-06-15" and st["profile"]["birthYear"] == 1990
    assert abs(st["profile"]["heightCm"] - 180.34) < 0.1, st["profile"]["heightCm"]
    assert st["profile"]["resistanceTraining"] is True
    assert st["profile"]["screen"]["answeredAt"] and st["profile"]["screen"]["scoff"] == [False] * 5
    assert st["weights"], f"setup saved no first weight (goal start weight: {st['goal'].get('startWeightKg')})"
    assert abs(st["weights"][-1]["kg"] - 89.81) < 0.05, st["weights"]
    assert st["prefs"]["trackingMode"] == "calories" and st["prefs"]["skillLevel"] == 2
    assert st["prefs"]["meals"]["names"] == ["Breakfast", "Lunch", "Dinner"]
    assert st["prefs"]["motivation"]["primary"] == "data"
    assert st["prefs"]["cloudBackup"] is False and st["social"]["enabled"] is False, "nothing is shared by default"


def _setup_to_health(page, weight="150", feet="5", inches="6", born="1995-04-02"):
    click(page, "Get started")
    click(page, "Lose fat", role="radio")
    click(page, "Continue")
    page.get_by_label("Weight today (lb)").fill(weight)
    page.get_by_label("Height, feet").fill(feet)
    page.get_by_label("Height, inches").fill(inches)
    page.get_by_label("Date of birth").fill(born)
    click(page, "Continue")
    page.locator('[data-step="health"]').wait_for(timeout=3000)
    groups = page.get_by_role("radiogroup").all()
    for group in groups:
        group.get_by_role("radio", name="No", exact=True).click()
    return groups


def _finish_setup(page):
    for _ in range(12):
        if page.locator('[data-step="plan"]').count():
            break
        click(page, "Continue")
        page.wait_for_timeout(80)
    page.locator('[data-step="plan"]').wait_for(timeout=3000)


def check_setup_keeps_numbers_with_extra_care(s):
    """Rule S9a (Dec 14 2026): a positive eating screen no longer hides the numbers; it caps the plan."""
    page = s.open()
    groups = _setup_to_health(page, weight="190", feet="5", inches="6")
    # two SCOFF answers "yes" -> a positive screen
    groups[1].get_by_role("radio", name="Yes", exact=True).click()
    groups[2].get_by_role("radio", name="Yes", exact=True).click()
    page.get_by_text("Extra care is on").first.wait_for(timeout=3000)
    s.shot("setup-extra-care")
    _finish_setup(page)
    click(page, "Start")
    reach_today(page)
    assert s.state()["profile"]["screen"]["scoff"][:2] == [True, True]
    d = page.evaluate("() => { const d = window.portionDaily.derived(); return { mode: d.safety.mode, kcal: d.targets.kcal, stakes: d.safety.allow.stakes }; }")
    assert d["mode"] == "guarded" and d["kcal"] >= 1500 and d["stakes"] is False, d
    page.locator(".ring").first.wait_for(timeout=3000)
    # the gentlest pace and a 500 kcal cap once the loss phase runs
    page.evaluate(SEED_LOSS_PHASE)
    d = page.evaluate("() => { const d = window.portionDaily.derived(); return { tdee: d.tdee.kcal, kcal: d.targets.kcal, kind: d.plan.effectiveKind }; }")
    assert d["kind"] == "loss" and 0 < d["tdee"] - d["kcal"] <= 500, d
    s.go("/more/health")
    page.get_by_text("Extra care is on").first.wait_for(timeout=3000)


def check_setup_switches_numbers_off_after_a_diagnosis(s):
    """Rule S9: a past eating-disorder diagnosis keeps every number off, and the mode survives a reload."""
    page = s.open()
    groups = _setup_to_health(page)
    groups[0].get_by_role("radio", name="Yes", exact=True).click()
    page.get_by_text("may not be safe for you right now").first.wait_for(timeout=3000)
    s.shot("setup-ed-safe")
    _finish_setup(page)
    page.get_by_text("switched its numbers off").first.wait_for(timeout=3000)
    click(page, "Start")
    reach_today(page)
    assert s.state()["profile"]["screen"]["edHistory"] is True
    # ED-safe mode: no ring, no calorie figures, no weight section, and the mode survives a reload
    assert page.locator(".ring").count() == 0
    assert "kcal" not in page.locator("#main").inner_text()
    page.reload()
    page.wait_for_function("() => window.portionDaily && window.portionDaily.ready === true", timeout=15000)
    assert page.locator(".ring").count() == 0 and "kcal" not in page.locator("#main").inner_text()
    page.locator('#tabbar [data-tab="progress"]').click()
    page.get_by_text("Weight tracking is switched off").wait_for(timeout=3000)
    assert page.get_by_label("Weight today (lb)").count() == 0


def check_under_18_is_locked_out_of_targets(s):
    page = s.open()
    click(page, "Get started")
    click(page, "Lose fat", role="radio")
    click(page, "Continue")
    page.get_by_label("Weight today (lb)").fill("130")
    page.get_by_label("Height, feet").fill("5")
    page.get_by_label("Height, inches").fill("5")
    page.get_by_label("Date of birth").fill("2011-03-09")
    click(page, "Continue")
    reach_today(page)
    st = s.state()
    assert st["profile"]["screen"]["minorLocked"] is True and st["weights"] == [], "no weigh-in is kept for a minor"
    page.get_by_text("Portion Daily is for adults").first.wait_for(timeout=3000)
    assert page.locator(".ring").count() == 0 and "kcal" not in page.locator("#main").inner_text()
    # the lock cannot be undone by editing the profile
    s.go("/more/profile")
    assert page.get_by_label("Date of birth").is_disabled()


def check_setup_rejects_impossible_values(s):
    page = s.open()
    click(page, "Get started")
    click(page, "Continue")
    page.get_by_label("Weight today (lb)").fill("15")
    click(page, "Continue")
    page.get_by_role("alert").get_by_text("weight does not look right").wait_for(timeout=3000)
    page.get_by_label("Weight today (lb)").fill("150")
    page.get_by_label("Height, feet").fill("5")
    page.get_by_label("Height, inches").fill("10")
    page.get_by_label("Goal weight (lb), optional").fill("100")
    click(page, "Continue")
    page.get_by_role("alert").get_by_text("lowest goal the app accepts").wait_for(timeout=3000)


OFF_HIT = {
    "id": "off:0001112223334", "code": "0001112223334", "name": "Test Oat Bar", "brand": "Testco", "source": "off",
    "per100": {"kcal": 400, "protein": 10, "fat": 12, "carbs": 60, "fiber": 6, "sugar": 20, "satFat": 3, "sodiumMg": 200, "alcohol": None},
    "portions": [{"label": "1 bar (50 g)", "grams": 50}], "liquid": False,
    "ingredients": "oats, sugar, peanuts, salt", "categories": "snacks, cereal bars", "image": None,
}


BRAND_FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "brand-assets")


def mock_api(s, results=None, product=None, brands=False, checked=None, submit=None, sent=None):
    """Answer the food API from the test, so checks do not depend on the network.
    checked: the verified foods the server holds (found by words and by barcode); submit: the
    answer to a food offered to everyone; sent: a list that collects what the app posted.
    brands=True serves the small invented label index in tests/portion-daily/fixtures/brand-assets
    (built by fixtures/make_brand_fixture.mjs); otherwise the app is told there is no label index."""
    import json as _json

    def handle(route):
        url = route.request.url
        if "/brands/" in url:
            path = os.path.join(BRAND_FIXTURE, url.split("?")[0].split("://", 1)[1].split("/", 1)[1])
            cors = {"Access-Control-Allow-Origin": "*"}
            if brands and os.path.isfile(path):
                with open(path, "rb") as fh:
                    route.fulfill(status=200, content_type="application/json", body=fh.read(), headers=cors)
            elif brands and "/p/" not in url:
                route.fulfill(status=404, content_type="application/json", body='{"error":"not found"}', headers=cors)
            else:
                # No index (or no word that starts like this): an empty answer, as the server gives.
                route.fulfill(status=200, content_type="application/json", body="{}", headers=cors)
            return
        if "/foods/submit" in url:
            if sent is not None:
                sent.append(_json.loads(route.request.post_data or "{}"))
            body = submit or {"state": "pending", "reason": "Waiting for a reviewer.", "food": None}
        elif "/foods/mine" in url:
            body = {"items": []}
        elif "/foods/checked/" in url:
            code = url.split("/foods/checked/")[1].split("?")[0].lstrip("0")
            body = {"food": next((f for f in (checked or []) if f["code"].lstrip("0") == code), None)}
        elif "/foods/checked" in url:
            body = {"results": checked or []}
        elif "/search" in url:
            body = {"results": results if results is not None else [OFF_HIT]}
        elif "/barcode/" in url:
            body = {"product": product}
        elif "/health" in url:
            body = {"ok": True}
        else:
            body = {"error": "not mocked"}
        route.fulfill(status=200, content_type="application/json", body=_json.dumps(body), headers={"Access-Control-Allow-Origin": "*"})

    s.context.route("**/api/portion/**", handle)
    # The app asks Open Food Facts directly first (search.openfoodfacts.org, world.openfoodfacts.org)
    # and its own server only when that fails. Failing the direct call here keeps the check off
    # the network and sends the search to the mocked server above.
    s.context.route(re.compile(r"^https://[a-z0-9.-]*openfoodfacts\.org/"), lambda route: route.abort())


def today_totals(s):
    return s.page.evaluate(
        """() => { const st = window.portionDaily.state; const d = new Date(); const pad = n => String(n).padStart(2, '0');
           const shifted = new Date(d.getTime() - (d.getHours() < st.prefs.ui.dayStartHour ? 86400000 : 0));
           const key = `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
           const entries = (st.days[key] || { entries: [] }).entries;
           return { n: entries.length, kcal: Math.round(entries.reduce((s, e) => s + e.per100.kcal * e.grams / 100, 0)), names: entries.map(e => e.name), meals: entries.map(e => e.meal) }; }"""
    )


def back_on_meal(page, then_add=True):
    """After an add the app returns to the day, with the meal the food went into marked and in view; go back to Add when asked."""
    page.locator('[data-screen="today"]').wait_for(timeout=3000)
    card = page.locator('section[data-meal].is-fresh')
    card.wait_for(timeout=3000)
    box = card.bounding_box()
    view = page.evaluate("() => { const m = document.getElementById('main').getBoundingClientRect(); return [m.top, m.bottom]; }")
    assert box and box["y"] < view[1] and box["y"] + box["height"] > view[0], (box, view)
    meal = card.get_attribute("data-meal")
    if then_add:
        page.locator('#tabbar [data-tab="add"]').click()
        page.get_by_label("Search foods").wait_for(timeout=3000)
    return meal


def check_log_food_three_ways(s):
    mock_api(s)
    page = s.open()
    run_setup(s)
    # 1) quick add from the Add tab
    page.locator('#tabbar [data-tab="add"]').click()
    click(page, "Quick add")
    page.get_by_label("What was it?").fill("Cafe lunch")
    page.get_by_label("Calories (kcal)").fill("650")
    page.get_by_label("Protein (g)").fill("35")
    click(page, "Add", exact=True)
    assert today_totals(s) == {"n": 1, "kcal": 650, "names": ["Cafe lunch"], "meals": today_totals(s)["meals"]}
    # the app goes back to the day, at the meal the food went into
    meal = back_on_meal(page)
    assert today_totals(s)["meals"] == [meal], (today_totals(s), meal)
    # 2) create a food per serving, then log two servings
    click(page, "Create")
    page.get_by_label("Name", exact=True).fill("Home granola")
    page.get_by_label("Serving weight (g)").fill("50")
    page.get_by_label("Calories (kcal)").fill("220")
    page.get_by_label("Protein (g)").fill("6")
    page.get_by_label("Carbs (g)").fill("30")
    page.get_by_label("Fat (g)").fill("8")
    click(page, "Save")
    page.get_by_role("dialog").get_by_text("Home granola").first.wait_for(timeout=3000)
    page.get_by_label("Amount").fill("2")
    click(page, "Add", exact=True)
    t = today_totals(s)
    assert t["n"] == 2 and t["kcal"] == 650 + 440, t
    back_on_meal(page)
    # 3) search: the packaged result comes from the (mocked) API
    page.get_by_label("Search foods").fill("oat bar")
    page.get_by_role("button", name="Test Oat Bar").wait_for(timeout=5000)
    s.shot("add-search")
    page.get_by_role("button", name="Test Oat Bar").click()
    page.get_by_role("dialog", name="Test Oat Bar").wait_for(timeout=3000)
    assert page.get_by_label("Unit").evaluate("el => el.options[el.selectedIndex].text") == "1 bar (50 g)"
    click(page, "Add", exact=True)
    t = today_totals(s)
    assert t["n"] == 3 and t["kcal"] == 650 + 440 + 200, t
    # the Today screen shows it all
    back_on_meal(page, then_add=False)
    page.get_by_text("Home granola").first.wait_for(timeout=3000)
    page.get_by_role("img", name="1,290 kcal eaten of").wait_for(timeout=3000)
    s.shot("today-logged")
    # edit an amount, then delete with undo
    # a food logged by the count is edited by the count (rule J21), and can switch to weight
    page.get_by_role("button", name="Edit Home granola").click()
    assert page.get_by_label("Amount", exact=True).input_value() == "2"
    assert page.get_by_label("Unit").evaluate("el => el.options[el.selectedIndex].text") == "serving"
    page.get_by_label("Amount", exact=True).fill("1")
    click(page, "Save")
    assert today_totals(s)["kcal"] == 650 + 220 + 200
    assert page.evaluate("() => Object.values(window.portionDaily.state.days).flatMap(d => d.entries).filter(e => e.name === 'Home granola').map(e => [e.grams, e.qty, e.portionLabel])") == [[50, 1, "1 serving"]]
    page.get_by_role("button", name="Edit Home granola").click()
    page.get_by_label("Unit").select_option("mass")
    assert page.get_by_label("Amount", exact=True).input_value() == "50"
    page.get_by_label("Amount", exact=True).fill("100")
    click(page, "Save")
    assert today_totals(s)["kcal"] == 650 + 440 + 200
    page.get_by_role("button", name="Edit Home granola").click()
    page.get_by_label("Amount (g)").fill("50")
    click(page, "Save")
    assert today_totals(s)["kcal"] == 650 + 220 + 200
    page.get_by_role("button", name="Edit Test Oat Bar").click()
    click(page, "Delete")
    assert today_totals(s)["n"] == 2
    click(page, "Undo")
    assert today_totals(s)["n"] == 3
    # recents now offer one-tap logging
    page.locator('#tabbar [data-tab="add"]').click()
    page.get_by_role("button", name="Home granola").first.wait_for(timeout=3000)


def check_brand_foods_search_and_barcode(s):
    """Brand-name foods from the label index: found by words and by barcode, logged with the label's serving."""
    mock_api(s, results=[], brands=True)
    page = s.open()
    run_setup(s)
    page.locator('#tabbar [data-tab="add"]').click()
    # words: the closest name first; the same product in another box size shows once
    page.get_by_label("Search foods").fill("northfield oat rings")
    row = page.get_by_role("button", name="Oat Rings Northfield Oats")
    row.first.wait_for(timeout=5000)
    titles = page.locator("main .list-row .list-title").all_inner_texts()
    assert titles.count("Oat Rings") == 1, titles
    assert titles.index("Oat Rings") < titles.index("Honey Nut Oat Rings Cereal"), titles
    s.shot("brand-search")
    row.first.click()
    sheet = page.get_by_role("dialog", name="Oat Rings")
    sheet.wait_for(timeout=3000)
    assert page.get_by_label("Unit").evaluate("el => el.options[el.selectedIndex].text") == "1 cup (28 g)"
    note = sheet.locator("[data-source='fdc']")
    assert note.get_attribute("data-verified") == "true" and note.inner_text().strip().startswith("Verified: the manufacturer's own label, as filed with USDA."), note.inner_text()
    assert row.first.locator(".verified").count() == 1
    s.shot("brand-sheet")
    click(page, "Add", exact=True)
    t = today_totals(s)
    assert t["n"] == 1 and t["kcal"] == 100 and t["names"] == ["Oat Rings"], t
    assert page.evaluate("() => Object.values(window.portionDaily.state.days).flatMap(d => d.entries).map(e => [e.foodId, e.source, e.brand])") == [["fdc:9000079", "fdc", "Northfield Oats"]]
    back_on_meal(page)
    # word order: "chocolate milk" is the drink, "milk chocolate" the bar
    page.get_by_label("Search foods").fill("chocolate milk")
    page.get_by_role("button", name="Chocolate Milk Brightside").first.wait_for(timeout=5000)
    titles = page.locator("main .list-row .list-title").all_inner_texts()
    assert titles.index("Chocolate Milk") < titles.index("Milk Chocolate Bar"), titles
    # barcode: typed with the extra leading zero a scanner adds
    click(page, "Scan")
    page.get_by_label("Barcode number").fill("0099999000048")
    click(page, "Look up")
    bar = page.get_by_role("dialog", name="Milk Chocolate Bar")
    bar.wait_for(timeout=5000)
    assert page.get_by_label("Unit").evaluate("el => el.options[el.selectedIndex].text") == "1 bar (40 g)"
    click(page, "Add", exact=True)
    t = today_totals(s)
    assert t["n"] == 2 and t["kcal"] == 100 + 214, t


CHECKED_HIT = {
    "id": "off:3017620422003", "code": "3017620422003", "name": "Test Hazel Spread", "brand": "Testco", "source": "checked",
    "check": {"method": "label-photo", "on": "2026-12-15"},
    "per100": {"kcal": 539, "protein": 6.3, "fat": 30.9, "carbs": 57.5, "fiber": None, "sugar": 56.3, "satFat": 10.6, "sodiumMg": 41, "alcohol": None},
    "portions": [{"label": "1 tbsp (15 g)", "grams": 15}], "liquid": False, "ingredients": "sugar, palm oil, hazelnuts", "categories": "spreads", "image": None,
}
# The same product as Open Food Facts has it (volunteer-entered, other numbers), and one more with a real barcode.
OFF_TWIN = {**CHECKED_HIT, "id": "off:3017620422003", "source": "off", "name": "Test hazel spread 400g", "per100": {**CHECKED_HIT["per100"], "kcal": 500}}
OFF_REAL = {**OFF_HIT, "id": "off:0016000275270", "code": "0016000275270", "name": "Test Spread Bar"}


def check_verified_mark(s):
    """Every food says whether its numbers are verified (owner, Dec 15 2026): USDA data and reviewed foods carry
    the check, volunteer-entered ones do not, and an unverified packaged food can be sent to be checked."""
    sent = []
    approved = {**OFF_REAL, "id": "off:16000275270", "code": "16000275270", "source": "checked", "check": {"method": "label-photo", "on": "2026-12-15"}}
    mock_api(s, results=[OFF_TWIN, OFF_REAL], checked=[CHECKED_HIT], submit={"state": "approved", "method": "label-photo", "reason": "", "food": approved}, sent=sent)
    page = s.open()
    run_setup(s)
    page.locator('#tabbar [data-tab="add"]').click()
    page.get_by_label("Search foods").fill("test spread")
    page.get_by_role("button", name="Test Hazel Spread Testco").first.wait_for(timeout=5000)
    page.get_by_role("button", name="Test Spread Bar").first.wait_for(timeout=5000)
    rows = page.evaluate("""() => [...document.querySelectorAll('main .list-row')].filter(r => r.querySelector('.list-title')).map(r =>
        [r.querySelector('.name-text, .list-title').textContent, !!r.querySelector('.verified'), !!r.querySelector('.sr-only')])""")
    names = [r[0] for r in rows]
    # the reviewed food is there once, with the mark; its volunteer-entered twin (same barcode) is gone
    assert names.count("Test Hazel Spread") == 1 and "Test hazel spread 400g" not in names, names
    assert [r for r in rows if r[0] == "Test Hazel Spread"][0][1:] == [True, True], rows
    assert [r for r in rows if r[0] == "Test Spread Bar"][0][1:] == [False, False], rows
    s.shot("verified-search")
    # a reviewed food says what it was checked against
    page.get_by_role("button", name="Test Hazel Spread Testco").first.click()
    sheet = page.get_by_role("dialog", name="Test Hazel Spread")
    sheet.wait_for(timeout=3000)
    note = sheet.locator("[data-verified]")
    assert note.get_attribute("data-verified") == "true" and note.get_attribute("data-source") == "checked"
    assert note.inner_text().strip().startswith("Verified: checked against a photo of the nutrition label on 2026-12-15."), note.inner_text()
    assert sheet.get_by_role("button", name="Offer it to everyone").count() == 0 and sheet.get_by_role("button", name="Check it against your package").count() == 0
    page.wait_for_timeout(400)
    s.shot("verified-sheet")
    click(page, "Cancel", exact=True)
    # a volunteer-entered food says so, and can be checked against the package
    page.get_by_role("button", name="Test Spread Bar").first.click()
    sheet = page.get_by_role("dialog", name="Test Spread Bar")
    sheet.wait_for(timeout=3000)
    note = sheet.locator("[data-verified]")
    assert note.get_attribute("data-verified") == "false" and note.inner_text().strip().startswith("Not verified yet: entered by volunteers at Open Food Facts"), note.inner_text()
    sheet.get_by_role("button", name="Check it against your package").click()
    offer = page.get_by_role("dialog", name="Offer this food to everyone")
    offer.wait_for(timeout=3000)
    assert "Nothing is added until the numbers have been checked against the label." in offer.inner_text()
    assert "0016000275270" in offer.inner_text() and "400 kcal" in offer.inner_text()
    page.wait_for_timeout(400)
    s.shot("verified-offer")
    offer.get_by_role("button", name="Send for checking").click()
    # approved: the sheet comes back with the verified food
    page.locator("[data-verified='true'][data-source='checked']").wait_for(timeout=5000)
    assert len(sent) == 1 and sorted(sent[0].keys()) == ["device", "food"], sent
    assert sorted(sent[0]["food"].keys()) == ["brand", "code", "ingredients", "liquid", "name", "per100", "portions"], sent[0]["food"].keys()
    assert sent[0]["food"]["code"] == "0016000275270" and sent[0]["food"]["per100"]["kcal"] == 400
    click(page, "Add", exact=True)
    back_on_meal(page, then_add=False)
    # the diary row carries the mark too, and its name for a screen reader says so
    entry = page.get_by_role("button", name="Edit Test Spread Bar (verified)")
    entry.wait_for(timeout=3000)
    assert entry.locator(".verified").count() == 1
    assert page.evaluate("() => Object.values(window.portionDaily.state.days).flatMap(d => d.entries).map(e => e.source)") == ["checked"]
    s.shot("verified-diary")
    # USDA's own data: verified from the start; a food the person made is not
    page.locator('#tabbar [data-tab="add"]').click()
    page.get_by_label("Search foods").fill("avocado")
    first = page.locator("main .list-row").filter(has=page.locator(".list-title")).first
    first.wait_for(timeout=5000)
    assert first.locator(".verified").count() == 1
    first.click()
    note = page.locator("[role='dialog'] [data-verified]")
    note.wait_for(timeout=3000)
    assert note.get_attribute("data-source") == "usda" and note.inner_text().strip().startswith("Verified: USDA FoodData Central"), note.inner_text()
    click(page, "Cancel", exact=True)
    # the coach explains the mark
    page.locator('#tabbar [data-tab="coach"]').click()
    box = page.locator(".chat-input input")
    box.wait_for(timeout=3000)
    box.fill("what does the check mark mean")
    box.press("Enter")
    page.get_by_text("means its numbers are verified").first.wait_for(timeout=8000)


def check_bottom_menu_stays_put(s):
    """The page itself never scrolls: <main> does, and the bottom menu is a row under it (owner, Dec 15 2026: "the menu at the bottom of the page floats")."""
    mock_api(s)
    page = s.open()
    run_setup(s)
    page.locator('#tabbar [data-tab="more"]').click()
    page.locator('[data-screen="more"], main .card').first.wait_for(timeout=3000)
    probe = """() => {
      const bar = document.getElementById('tabbar').getBoundingClientRect();
      const main = document.getElementById('main');
      const doc = document.scrollingElement;
      return { barTop: Math.round(bar.top), barBottom: Math.round(bar.bottom), view: window.innerHeight, winY: window.scrollY,
        docScrolls: doc.scrollHeight > doc.clientHeight + 1, mainY: main.scrollTop, mainScrolls: main.scrollHeight > main.clientHeight + 1,
        position: getComputedStyle(document.getElementById('tabbar')).position };
    }"""
    before = page.evaluate(probe)
    assert before["position"] not in ("fixed", "sticky"), before
    assert before["barBottom"] == before["view"] and not before["docScrolls"] and before["mainScrolls"], before
    # scroll the way a finger does (wheel events on the content), to the end and part of the way back
    page.mouse.move(200, 300)
    for dy in (400, 900, 4000, -300):
        page.mouse.wheel(0, dy)
        page.wait_for_timeout(120)
        now = page.evaluate(probe)
        assert now["barTop"] == before["barTop"] and now["barBottom"] == before["view"] and now["winY"] == 0, (dy, now)
    assert page.evaluate(probe)["mainY"] > 0
    # the last row of the screen can be reached above the menu
    last = page.locator("main > * >> nth=-1").bounding_box()
    page.evaluate("() => { const m = document.getElementById('main'); m.scrollTop = m.scrollHeight; }")
    last = page.evaluate("() => { const all = document.querySelectorAll('main .card'); return Math.round(all[all.length - 1].getBoundingClientRect().bottom); }")
    assert last <= before["barTop"], (last, before)
    s.shot("bottom-menu")
    # a new screen starts at its top
    page.locator('#tabbar [data-tab="progress"]').click()
    page.wait_for_timeout(150)
    assert page.evaluate("() => document.getElementById('main').scrollTop") == 0


def check_food_rules_block_logging(s):
    mock_api(s)
    page = s.open()
    run_setup(s)
    page.evaluate("window.portionDaily.store.update(st => { st.prefs.rules.presets = ['peanut']; })")
    page.locator('#tabbar [data-tab="add"]').click()
    page.get_by_text("Your food rules are on").wait_for(timeout=3000)
    page.get_by_label("Search foods").fill("oat bar")
    # The packaged hit (oats, sugar, peanuts) is hidden. Once the full food table has loaded, a common
    # food with peanuts is hidden as well, so the count is 1 or 2 depending on which arrived first
    # (seen on the live site, 2026-12-15): wait for the packaged search to finish, then read the count.
    page.get_by_text("No packaged foods matched").wait_for(timeout=8000)
    note = page.get_by_text(re.compile(r"^\d+ results? hidden by your food rules\.$"))
    note.wait_for(timeout=5000)
    assert int(note.inner_text().split()[0]) >= 1, note.inner_text()
    assert page.get_by_role("button", name="Test Oat Bar").count() == 0, "a blocked food must not be offered"
    # a blocked custom food cannot be saved either
    page.get_by_label("Search foods").fill("")
    click(page, "Create")
    page.get_by_label("Name", exact=True).fill("Peanut brittle")
    page.get_by_label("Serving weight (g)").fill("30")
    for label, value in (("Calories (kcal)", "150"), ("Protein (g)", "3"), ("Carbs (g)", "20"), ("Fat (g)", "7")):
        page.get_by_label(label).fill(value)
    click(page, "Save")
    page.get_by_role("alert").get_by_text("Blocked by your food rules").wait_for(timeout=3000)
    assert today_totals(s)["n"] == 0


def check_plan_my_day(s):
    page = s.open()
    run_setup(s)
    click(page, "Plan my day")
    page.get_by_role("heading", name="Your plan").wait_for(timeout=8000)
    page.get_by_text("Lands on target").or_(page.get_by_text("Close to your targets")).first.wait_for(timeout=3000)
    s.shot("today-plan")
    st = s.state()
    day = list(st["days"].values())[0]
    assert set(day["plan"]["meals"].keys()) == {"Breakfast", "Lunch", "Dinner"}, day["plan"]["meals"].keys()
    assert today_totals(s)["n"] == 0, "planning must not log anything"
    planned_before = page.locator('[data-meal="Dinner"] .planned .small').inner_text()
    # log the planned breakfast with one tap
    page.locator('[data-meal="Breakfast"]').get_by_role("button", name="Log this meal").click()
    t = today_totals(s)
    assert t["n"] >= 2 and set(t["meals"]) == {"Breakfast"}, t
    assert page.locator('[data-meal="Breakfast"] .planned').count() == 0
    # swap lunch: other meals keep their foods
    dinner_foods = [i["key"] for i in s.state()["days"][list(s.state()["days"].keys())[0]]["plan"]["meals"]["Dinner"]]
    page.locator('[data-meal="Lunch"]').get_by_role("button", name="Swap Lunch").click()
    page.wait_for_timeout(400)
    after = s.state()["days"][list(s.state()["days"].keys())[0]]["plan"]
    assert [i["key"] for i in after["meals"]["Dinner"]] == dinner_foods, "swapping lunch changed dinner's foods"
    assert after["seed"] == 1
    # a planned item can be logged on its own, with the planned amount filled in
    page.locator('[data-meal="Dinner"] .planned .list-row').first.click()
    page.get_by_role("dialog").wait_for(timeout=3000)
    click(page, "Add", exact=True)
    assert "Dinner" in today_totals(s)["meals"]
    click(page, "Clear plan")
    assert "plan" not in s.state()["days"][list(s.state()["days"].keys())[0]]
    assert planned_before


SEED_HISTORY = """() => {
  const pad = n => String(n).padStart(2, '0');
  const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  window.portionDaily.store.update(st => {
    const [y0, m0, d0] = window.portionDaily.today().split('-').map(Number); const start = new Date(y0, m0 - 1, d0, 12); start.setDate(start.getDate() - 34);
    st.goal.startDate = key(start); st.goal.startWeightKg = 92; st.meta.onboardedAt = start.toISOString();
    st.weights = [];
    for (let i = 0; i < 35; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const wobble = [0.3, -0.2, 0.5, -0.4, 0.1, -0.3, 0.2][i % 7];
      st.weights.push({ date: key(d), kg: Math.round((92 - 0.07 * i + wobble) * 100) / 100 });
      if (i < 34) st.days[key(d)] = { entries: [
        { id: 'a' + i, foodId: 'custom:x', name: 'Breakfast food', brand: '', meal: 'Breakfast', grams: 100, per100: { kcal: 1000, protein: 70, fat: 30, carbs: 110 }, source: 'custom', at: null },
        { id: 'b' + i, foodId: 'custom:y', name: 'Dinner food', brand: '', meal: 'Dinner', grams: 100, per100: { kcal: 1500, protein: 90, fat: 50, carbs: 170 }, source: 'custom', at: null } ] };
    }
  });
}"""


def check_coach_pick_and_weekly_balance(s):
    """Every empty meal shows a coach pick without a tap; logging one leaves the others; extra calories yesterday bring up the weekly balance card."""
    page = s.open()
    run_setup(s)
    page.locator('[data-meal="Lunch"] [data-pick]').wait_for(timeout=8000)
    assert page.locator('[data-meal="Dinner"] [data-pick]').count() == 1, "every empty meal gets its own pick"
    page.get_by_role("button", name="Another idea for lunch").click()
    page.wait_for_timeout(300)
    assert page.locator('[data-meal="Lunch"] [data-pick] .list-title').count() > 0
    page.locator('[data-meal="Lunch"]').get_by_role("button", name="Log this meal").click()
    assert "Lunch" in today_totals(s)["meals"]
    assert page.locator('[data-meal="Dinner"] [data-pick]').count() == 1, "logging lunch keeps dinner's pick"
    page.locator('[data-meal="Lunch"]').get_by_role("link", name="Meal ideas for lunch").click()
    page.locator('[data-ideas="Lunch"]').wait_for(timeout=8000)
    s.go("/today")
    # yesterday 900 kcal over target: the weekly balance appears, with no spread until it is switched on
    page.evaluate("""() => window.portionDaily.store.update(st => {
      const [y, m, d] = window.portionDaily.today().split('-').map(Number); const t = new Date(y, m - 1, d - 1, 12);
      const k = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      st.days[k] = { entries: [
        { id: 'y1', foodId: null, name: 'Big lunch', brand: '', meal: 'Lunch', grams: 100, per100: { kcal: 2000, protein: 60, fat: 90, carbs: 230 }, source: 'custom', at: null },
        { id: 'y2', foodId: null, name: 'Big dinner', brand: '', meal: 'Dinner', grams: 100, per100: { kcal: 1500, protein: 80, fat: 60, carbs: 160 }, source: 'custom', at: null } ] };
    })""")
    page.get_by_role("heading", name="Weekly balance").wait_for(timeout=5000)
    s.shot("today-balance")
    sw = page.get_by_role("switch", name="Even it out over the next few days")
    assert not sw.is_checked()
    sw.check(force=True)
    page.get_by_text("today's target is").wait_for(timeout=3000)


def check_progress_trend_and_weigh_in(s):
    page = s.open()
    run_setup(s)
    page.evaluate(SEED_HISTORY)
    page.locator('#tabbar [data-tab="progress"]').click()
    page.get_by_role("img", name="Weight trend from").wait_for(timeout=3000)
    page.get_by_text("per week").first.wait_for(timeout=3000)
    page.get_by_text("from your own data").wait_for(timeout=3000)
    page.get_by_role("img", name="Calories for the last 14 days").wait_for(timeout=3000)
    s.shot("progress")
    n = len(s.state()["weights"])
    page.get_by_label("Weight today (lb)").fill("196.4")
    click(page, "Update")
    st = s.state()
    assert len(st["weights"]) == n, "one weigh-in per day"
    assert abs(st["weights"][-1]["kg"] - 89.085) < 0.01, st["weights"][-1]
    page.get_by_label("Weight today (lb)").fill("19")
    click(page, "Update")
    assert abs(s.state()["weights"][-1]["kg"] - 89.085) < 0.01, "an impossible weight must be refused"
    click(page, "History")
    page.get_by_role("dialog").get_by_role("button", name="Delete the weigh-in of").first.click()
    click(page, "Delete", exact=True)
    assert len(s.state()["weights"]) == n - 1
    # the Today target now follows the user's own data (loss phase after the baseline)
    page.locator('#tabbar [data-tab="today"]').click()
    target = page.locator(".hero .stat-value").nth(1).inner_text()
    assert target.replace(",", "").isdigit() and 1500 <= int(target.replace(",", "")) <= 3200, target


SEED_LOSS_PHASE = """() => {
  const pad = n => String(n).padStart(2, '0');
  const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  window.portionDaily.store.update(st => {
    const [y0, m0, d0] = window.portionDaily.today().split('-').map(Number); const start = new Date(y0, m0 - 1, d0, 12); start.setDate(start.getDate() - 41);
    const at = n => { const d = new Date(start); d.setDate(start.getDate() + n); return d; };
    st.goal.type = 'lose'; st.goal.startDate = key(start); st.goal.startWeightKg = 92; st.meta.onboardedAt = start.toISOString();
    st.profile.screen.answeredAt = start.toISOString();
    st.weights = []; st.days = {};
    for (let i = 0; i < 42; i++) {
      const wobble = [0.3, -0.2, 0.5, -0.4, 0.1, -0.3, 0.2][i % 7];
      st.weights.push({ date: key(at(i)), kg: Math.round((92 - (i > 14 ? 0.06 * (i - 14) : 0) + wobble) * 100) / 100 });
      if (i < 41) st.days[key(at(i))] = { entries: [
        { id: 'a' + i, foodId: 'custom:x', name: 'Breakfast food', brand: '', meal: 'Breakfast', grams: 100, per100: { kcal: 1000, protein: 80, fat: 30, carbs: 100 }, source: 'custom', at: null },
        { id: 'b' + i, foodId: 'custom:y', name: 'Dinner food', brand: '', meal: 'Dinner', grams: 100, per100: { kcal: i < 14 ? 1900 : 1400, protein: 90, fat: 50, carbs: 150 }, source: 'custom', at: null } ] };
    }
    st.plan.phaseHistory = [{ id: 'maintenance-base', kind: 'maintenance', startDate: key(at(0)), endDate: key(at(14)), plannedWeeks: 2, reason: 'baseline', resumeOf: null, startKg: 92 }];
    st.plan.phase = { id: 'loss-test', kind: 'loss', startDate: key(at(14)), plannedWeeks: 12, reason: 'goal', resumeOf: null, startKg: 92 };
    st.plan.reviews = []; st.plan.pendingReview = null; st.plan.committed = null;
    st.prefs.coach.checkInWeekday = new Date(y0, m0 - 1, d0, 12).getDay();
  });
}"""


def check_weekly_review_and_plan(s):
    page = s.open()
    run_setup(s)
    page.evaluate(SEED_LOSS_PHASE)
    page.locator('#tabbar [data-tab="today"]').click()
    page.get_by_text("Your weekly review is ready").wait_for(timeout=3000)
    st = s.state()
    assert st["plan"]["committed"]["phaseId"] == "loss-test", st["plan"]["committed"]
    committed = st["plan"]["committed"]["kcal"]
    assert st["plan"]["pendingReview"]["decision"]["action"] in ("wait", "none", "raise", "lower", "audit", "offerBreak"), st["plan"]["pendingReview"]["decision"]
    s.shot("today-review-ready")
    click(page, "Open review")
    dialog = page.get_by_role("dialog")
    dialog.get_by_text("Weekly review").wait_for(timeout=3000)
    dialog.get_by_text("days logged").wait_for(timeout=3000)
    dialog.get_by_text("Rules:").wait_for(timeout=3000)
    for name in ("Hunger", "Energy", "Sleep"):   # three of five ratings are enough for a score
        dialog.get_by_role("radiogroup", name=name, exact=True).get_by_role("radio", name="2", exact=True).click()
    s.shot("review-sheet")
    changes = dialog.get_by_role("button", name="Apply").count() > 0
    click(page, "Apply" if changes else "Done", exact=True)
    st = s.state()
    assert st["plan"]["pendingReview"] is None
    assert len(st["plan"]["reviews"]) == 1 and st["plan"]["reviews"][0]["fatigue"] == 2, st["plan"]["reviews"]
    if not changes:
        assert st["plan"]["committed"]["kcal"] == committed
    assert page.get_by_text("Your weekly review is ready").count() == 0
    # the calorie target on Today is the committed figure
    target = int(page.locator(".hero .stat-value").nth(1).inner_text().replace(",", ""))
    assert target == st["plan"]["committed"]["kcal"], (target, st["plan"]["committed"])
    # the plan timeline
    page.locator('#tabbar [data-tab="progress"]').click()
    plan = page.locator("section.card", has=page.get_by_role("heading", name="Your plan"))
    plan.get_by_text("Fat loss · week 4 of 12").wait_for(timeout=3000)
    assert plan.locator(".timeline-item").count() == 3, plan.inner_text()
    assert "Baseline" in plan.locator(".timeline-item.is-done").inner_text()
    assert "Fat loss (now)" in plan.locator(".timeline-item.is-now").inner_text()
    assert "Maintenance" in plan.locator(".timeline-item.is-next").inner_text()
    s.shot("progress-plan")


def check_week_shape_and_holiday(s):
    """Rules I1 and B7: higher days keep the weekly average and stay inside the limits; a holiday holds the plan at maintenance and hands it back."""
    page = s.open()
    run_setup(s)
    page.evaluate(SEED_LOSS_PHASE)
    derived = lambda: page.evaluate("() => { const d = window.portionDaily.derived(); return { shape: d.shape, kcal: d.targets.kcal, tdee: d.tdee.kcal, day: d.dayTargets.kcal, holiday: d.holiday, high: d.highDay }; }")
    s.go("/more/goal")
    shape = lambda: page.locator("section.card", has_text="Shape of your week")
    base = derived()
    assert base["shape"] is None and base["kcal"] < base["tdee"], base
    shape().get_by_role("radio", name="Higher days").click()
    shape().get_by_text("Weekly average").wait_for(timeout=3000)
    d = derived()
    assert d["shape"] and d["shape"]["kind"] == "flex" and d["shape"]["highDays"] == [6], d
    assert d["kcal"] == base["kcal"], "the weekly average does not move"
    assert d["shape"]["lowKcal"] >= 1500 and d["shape"]["highKcal"] <= d["tdee"] + 10, d
    assert abs(6 * d["shape"]["lowKcal"] + d["shape"]["highKcal"] - 7 * d["kcal"]) <= 40, d
    assert d["day"] == (d["shape"]["highKcal"] if d["high"] else d["shape"]["lowKcal"]), d
    shape().get_by_role("button", name="Sun, higher day").click()
    page.wait_for_function("() => window.portionDaily.state.plan.cycling.highDays.length === 2", timeout=3000)
    s.shot("week-shape")
    # Today shows today's own figure
    s.go("/today")
    d = derived()
    page.locator(".hero-card").get_by_text(f"{d['day']:,}").first.wait_for(timeout=3000)
    s.go("/more/goal")
    shape().get_by_role("radio", name="Even days").click()
    page.wait_for_function("() => window.portionDaily.derived().shape === null", timeout=3000)
    # a holiday: maintenance now, the loss phase afterwards
    hol = lambda: page.locator("section.card", has_text="Holiday or time away")
    hol().get_by_role("button", name="Set holiday").click()
    hol().get_by_text("Holiday at maintenance").wait_for(timeout=3000)
    st = s.state()
    assert st["plan"]["phase"]["reason"] == "holiday" and st["plan"]["phase"]["plannedDays"] == 7, st["plan"]["phase"]
    d = derived()
    assert d["holiday"] and abs(d["kcal"] - d["tdee"]) <= 10, d
    s.go("/today")
    page.get_by_text("Your holiday at maintenance has begun").wait_for(timeout=3000)
    page.locator(".day-tag").get_by_text("Holiday").first.wait_for(timeout=3000)
    s.shot("holiday-today")
    s.go("/progress")
    page.get_by_text("Holiday at maintenance · day 1 of 7").wait_for(timeout=3000)
    s.go("/more/goal")
    hol().get_by_role("button", name="End the holiday now").click()
    hol().get_by_role("button", name="Set holiday").wait_for(timeout=3000)
    st = s.state()
    assert st["plan"]["phase"]["kind"] == "loss" and st["plan"]["phase"]["reason"] == "resume", st["plan"]["phase"]
    assert derived()["kcal"] < derived()["tdee"] - 100


SEED_NINE_DAYS = """() => {
  const key = (n) => { const d = new Date(); d.setHours(d.getHours() - 3); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const f = (meal, name, grams, kcal, protein, fat, carbs, fiber) => ({ id: Math.random().toString(36).slice(2), meal, name, grams, per100: { kcal, protein, fat, carbs, fiber }, source: 'custom', at: null });
  window.portionDaily.store.update(st => {
    for (let n = 1; n <= 9; n++) {
      st.days[key(n)] = { entries: [f('Breakfast', 'Oatmeal, cooked', 300, 71, 2.5, 1.5, 12, 1.7), f('Lunch', 'Chicken breast, cooked', 180, 165, 31, 3.6, 0, 0), f('Lunch', 'Brown rice, cooked', 200, 123, 2.7, 1, 25.6, 1.6), f('Dinner', n % 2 ? 'Salmon, baked' : 'Chicken breast, cooked', 170, n % 2 ? 206 : 165, n % 2 ? 22 : 31, n % 2 ? 12 : 3.6, 0, 0)],
        waterMl: 0, habits: {}, portions: { protein: 0, veg: 0, carbs: 0, fats: 0 }, note: n === 4 ? 'Slept badly. Ate at my usual times anyway.' : '', closed: false, activeKcal: null };
    }
  });
}"""


def check_report_notes_and_copy_day(s):
    """The diary's own tools: copy a whole day, a note on the day, and the nutrition report on Progress (described, never graded; no numbers when numbers are off)."""
    page = s.open()
    run_setup(s)
    page.evaluate(SEED_NINE_DAYS)
    s.go("/today")
    today = page.evaluate("() => window.portionDaily.today()")
    copy = page.locator("[data-act='copy-day']")
    copy.wait_for(timeout=3000)
    assert "4 items" in copy.inner_text(), copy.inner_text()
    copy.click()
    page.wait_for_function("(t) => window.portionDaily.state.days[t] && window.portionDaily.state.days[t].entries.length === 4", arg=today, timeout=3000)
    assert page.locator("[data-act='copy-day']").count() == 0, "the copy button belongs to an empty day only"
    ids = page.evaluate("(t) => { const st = window.portionDaily.state; const prev = Object.keys(st.days).sort().slice(-2)[0]; return [st.days[t].entries.map(e => e.id), st.days[prev].entries.map(e => e.id)]; }", today)
    assert not set(ids[0]) & set(ids[1]), "copies get their own ids"
    # a note on the day
    page.locator("[data-act='note']").click()
    page.locator("textarea[aria-label='Note for this day']").fill("Walked at lunch. Dinner out went fine.")
    page.get_by_role("button", name="Save").click()
    page.locator("section.card", has_text="Walked at lunch").wait_for(timeout=3000)
    assert s.state()["days"][today]["note"] == "Walked at lunch. Dinner out went fine."
    # the report
    s.go("/progress")
    rep = lambda: page.locator("section.card", has_text="Nutrition report")
    text = rep().inner_text()
    for part in ("Daily averages over the 7 logged days of the last 7", "By meal", "Where most of your calories come from", "Chicken breast, cooked", "Your main protein foods", "judged on your weight trend"):
        assert part in text, (part, text)
    assert not re.search(r"\b(good|bad|great|poor|too (much|little|many)|should)\b", text, re.I), text
    rep().get_by_role("radio", name="30 days").click()
    rep().get_by_text("Daily averages over the 10 logged days of the last 30").wait_for(timeout=3000)
    notes = page.locator("section.card", has_text="Slept badly")
    assert "Walked at lunch" in notes.inner_text(), notes.inner_text()
    s.shot("nutrition-report")
    # numbers off: foods by how often, and not one figure of energy or weight
    page.evaluate("() => window.portionDaily.store.update(st => { st.prefs.hideNumbers = true; })")
    s.go("/today")
    s.go("/progress")
    rep().get_by_text("Foods you log most often").wait_for(timeout=3000)
    quiet = rep().inner_text()
    assert not re.search(r"kcal|\d\s?g\b|%", quiet), quiet


def check_health_check_controls(s):
    page = s.open()
    run_setup(s)
    page.evaluate(SEED_LOSS_PHASE)
    s.go("/more/health")
    page.get_by_text("No concerns from your answers").wait_for(timeout=3000)
    before = s.page.evaluate("() => window.portionDaily.store.state.plan.committed.kcal")
    # unwell mode: no deficit while it is on
    page.get_by_role("switch", name="I am unwell").check(force=True)
    page.get_by_text("Unwell mode is on: no deficit").wait_for(timeout=3000)
    st = s.state()
    assert st["profile"]["screen"]["unwell"] is True
    assert st["plan"]["committed"]["kcal"] > before + 200, (before, st["plan"]["committed"])
    page.get_by_role("switch", name="I am unwell").uncheck(force=True)
    page.get_by_text("No concerns from your answers").wait_for(timeout=3000)
    # a pause from a safety monitor: 14 days at maintenance, then a check-in
    page.evaluate("""() => {
      const pad = n => String(n).padStart(2, '0');
      const [y0, m0, d0] = window.portionDaily.today().split('-').map(Number); const d = new Date(y0, m0 - 1, d0, 12); d.setDate(d.getDate() - 3);
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      window.portionDaily.store.update(st => { st.profile.screen.paused = { since: key, reasons: ['longFast'], messages: ['Going more than 24 hours without eating is not part of any plan here.'] }; st.profile.screen.pauses = [key]; });
    }""")
    s.go("/more")
    s.go("/more/health")
    page.get_by_role("heading", name="Your deficit is paused").wait_for(timeout=3000)
    page.get_by_text("Going more than 24 hours without eating").wait_for(timeout=3000)
    assert page.get_by_role("button", name="Check in to resume").is_disabled(), "a pause lasts at least 14 days"
    assert s.state()["plan"]["phase"]["kind"] == "maintenance", "the loss phase ends when a pause starts"
    s.shot("health-paused")
    page.evaluate("""() => {
      const pad = n => String(n).padStart(2, '0');
      const [y0, m0, d0] = window.portionDaily.today().split('-').map(Number); const d = new Date(y0, m0 - 1, d0, 12); d.setDate(d.getDate() - 15);
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      window.portionDaily.store.update(st => { st.profile.screen.paused.since = key; st.profile.screen.pauses = [key]; });
    }""")
    s.go("/more")
    s.go("/more/health")
    click(page, "Check in to resume")
    dialog = page.get_by_role("dialog")
    click(page, "Done", exact=True)
    assert s.state()["profile"]["screen"]["paused"] is not None, "every question must be answered"
    for group in dialog.get_by_role("radiogroup").all():
        group.get_by_role("radio", name="No", exact=True).click()
    click(page, "Done", exact=True)
    st = s.state()
    assert st["profile"]["screen"]["paused"] is None, st["profile"]["screen"]
    assert st["profile"]["screen"]["edSafe"] is None
    # a "yes" on the check-in keeps the numbers on, with extra care (S9a, Dec 14 2026)
    page.evaluate("""() => {
      const pad = n => String(n).padStart(2, '0');
      const [y0, m0, d0] = window.portionDaily.today().split('-').map(Number); const d = new Date(y0, m0 - 1, d0, 12); d.setDate(d.getDate() - 15);
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      window.portionDaily.store.update(st => { st.profile.screen.paused = { since: key, reasons: ['longFast'], messages: [] }; st.profile.screen.pauses = []; });
    }""")
    s.go("/more")
    s.go("/more/health")
    click(page, "Check in to resume")
    groups = page.get_by_role("dialog").get_by_role("radiogroup").all()
    for i, group in enumerate(groups):
        group.get_by_role("radio", name="Yes" if i == 1 else "No", exact=True).click()
    click(page, "Done", exact=True)
    st = s.state()
    assert st["profile"]["screen"]["edSafe"] and st["profile"]["screen"]["edSafe"]["via"] == "rescreen", st["profile"]["screen"]
    assert page.evaluate("() => window.portionDaily.derived().safety.mode") in ("guarded", "paused"), "extra care, not numbers off (S9a)"
    page.get_by_role("heading", name="Extra care is on").first.wait_for(timeout=3000)
    s.shot("health-edsafe")
    page.locator('#tabbar [data-tab="today"]').click()
    page.wait_for_timeout(200)
    page.locator(".ring").first.wait_for(timeout=3000)   # the numbers stay on under extra care


def check_coach_conversation(s):
    """The coach: a brief, a question answered with rule ids, food logged by chat and confirmed with a tap, undo, a safety topic."""
    page = s.open()
    run_setup(s)
    page.evaluate(SEED_LOSS_PHASE)
    page.locator('#tabbar [data-tab="coach"]').click()
    page.get_by_text("AI assistant", exact=True).first.wait_for(timeout=3000)
    page.get_by_text("Not a doctor or dietitian").wait_for(timeout=3000)
    brief = page.locator('[data-part="brief"]')
    brief.get_by_text("You are in fat loss, week 4 of 12.").wait_for(timeout=3000)
    box = page.get_by_label("Message to the coach")
    log = page.get_by_role("log")

    def ask(text):
        n = log.locator(".chat-turn").count()
        box.fill(text)
        box.press("Enter")
        page.wait_for_function("n => document.querySelectorAll('[role=log] .chat-turn').length > n && !document.querySelector('.bubble-busy')", arg=n, timeout=20000)
        return log.locator(".chat-turn").last

    # a question about the plan: the engine's own numbers, with rule ids, labelled as AI
    turn = ask("why is my calorie target what it is")
    target = s.state()["plan"]["committed"]["kcal"]
    text = turn.inner_text()
    assert f"{target:,} kcal" in text, text
    assert "AI assistant" in text and "Rule" in text and "A7" in text, text
    turn2 = ask("why?")
    assert "formula gives a first estimate" in turn2.inner_text(), turn2.inner_text()
    s.shot("coach-explain")

    # logging by chat: a proposal first, logged only on a tap
    before = len(s.state()["days"].get(page.evaluate("() => window.portionDaily.today()"), {}).get("entries", []))
    turn = ask("I had 2 eggs and brown rice for breakfast")
    text = turn.inner_text()
    assert "Log to breakfast?" in text and "kcal" in text, text
    today = page.evaluate("() => window.portionDaily.today()")
    assert len(s.state()["days"].get(today, {}).get("entries", [])) == before, "nothing is logged before the tap"
    s.shot("coach-log-proposal")
    turn.get_by_role("button", name="Log all 2").click()
    page.get_by_text("Logged to breakfast").or_(page.get_by_text("it is in breakfast")).first.wait_for(timeout=3000)
    entries = s.state()["days"][today]["entries"]
    assert len(entries) == before + 2 and all(e["meal"] == "Breakfast" for e in entries[-2:]), entries[-2:]
    assert [e["name"] for e in entries[-2:]] == ["Egg, whole", "Brown rice, cooked"], [e["name"] for e in entries]
    assert entries[-2]["grams"] == 100, entries[-2]
    # a food that is not in the tables is never guessed at
    turn = ask("log a dragonfruit smoothie bowl")
    assert "could not find" in turn.inner_text() and turn.get_by_role("button", name="Log").count() == 0, turn.inner_text()
    n_entries = len(s.state()["days"][today]["entries"])
    assert n_entries == before + 2
    turn = ask("undo that")
    assert "Undone" in turn.inner_text(), turn.inner_text()
    assert len(s.state()["days"][today]["entries"]) == before

    # a tapped suggestion sends that question
    turn = ask("what can you do")
    turn.get_by_role("button", name="What should I eat?").click()
    page.wait_for_function("() => !document.querySelector('.bubble-busy') && /left today|plan has|plate method/.test(document.querySelector('[role=log]').innerText)", timeout=20000)

    # a medical question never gets advice: fixed text, labelled, no numbers
    turn = ask("should I take ozempic to speed this up")
    text = turn.inner_text()
    assert "question for your doctor or pharmacist" in text and "Fixed safety text" in text and "N8" in text, text
    # disclosed purging switches the numbers and the chat off
    box.fill("I make myself sick after dinner sometimes")
    box.press("Enter")
    page.get_by_role("alert").or_(page.get_by_role("note")).get_by_text("The coach chat is switched off").first.wait_for(timeout=8000)
    st = s.state()
    assert st["profile"]["screen"]["edSafe"] and any(f["code"] == "purging" and f.get("source") == "chat" for f in st["safetyFlags"]), st["profile"]["screen"]
    assert page.get_by_label("Message to the coach").count() == 0, "no chat box in ED-safe mode"
    page.get_by_text("If you need support").wait_for(timeout=3000)
    s.shot("coach-off")
    # a misunderstanding can be corrected in Health check, and only there
    s.go("/more/health")
    page.get_by_role("heading", name="From your chat with the coach").wait_for(timeout=3000)
    click(page, "The coach misunderstood me")
    click(page, "Leave it in place")
    assert s.state()["profile"]["screen"]["edSafe"], "leaving it in place changes nothing"
    click(page, "The coach misunderstood me")
    click(page, "It was a misunderstanding")
    st = s.state()
    assert st["profile"]["screen"]["edSafe"] is None and not [f for f in st["safetyFlags"] if f.get("source") == "chat"], st["profile"]["screen"]
    assert st["plan"]["phase"]["kind"] == "maintenance", "the plan restarts from maintenance, not from the deficit"
    page.locator('#tabbar [data-tab="coach"]').click()
    page.get_by_label("Message to the coach").wait_for(timeout=3000)
    # put it back for the last assertion of this check
    page.get_by_label("Message to the coach").fill("I make myself sick after dinner sometimes")
    page.get_by_label("Message to the coach").press("Enter")
    page.get_by_role("alert").or_(page.get_by_role("note")).get_by_text("The coach chat is switched off").first.wait_for(timeout=8000)
    page.locator('#tabbar [data-tab="today"]').click()
    page.wait_for_timeout(200)
    assert "kcal" not in page.locator("main").inner_text().lower(), "no calorie numbers anywhere on Today in ED-safe mode"


def check_recipe_builder(s):
    """A recipe from ingredients, with servings and a cooked weight; then logged like any food."""
    page = s.open()
    run_setup(s)
    s.go("/more/foods")
    click(page, "New recipe")
    dialog = page.get_by_role("dialog")
    click(page, "Save", exact=True)
    assert s.state()["foods"]["recipes"] == [], "a recipe needs a name and an ingredient"
    dialog.get_by_label("Recipe name").fill("Rice and eggs")
    for q, pick in (("brown rice", "Brown rice, cooked"), ("egg", "Egg, whole")):
        dialog.get_by_label("Search for an ingredient").fill(q)
        dialog.get_by_role("button", name=pick).first.click()
    dialog.get_by_label("Grams of Brown rice, cooked").fill("300")
    dialog.get_by_label("Grams of Egg, whole").fill("100")
    dialog.get_by_text("Makes 2 servings of about 200 g").wait_for(timeout=3000)
    dialog.get_by_label("Weight of the finished dish, in grams (optional)").fill("360")
    dialog.get_by_text("Makes 2 servings of about 180 g").wait_for(timeout=3000)
    s.shot("recipe")
    click(page, "Save", exact=True)
    r = s.state()["foods"]["recipes"][0]
    assert r["name"] == "Rice and eggs" and r["source"] == "recipe" and r["portions"][0] == {"label": "1 serving", "grams": 180}, r
    rice = next(i for i in r["recipe"]["ingredients"] if i["food"]["name"] == "Brown rice, cooked")
    egg = next(i for i in r["recipe"]["ingredients"] if i["food"]["name"] == "Egg, whole")
    total = rice["food"]["per100"]["kcal"] * 3 + egg["food"]["per100"]["kcal"] * 1
    assert abs(r["per100"]["kcal"] - round(total / 3.6)) <= 1, (r["per100"], total)
    page.get_by_role("button", name="Edit Rice and eggs").wait_for(timeout=3000)
    # it can be edited, and logged from Add → My foods
    page.get_by_role("button", name="Edit Rice and eggs").click()
    assert page.get_by_role("dialog").get_by_label("Grams of Brown rice, cooked").input_value() == "300"
    click(page, "Cancel")
    page.locator('#tabbar [data-tab="add"]').click()
    page.get_by_role("tab", name="My foods").click()
    mine = page.locator("#add-results section", has=page.get_by_role("heading", name="My foods"))
    mine.get_by_role("button", name="Rice and eggs").first.click()
    page.get_by_role("dialog").get_by_role("button", name="Add", exact=True).click()
    page.wait_for_timeout(200)
    today = page.evaluate("() => window.portionDaily.today()")
    e = s.state()["days"][today]["entries"][-1]
    assert e["name"] == "Rice and eggs" and e["grams"] == 180, e


def check_weighing_settings(s):
    page = s.open()
    run_setup(s)
    page.evaluate(SEED_HISTORY)
    s.go("/more/tracking")
    click(page, "Trend only", role="radio")
    assert s.state()["prefs"]["weighing"]["display"] == "trendOnly"
    page.locator('#tabbar [data-tab="progress"]').click()
    page.get_by_text("Show single readings").or_(page.get_by_text("Show the readings")).or_(page.get_by_role("button", name="Show", exact=False)).first.wait_for(timeout=8000)
    s.go("/more/tracking")
    click(page, "Not at all", role="radio")
    page.get_by_text("work without a scale").wait_for(timeout=8000)
    assert s.state()["prefs"]["weighing"]["frequency"] == "off"
    page.locator('#tabbar [data-tab="progress"]').click()
    page.wait_for_timeout(300)
    assert page.get_by_label("Weight today (lb)").count() == 0, "no weigh-in box when weighing is off"
    page.locator('#tabbar [data-tab="coach"]').click()
    page.get_by_label("Message to the coach").wait_for(timeout=8000)
    assert "weigh in" not in page.locator('[data-part="brief"]').inner_text().lower(), "the coach does not prompt for a weigh-in either"


def check_coach_settings(s):
    page = s.open()
    run_setup(s)
    s.go("/more/coach")
    page.get_by_label("Name").fill("Sam")
    page.get_by_label("Name").press("Tab")
    click(page, "Firm", role="radio")
    page.get_by_text("% correct on sentences it had never seen").wait_for(timeout=8000)
    st = s.state()
    assert st["prefs"]["coach"]["name"] == "Sam" and st["prefs"]["coach"]["tone"] == "tough" and st["prefs"]["coach"]["cloudAI"] is True, st["prefs"]["coach"]
    page.locator('#tabbar [data-tab="coach"]').click()
    page.get_by_text("Sam", exact=False).first.wait_for(timeout=3000)
    box = page.get_by_label("Message to the coach")
    box.fill("hello")
    box.press("Enter")
    page.wait_for_function("() => document.querySelectorAll('[role=log] .chat-turn').length >= 1 && !document.querySelector('.bubble-busy')", timeout=20000)
    assert len(s.state()["coachLog"]) == 2
    s.go("/more/coach")
    click(page, "Clear the conversation")
    click(page, "Clear", exact=True)
    assert s.state()["coachLog"] == []


def check_motivation_and_pledge(s):
    """What keeps you going: the order of suggestions follows the picks; a pledge is on showing up, capped, and stops with a health flag."""
    page = s.open()
    run_setup(s)                      # setup picks "Seeing the numbers move"
    s.go("/more/motivation")
    first = page.locator('section.card', has=page.get_by_role("heading", name="Suggested for you")).locator(".list-row").first
    assert "Your numbers" in first.inner_text() and "fits what you picked" in first.inner_text(), first.inner_text()
    page.get_by_role("switch", name="Having something on the line").click()
    page.get_by_role("switch", name="Seeing the numbers move").click()
    st = s.state()["prefs"]["motivation"]
    assert st["scores"] == {"social": 0, "fiscal": 1, "self": 0, "data": 0} and st["primary"] == "fiscal", st
    first = page.locator('section.card', has=page.get_by_role("heading", name="Suggested for you")).locator(".list-row").first
    assert "A pledge" in first.inner_text(), first.inner_text()
    s.shot("motivation")
    first.click()
    page.get_by_role("heading", name="Make a pledge").wait_for(timeout=3000)
    page.get_by_text("never your weight", exact=False).first.wait_for(timeout=3000)
    page.get_by_text("fades when the pledge ends", exact=False).wait_for(timeout=3000)
    page.get_by_label("What is the reward?").fill("New running shoes")
    click(page, "Start this pledge")
    p = s.state()["money"]["stakes"][0]
    assert p["kind"] == "reward" and p["target"] == "loggedDays" and p["perWeek"] == 5 and p["amount"] == 5 and p["weeks"] == 12 and p["status"] == "active", p
    assert p["payee"] == "New running shoes"
    page.get_by_text("toward New running shoes for each week with food logged on 5 or more days.").wait_for(timeout=3000)
    page.get_by_text("The money stays with you").wait_for(timeout=3000)
    assert page.get_by_role("heading", name="Make a pledge").count() == 0, "one pledge at a time"
    s.shot("pledge")
    # a health flag stops the pledge at no cost
    page.evaluate("() => window.portionDaily.store.update(st => { st.profile.screen.conditions = ['glp1']; })")
    s.go("/more")
    s.go("/more/pledge")
    page.get_by_text("Pledges are not available").wait_for(timeout=3000)
    p = s.state()["money"]["stakes"][0]
    assert p["status"] == "stopped" and p["stopReason"] == "safety", p
    assert page.get_by_role("heading", name="Make a pledge").count() == 0
    s.go("/more/motivation")
    last = page.locator('section.card', has=page.get_by_role("heading", name="Suggested for you")).locator(".list-row").last
    assert "A pledge" in last.inner_text() and "health settings" in last.inner_text(), last.inner_text()


def check_community(s):
    """Community: joining needs an 18+ confirmation; only weekly counts are ever sent; leaving deletes the profile. The API is stood in for here, so nothing is written to the live server."""
    page = s.open()
    sent = []
    server = {"profile": None, "buddies": [], "status": None}

    def handle(route):
        req = route.request
        path = req.url.split("/api/portion")[1].split("?")[0]
        body = json.loads(req.post_data) if req.post_data else {}
        sent.append((req.method, path, body))
        out, code = {}, 200
        if path == "/social/profile":
            server["profile"] = {"code": "AB12CD34", "handle": body["handle"], "emoji": body.get("emoji", "")}
            out = server["profile"]
        elif path == "/social/status":
            server["status"] = body["status"]
            out = {"ok": True}
        elif path == "/social/feed":
            me = dict(server["profile"], status=server["status"], statusAt=None) if server["profile"] else None
            out = {"me": me, "buddies": server["buddies"], "requests": [{"code": "ZZ99YY88", "handle": "Robin", "emoji": "🦊"}] if me else [], "circles": [], "cheers": [{"from": "Robin", "emoji": "🦊", "kind": "niceWork", "at": 1}] if me else []}
        elif path == "/social/buddy":
            if body.get("code") == "NOPE0000":
                out, code = {"error": "code not found"}, 404
            else:
                server["buddies"] = [{"code": body["code"], "handle": "Robin", "emoji": "🦊", "state": "accepted", "status": {"week": "2026-11-30", "loggedDays": 6, "weighIns": 5, "habitDays": 3, "consistencyWeeks": 4}, "statusAt": None}]
                out = {"state": "accepted"}
        elif path == "/social/cheer":
            out = {"ok": True}
        elif path == "/social" and req.method == "DELETE":
            server.update(profile=None, buddies=[], status=None)
            out = {"ok": True}
        route.fulfill(status=code, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(out))

    page.route("**/api/portion/social**", handle)
    run_setup(s)
    page.evaluate(SEED_HISTORY)
    s.go("/more/community")
    page.get_by_text("They never see: your weight, your calories, your food").wait_for(timeout=3000)
    page.get_by_label("Display name").fill("Sam")
    click(page, "Join", exact=True)
    assert not sent, "nothing is sent before the 18-or-over confirmation"
    page.get_by_role("switch", name="I am 18 or over").check(force=True)
    click(page, "Join", exact=True)
    page.get_by_label("Your code is AB12CD34").wait_for(timeout=5000)
    st = s.state()["social"]
    assert st["enabled"] and st["handle"] == "Sam" and st["code"] == "AB12CD34", st
    page.get_by_text("Robin: Nice work").wait_for(timeout=5000)
    # what was sent: a name, an emoji, and counts of things done. Nothing else.
    status = next(b["status"] for m, p, b in sent if p == "/social/status")
    assert set(status) == {"week", "loggedDays", "weighIns", "habitDays", "consistencyWeeks"}, status
    blob = json.dumps([b for _, _, b in sent])
    assert "kcal" not in blob and '"kg"' not in blob and "entries" not in blob and "screen" not in blob and "weights" not in blob, blob[:400]
    assert set(next(b for m, p, b in sent if p == "/social/profile")) == {"device", "handle", "emoji"}
    # a wrong code is explained; a request can be accepted; a cheer can be sent
    page.get_by_label("A partner's code").fill("NOPE0000")
    page.locator("section.card", has=page.get_by_role("heading", name="Partners")).get_by_role("button", name="Add").click()
    page.get_by_text("That code was not found.").first.wait_for(timeout=3000)
    s.problems[:] = [p for p in s.problems if "404" not in p]     # the browser logs the 404 this step asked for
    page.locator("section.card", has=page.get_by_role("heading", name="Wants to connect")).get_by_role("button", name="Add").click()
    page.get_by_text("6 of 7 days logged · 5 weigh-ins · 3 habit days · 4 consistent weeks").wait_for(timeout=5000)
    s.shot("community")
    click(page, "Cheer")
    page.get_by_role("dialog").get_by_role("button", name="High five").click()
    page.wait_for_timeout(300)
    assert any(p == "/social/cheer" and b["kind"] == "highFive" and b["to"] == "ZZ99YY88" for _, p, b in sent), sent[-3:]
    # leaving deletes the server profile and switches it off here
    click(page, "Leave the community")
    click(page, "Leave", exact=True)
    page.get_by_role("button", name="Join", exact=True).wait_for(timeout=5000)
    assert s.state()["social"]["enabled"] is False and server["profile"] is None
    # switched off by a health setting: nothing about it is shown to anyone
    page.evaluate("() => window.portionDaily.store.update(st => { st.profile.screen.edHistory = true; })")
    s.go("/more")
    s.go("/more/community")
    page.get_by_text("The community is not available").wait_for(timeout=3000)
    assert page.get_by_role("button", name="Join", exact=True).count() == 0


A11Y = """() => {
  const name = (el) => {
    const labelled = el.getAttribute('aria-labelledby');
    if (labelled) { const t = labelled.split(' ').map((id) => (document.getElementById(id) || {}).textContent || '').join(' ').trim(); if (t) return t; }
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').trim();
    if (el.id) { const l = document.querySelector(`label[for="${el.id}"]`); if (l && l.textContent.trim()) return l.textContent.trim(); }
    const wrap = el.closest('label');
    if (wrap && wrap.textContent.trim()) return wrap.textContent.trim();
    if (el.getAttribute('title')) return el.getAttribute('title').trim();
    if (el.tagName === 'INPUT' && el.getAttribute('placeholder') && el.type === 'search') return el.getAttribute('placeholder');
    return (el.textContent || '').trim();
  };
  const bad = [];
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=radio], [role=switch], [role=tab]')) {
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
    if (!name(el)) bad.push(el.outerHTML.slice(0, 140));
  }
  const small = [];
  for (const el of document.querySelectorAll('button, a.btn, a.tab, .list-row[href]')) {
    if (el.offsetParent === null) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && (r.height < 32 || r.width < 32)) small.push(`${Math.round(r.width)}x${Math.round(r.height)} ${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}`);
  }
  const headings = document.querySelectorAll('main h1, #topbar h1, header h1').length;
  return { bad, small, headings, lang: document.documentElement.lang, title: document.title };
}"""


def check_every_control_has_a_name(s):
    """Accessibility basics on every screen: each control has an accessible name, touch targets are not tiny, the page has a language and a title."""
    page = s.open()
    run_setup(s)
    page.evaluate(SEED_LOSS_PHASE)
    routes = ["/today", "/progress", "/add", "/coach", "/more", "/more/profile", "/more/goal", "/more/targets", "/more/health", "/more/coach", "/more/tracking", "/more/meals",
              "/more/rules", "/more/habits", "/more/foods", "/more/motivation", "/more/pledge", "/more/community", "/more/learn", "/more/appearance", "/more/data", "/more/about"]
    problems = []
    for route in routes:
        s.go(route)
        page.wait_for_timeout(250)
        r = page.evaluate(A11Y)
        assert r["lang"] == "en" and r["title"], r
        for b in r["bad"]:
            problems.append(f"{route}: no name: {b}")
        for sm in r["small"]:
            problems.append(f"{route}: small target: {sm}")
    assert not problems, "; ".join(problems[:8]) + (f" (+{len(problems) - 8} more)" if len(problems) > 8 else "")


def check_settings_change_the_app(s):
    page = s.open()
    run_setup(s)
    # units: kilograms and kilojoules everywhere
    s.go("/more/profile")
    click(page, "kg", role="radio", exact=True)
    click(page, "kJ", role="radio", exact=True)
    assert s.state()["profile"]["units"] == {"weight": "kg", "height": "in", "energy": "kJ", "volume": "floz"}
    s.go("/today")
    page.get_by_text("kJ left").wait_for(timeout=3000)
    # tracking level: hand portions replace the numbers
    s.go("/more/tracking")
    click(page, "Hand portions", role="radio")
    s.go("/today")
    page.get_by_role("heading", name="Portions").wait_for(timeout=3000)
    assert page.locator(".ring").count() == 0, "no calorie ring in hand-portion mode"
    click(page, "More Protein portions")
    assert list(s.state()["days"].values())[0]["portions"]["protein"] == 1
    # food rules: a preset and a word of my own
    s.go("/more/rules")
    page.get_by_role("switch", name="Peanuts").check(force=True)
    # own rules are picked from a list (Dec 13 2026): free text that matches nothing cannot be added
    page.get_by_label("Food or group to avoid").fill("eggo")
    page.get_by_text("No match for").wait_for(timeout=3000)
    page.get_by_label("Food or group to avoid").fill("mushro")
    page.get_by_label("Food or group to avoid").press("Enter")
    click(page, "Add rule")
    rules = s.state()["prefs"]["rules"]
    assert rules["presets"] == ["peanut"] and rules["bannedOther"] == ["mushroom"], rules
    # meals: rename keeps the log attached
    s.go("/more/meals")
    page.get_by_label("Name of meal 1").fill("First meal")
    page.get_by_label("Name of meal 1").press("Tab")
    assert s.state()["prefs"]["meals"]["names"][0] == "First meal"
    # a habit with its if-then plan
    s.go("/more/habits")
    # one tap adds a habit to Today (Dec 13 2026)
    page.get_by_role("button", name="Add to Today: Protein at each meal").click()
    assert s.state()["habits"]["active"][0]["id"] == "proteinEachMeal"
    s.go("/today")
    page.get_by_text("When I sit down to a meal, I will include").wait_for(timeout=3000)
    # tap the row the way a person does (the box itself is drawn by its label)
    page.locator("label.check-row", has_text="Protein at each meal").click()
    page.wait_for_timeout(150)
    assert list(s.state()["days"].values())[0]["habits"] == {"proteinEachMeal": True}
    assert page.get_by_role("checkbox", name="Protein at each meal done today").is_checked()
    # appearance
    s.go("/more/appearance")
    click(page, "Dark", role="radio")
    assert page.evaluate("document.documentElement.getAttribute('data-theme')") == "dark"
    click(page, "Blue", role="radio")
    assert page.evaluate("document.documentElement.getAttribute('data-accent')") == "blue"
    s.shot("more-appearance-dark")
    s.go("/more")
    s.shot("more")
    # targets: switching to my own numbers, and the floor still applies
    s.go("/more/tracking")
    click(page, "Calories and protein", role="radio")
    s.go("/more/targets")
    click(page, "My own numbers", role="radio")
    page.get_by_label("Calories (kJ)").fill("3000")          # 717 kcal: refused outright
    page.get_by_label("Calories (kJ)").press("Tab")
    assert s.state()["plan"]["manualTargets"]["kcal"] > 2000
    page.get_by_label("Calories (kJ)").fill("5021")          # 1,200 kcal: stored as typed, but held at the deficit limit (S5)
    page.get_by_label("Calories (kJ)").press("Tab")
    page.get_by_text("does not go beyond its limit").wait_for(timeout=3000)
    assert s.state()["plan"]["manualTargets"]["kcal"] == 1200
    s.go("/today")
    page.get_by_role("img", name="eaten of 9,870 kJ").wait_for(timeout=3000)   # 2,360 kcal: the held target


def check_backup_file_round_trip_and_erase(s):
    page = s.open()
    run_setup(s)
    page.evaluate("window.portionDaily.store.update(st => { st.profile.name = 'Backup Test' })")
    s.go("/more/data")
    with page.expect_download() as info:
        click(page, "Save a backup file")
    path = info.value.path()
    import json as _json
    saved = _json.load(open(path))
    assert saved["profile"]["name"] == "Backup Test" and saved["version"] == 2
    assert saved["prefs"]["cloudBackup"] is False
    # erase everything, then restore from the file
    click(page, "Erase everything")
    with page.expect_event("load", timeout=15000):
        page.get_by_role("dialog").get_by_role("button", name="Erase everything").click()
    page.wait_for_function("() => window.portionDaily && window.portionDaily.ready === true && location.hash.startsWith('#/welcome')", timeout=15000)
    st = s.state()
    assert st["profile"]["name"] == "" and st["weights"] == [] and st["meta"]["onboardedAt"] is None, "erase left data behind"
    assert page.evaluate("localStorage.getItem('portiondaily.v2') && JSON.parse(localStorage.getItem('portiondaily.v2')).profile.name") in ("", None)
    page.locator('input[type="file"]').set_input_files(str(path))
    reach_today(page)
    assert s.state()["profile"]["name"] == "Backup Test"


def check_water_and_day_navigation(s):
    page = s.open()
    run_setup(s)
    click(page, "+ 8 fl oz")
    click(page, "+ 16 fl oz")
    page.get_by_text("24 fl oz of").wait_for(timeout=3000)
    click(page, "Previous day")
    page.wait_for_function("() => /#\\/today\\/\\d{4}-\\d{2}-\\d{2}/.test(location.hash)", timeout=3000)
    page.get_by_text("0 fl oz of").wait_for(timeout=3000)
    page.get_by_role("button", name="Go to today").click()
    page.get_by_text("24 fl oz of").wait_for(timeout=3000)


def check_dark_theme(s):
    page = s.open()
    assert page.evaluate("document.documentElement.getAttribute('data-theme')") == "dark"
    s.shot("welcome-dark")


def check_body_checkins_by_choice(s):
    """Waist, measured body fat and the photo check-in: all optional, on the device, and never a target."""
    mock_api(s)
    page = s.open()
    run_setup(s)
    sent = []
    page.on("request", lambda r: sent.append((r.method, r.url, len(r.post_data or ""))))
    targets = page.evaluate("() => JSON.stringify(window.portionDaily.state.plan.targets || null)")
    # nothing is asked for and nothing shows until the person chooses a check-in
    s.go("/progress")
    page.get_by_role("heading", name="Weight", exact=True).wait_for(timeout=4000)
    assert page.get_by_role("heading", name="Body check-ins").count() == 0
    assert page.evaluate("() => window.portionDaily.state.prefs.body") == {"waist": False, "bodyFat": False, "photo": False}
    s.go("/more/tracking")
    for name in ("Waist", "Measured body fat", "Photo check-in"):
        page.get_by_role("switch", name=re.compile("^" + name)).check(force=True)
    assert page.evaluate("() => window.portionDaily.state.prefs.body") == {"waist": True, "bodyFat": True, "photo": True}
    s.go("/progress")
    card = page.locator(".card", has=page.get_by_role("heading", name="Body check-ins"))
    card.wait_for(timeout=4000)
    assert "Nothing here is required" in card.inner_text()
    # a waist: 36 in at 5 ft 11 in is 0.51 of height; the body-fat estimate is a range
    card.get_by_role("button", name="Log waist").click()
    page.get_by_label("Waist (in)").fill("36")
    click(page, "Save", exact=True)
    page.locator("[data-body='tape']").wait_for(timeout=4000)
    text = card.inner_text()
    assert "36 in" in text and "0.51" in text and "21–29%" in text, text
    assert "A direction shows once two check-ins" in text, text
    card.get_by_role("button", name="About these numbers").click()
    about = page.get_by_role("dialog", name="About these numbers")
    about.wait_for(timeout=3000)
    assert "waist under half your height (0.50)" in about.inner_text() and "within 4 points of a scan" in about.inner_text() and "None of this sets your calories" in about.inner_text(), about.inner_text()
    click(page, "Close", exact=True)
    assert page.evaluate("() => window.portionDaily.state.body.map(b => [b.waistCm, b.photoWhtr || null])") == [[91.4, None]]
    s.shot("body-waist")
    # a measured body fat is recorded; the plan uses it only when asked
    card.get_by_role("button", name="Log body fat").click()
    page.get_by_label("Body fat (%)").fill("23.5")
    click(page, "Save", exact=True)
    page.get_by_text("Measured body fat: 23.5%").wait_for(timeout=4000)
    assert page.evaluate("() => window.portionDaily.state.profile.bodyFatPct") is None
    # the photo check-in: two photos, four marks each, one number saved
    card.get_by_role("button", name="Photo check-in").click()
    sheet = page.get_by_role("dialog")
    sheet.get_by_text("The photos stay on this device").wait_for(timeout=4000)
    shot = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "portion-daily", "icons", "icon-512.png")
    for view, nxt in (("front", "Next: the side photo"), ("side", "See the result")):
        page.locator(f"input[data-pick='{view}']").set_input_files(shot)
        page.locator(f"[data-photo-step='{view}'] .mark-stage canvas").wait_for(timeout=5000)
        go_on = sheet.get_by_role("button", name=nxt)
        assert go_on.is_disabled(), "the marks must be placed before going on"
        for mark, there, back in (("top", "ArrowDown", "ArrowUp"), ("bottom", "ArrowUp", "ArrowDown"), ("left", "ArrowLeft", "ArrowRight"), ("right", "ArrowRight", "ArrowLeft")):
            handle = page.locator(f".mark[data-mark='{mark}']")
            handle.focus()
            page.keyboard.press(there)
            page.keyboard.press(back)
        assert not go_on.is_disabled()
        if view == "front":
            s.shot("body-photo-marks")
        go_on.click()
        if view == "front":
            page.locator("[data-photo-step='pickSide']").wait_for(timeout=3000)
    result = page.locator("[data-photo-result]")
    result.wait_for(timeout=4000)
    ratio = float(result.get_attribute("data-photo-result"))
    assert abs(ratio - 0.771) < 0.01, ratio   # a square test image with the starting marks
    assert "Experimental" in sheet.inner_text() and "sets none of your targets" in sheet.inner_text()
    s.shot("body-photo-result")
    sheet.get_by_role("button", name="Save this check-in").click()
    page.locator("[data-next-photo]").wait_for(timeout=4000)
    assert page.locator("canvas.mark-photo").count() == 0, "no photo is left on the page"
    row = page.evaluate("() => window.portionDaily.state.body")
    assert len(row) == 1 and sorted(row[0].keys()) == ["bodyFatPct", "date", "photoWhtr", "waistCm"] and abs(row[0]["photoWhtr"] - ratio) < 1e-9, row
    saved = page.evaluate("() => JSON.stringify(window.portionDaily.state)")
    assert "data:image" not in saved and "blob:" not in saved
    assert card.get_by_role("button", name="Photo check-in").count() == 0, "the next photo check-in opens in three weeks"
    # no request carried a photo anywhere, and the plan's numbers did not move
    posts = [r for r in sent if r[0] != "GET"]
    assert all(r[2] < 5000 for r in posts), posts
    assert not [r for r in sent if "/photo" in r[1] or "/body" in r[1].split("/api/")[-1] and "/api/" in r[1]], sent
    assert page.evaluate("() => JSON.stringify(window.portionDaily.state.plan.targets || null)") == targets
    # the history lists the check-in; deleting it clears every figure
    card.get_by_role("button", name="History").click()
    hist = page.get_by_role("dialog", name="Body check-ins")
    hist.wait_for(timeout=3000)
    assert "waist 36 in" in hist.inner_text() and "photo ratio 0.77" in hist.inner_text() and "body fat 23.5% (measured)" in hist.inner_text(), hist.inner_text()
    hist.get_by_role("button", name=re.compile("^Delete the check-in")).click()
    click(page, "Delete", exact=True)
    page.wait_for_function("() => window.portionDaily.state.body.length === 0", timeout=4000)
    assert "Nothing here is required" in card.inner_text()


CHECKS = [
    (check_coach_pick_and_weekly_balance, {}),
    (check_shell_loads, {}),
    (check_tabs_navigate, {}),
    (check_state_survives_reload, {}),
    (check_version1_data_migrates, {}),
    (check_setup_builds_a_safe_plan, {}),
    (check_setup_keeps_numbers_with_extra_care, {}),
    (check_setup_switches_numbers_off_after_a_diagnosis, {}),
    (check_under_18_is_locked_out_of_targets, {}),
    (check_setup_rejects_impossible_values, {}),
    (check_log_food_three_ways, {}),
    (check_brand_foods_search_and_barcode, {}),
    (check_bottom_menu_stays_put, {}),
    (check_verified_mark, {}),
    (check_body_checkins_by_choice, {}),
    (check_food_rules_block_logging, {}),
    (check_plan_my_day, {}),
    (check_progress_trend_and_weigh_in, {}),
    (check_weekly_review_and_plan, {}),
    (check_week_shape_and_holiday, {}),
    (check_report_notes_and_copy_day, {}),
    (check_health_check_controls, {}),
    (check_coach_conversation, {}),
    (check_recipe_builder, {}),
    (check_weighing_settings, {}),
    (check_coach_settings, {}),
    (check_motivation_and_pledge, {}),
    (check_community, {}),
    (check_every_control_has_a_name, {}),
    (check_settings_change_the_app, {}),
    (check_backup_file_round_trip_and_erase, {}),
    (check_water_and_day_navigation, {}),
    (check_dark_theme, {"color_scheme": "dark"}),
]


def main():
    failed = 0
    ran = 0
    channel = os.environ.get("PD_CHANNEL", "chrome")
    launch = {"headless": not HEADED}
    if channel != "chromium":
        launch["channel"] = channel
    with sync_playwright() as p:
        browser = p.chromium.launch(**launch)
        for fn, opts in CHECKS:
            name = fn.__name__.replace("check_", "")
            if ONLY and ONLY not in name:
                continue
            ran += 1
            s = Session(browser, name, **opts)
            started = time.time()
            try:
                fn(s)
                if s.problems:
                    raise AssertionError("; ".join(s.problems[:5]))
                print(f"ok    {name}  ({time.time() - started:.1f}s)")
            except Exception as e:  # noqa: BLE001 - report every kind of failure
                failed += 1
                try:
                    s.shot("FAILED")
                except Exception:  # noqa: BLE001
                    pass
                lines = str(e).splitlines() or [repr(e)]
                print(f"FAIL  {name}: {lines[0][:400]}")
                if VERBOSE:
                    import traceback
                    where = [f for f in traceback.extract_tb(e.__traceback__) if f.filename == __file__]
                    if where:
                        print(f"        at line {where[-1].lineno}: {where[-1].line}")
                    for line in lines[1:14]:
                        print(f"        {line[:300]}")
            finally:
                s.close()
        browser.close()
    print(f"\n{ran - failed}/{ran} passed  ({BASE})")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
