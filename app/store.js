// Portion Daily — local store. No DOM, storage injected (localStorage in the app, a Map in tests).
// © All rights reserved, Daniel Alan Bates. https://batesai.org/portion-daily
// No accounts, no server: everything lives under `pd.<profile>.*` in this browser. Profiles never merge.
import { sumEntries, isoDate, addDays } from "./core.js";

export const SCHEMA = 2;

export const memoryStorage = () => {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)),
    removeItem: k => void m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; },
  };
};

const keysOf = storage => { const out = []; for (let i = 0; i < storage.length; i++) out.push(storage.key(i)); return out; };
const parse = (raw, d) => { try { return raw == null ? d : JSON.parse(raw); } catch { return d; } };

// ----- profile registry -----
export const users = {
  list: st => parse(st.getItem("pd.users"), []),
  active: st => st.getItem("pd.activeUser") || null,
  setActive: (st, name) => { st.setItem("pd.activeUser", name); const l = users.list(st); if (!l.includes(name)) st.setItem("pd.users", JSON.stringify([...l, name])); },
  remove: (st, name) => {
    for (const k of keysOf(st)) if (k.startsWith(`pd.${name}.`)) st.removeItem(k);
    const l = users.list(st).filter(u => u !== name); st.setItem("pd.users", JSON.stringify(l));
    if (users.active(st) === name) { l[0] ? st.setItem("pd.activeUser", l[0]) : st.removeItem("pd.activeUser"); }
  },
};

export function makeStore(storage, user) {
  const k = key => `pd.${user}.${key}`;
  const get = (key, d) => parse(storage.getItem(k(key)), d);
  const set = (key, v) => storage.setItem(k(key), JSON.stringify(v));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // v0.1 (live on batesai.org) stored diary entries without ids and with no `carbs`/`fat`/`meal`.
  // Give each legacy entry a stable id on read; the next write persists it.
  const day = date => get("day." + date, []).map((e, i) => (e && e.id ? e : { ...e, id: `legacy-${date}-${i}` }));
  const saveDay = (date, entries) => set("day." + date, entries);

  return {
    user, get, set,
    profile: () => get("profile", null),
    saveProfile(p) { set("profile", p); if (!storage.getItem(k("start"))) set("start", new Date().toISOString()); },
    start: () => get("start", new Date().toISOString()),
    resetStart: () => set("start", new Date().toISOString()),

    day,
    addEntry(date, e) { const entry = { id: uid(), t: Date.now(), ...e }; saveDay(date, [...day(date), entry]); this.bump(e.foodId); return entry; },
    updateEntry(date, id, patch) { saveDay(date, day(date).map(e => (e.id === id ? { ...e, ...patch } : e))); },
    removeEntry(date, id) { saveDay(date, day(date).filter(e => e.id !== id)); },
    copyDay(from, to) {
      const src = day(from).map(e => ({ ...e, id: uid(), t: Date.now() }));
      saveDay(to, [...day(to), ...src]); return src.length;
    },
    range(fromISO, toISO) {
      const out = []; let d = fromISO, guard = 0;
      while (d <= toISO && guard++ < 400) { const entries = day(d); out.push({ date: d, entries, totals: sumEntries(entries) }); d = addDays(d, 1); }
      return out;
    },
    loggedDates() { return keysOf(storage).filter(x => x.startsWith(k("day."))).map(x => x.slice(k("day.").length)).filter(d => day(d).length).sort(); },
    streak(today = isoDate()) {
      let n = 0, d = day(today).length ? today : addDays(today, -1);
      while (day(d).length) { n++; d = addDays(d, -1); }
      return n;
    },

    userFoods: () => get("userFoods", []),
    addUserFood(f) { const food = { source: "user", ...f, id: f.id || "u-" + uid() }; set("userFoods", [food, ...this.userFoods().filter(x => x.id !== food.id)]); return food; },
    removeUserFood(id) { set("userFoods", this.userFoods().filter(f => f.id !== id)); },

    favorites: () => new Set(get("favorites", [])),
    toggleFavorite(id) { const s = this.favorites(); s.has(id) ? s.delete(id) : s.add(id); set("favorites", [...s]); return s.has(id); },
    recent: () => new Map(Object.entries(get("recent", {}))),
    bump(id) { if (!id) return; const r = get("recent", {}); r[id] = (r[id] || 0) + 1; set("recent", r); },

    weights: () => get("weights", []),
    logWeight(date, kg) { const w = this.weights().filter(x => x.date !== date); w.push({ date, kg }); w.sort((a, b) => a.date.localeCompare(b.date)); set("weights", w); },
    removeWeight(date) { set("weights", this.weights().filter(x => x.date !== date)); },

    // v0.1 kept the Open Food Facts opt-in as the raw string "1" under `offOptIn`; honour it once.
    settings: () => ({ theme: "auto", offOptIn: get("offOptIn", null) === 1, providerUrl: "", ...get("settings", {}) }),
    saveSettings(patch) { set("settings", { ...this.settings(), ...patch }); },

    exportAll() {
      const data = {};
      for (const key of keysOf(storage)) if (key.startsWith(`pd.${user}.`)) data[key.slice(`pd.${user}.`.length)] = parse(storage.getItem(key), null);
      return { app: "portion-daily", schema: SCHEMA, user, exported: new Date().toISOString(), data };
    },
    importAll(obj, { replace = true } = {}) {
      if (!obj || obj.app !== "portion-daily" || typeof obj.data !== "object") throw new Error("Not a Portion Daily export");
      if (replace) this.clear();
      for (const [key, v] of Object.entries(obj.data)) storage.setItem(k(key), JSON.stringify(v));
    },
    clear() { for (const key of keysOf(storage)) if (key.startsWith(`pd.${user}.`)) storage.removeItem(key); },
  };
}
