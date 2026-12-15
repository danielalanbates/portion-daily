// scripts/import-usda.mjs — Portion Daily
// (c) All rights reserved, Daniel Alan Bates.
// Import USDA FoodData Central (CC0, U.S. public domain) food data into
// app/foods-usda.json, in the app's food shape { id, name, kcal, p, c, f }.
// Reads the downloadable CSV files — NO API key, NO account, NO network.
//
// 1. Download the CSV sets from https://fdc.nal.usda.gov/download-datasets.html
//    (Foundation Foods and SR Legacy), extract them.
// 2. Run: node scripts/import-usda.mjs --input <dir> [--input <dir> ...]
// 3. Review app/foods-usda.json and data/SOURCES.md, then commit them.
//
// Only the four macros the app uses are imported (energy, protein,
// carbohydrate, total fat), per 100 g as published by FDC. Branded foods
// are excluded by default (too noisy/long-tail for a starter food list).
// Node standard library only — no dependencies, no build step.

import { createReadStream, promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FDC_PAGE = "https://fdc.nal.usda.gov/download-datasets.html";

// Resolved from nutrient.csv by (name, unit) — never hard-coded.
// For reference, the FDC nutrient ids are: Energy (kcal) 1008, Protein 1003,
// Carbohydrate, by difference 1005, Total lipid (fat) 1004.
const WANT = [
  ["Energy", "KCAL", "kcal"],
  ["Protein", "G", "p"],
  ["Carbohydrate, by difference", "G", "c"],
  ["Total lipid (fat)", "G", "f"],
];

const USAGE = `Usage:
  node scripts/import-usda.mjs --input <dir> [--input <dir> ...]
    [--out app/foods-usda.json] [--sources data/SOURCES.md]
    [--types foundation_food,sr_legacy_food] [--limit N]

Download the CSV sets first from ${FDC_PAGE}
(Foundation Foods and SR Legacy), extract them, then point --input at
each extracted folder. No API key or account is needed.`;

function parseArgs(argv) {
  const args = { input: [], out: "app/foods-usda.json", sources: "data/SOURCES.md",
    types: ["foundation_food", "sr_legacy_food"], limit: 0 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--input") args.input.push(argv[++i]);
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--sources") args.sources = argv[++i];
    else if (a === "--types") args.types = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--limit") args.limit = parseInt(argv[++i], 10) || 0;
    else if (a === "--help" || a === "-h") { console.log(USAGE); process.exit(0); }
    else { console.error(`Unknown argument: ${a}\n${USAGE}`); process.exit(1); }
  }
  if (!args.input.length) { console.error(`Missing --input.\n${USAGE}`); process.exit(1); }
  return args;
}

// Minimal CSV line parser: handles quoted fields, embedded commas, "" escapes.
function parseCsvLine(line) {
  const out = [];
  let cur = "", inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

// Stream a CSV file; calls onRow(header-mapped object) per data row.
// Returns the number of data rows read.
async function readCsv(file, onRow) {
  const stream = createReadStream(file, { encoding: "utf8" });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let header = null, rows = 0;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line.replace(/^\uFEFF/, ""));
    if (!header) { header = cols; continue; }
    const row = {};
    for (let i = 0; i < header.length; i++) row[header[i]] = cols[i] ?? "";
    rows++;
    await onRow(row);
  }
  return rows;
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

const round1 = (n) => Math.round(n * 10) / 10;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outPath = path.resolve(ROOT, args.out);
  const sourcesPath = path.resolve(ROOT, args.sources);

  // Safety: never overwrite the hand-written starter foods.
  if (outPath === path.resolve(ROOT, "app/foods.json")) {
    console.error("Refusing to overwrite app/foods.json (starter foods). Use --out app/foods-usda.json.");
    process.exit(1);
  }

  // Resolve the four nutrients from nutrient.csv (first input's copy).
  const nutrientIds = new Map(); // field ("kcal"|"p"|"c"|"f") -> nutrient id
  const nutrientFile = path.join(args.input[0], "nutrient.csv");
  try {
    await readCsv(nutrientFile, (row) => {
      for (const [name, unit, field] of WANT) {
        if (row.name === name && row.unit_name === unit) nutrientIds.set(field, row.id);
      }
    });
  } catch (err) {
    console.error(`Cannot read ${nutrientFile}: ${err.message}\nDownload the CSV sets from ${FDC_PAGE} and extract them first.`);
    process.exit(1);
  }
  for (const [, , field] of WANT) {
    if (!nutrientIds.has(field)) {
      console.error(`Nutrient for "${field}" not found in ${nutrientFile}. The FDC column names may have changed — check the file and update WANT.`);
      process.exit(1);
    }
  }

  // Foods of the wanted data types, keyed by fdc_id.
  const foods = new Map();
  const fileStats = [];
  let latestPublication = "";
  for (const dir of args.input) {
    const foodFile = path.join(dir, "food.csv");
    const foodNutrientFile = path.join(dir, "food_nutrient.csv");
    for (const f of [foodFile, nutrientFile, foodNutrientFile]) {
      try { await fs.access(f); } catch {
        console.error(`Missing file: ${f}\nDownload the CSV sets from ${FDC_PAGE} and extract them first.`);
        process.exit(1);
      }
    }
    const rows = await readCsv(foodFile, (row) => {
      if (!args.types.includes(row.data_type)) return;
      foods.set(row.fdc_id, { description: row.description, dataType: row.data_type });
      if (row.publication_date && row.publication_date > latestPublication) latestPublication = row.publication_date;
    });
    fileStats.push({ file: foodFile, rows });
    fileStats.push({ file: nutrientFile, rows: 0 });
    fileStats.push({ file: foodNutrientFile, rows: 0 });
  }

  // Stream food_nutrient.csv; keep only the four macros for wanted foods.
  const values = new Map(); // fdc_id -> { kcal, p, c, f } (partial)
  for (const dir of args.input) {
    const rows = await readCsv(path.join(dir, "food_nutrient.csv"), (row) => {
      const food = foods.get(row.fdc_id);
      if (!food) return;
      const amount = parseFloat(row.amount);
      if (!Number.isFinite(amount)) return;
      for (const [, , field] of WANT) {
        if (row.nutrient_id === nutrientIds.get(field)) {
          if (!values.has(row.fdc_id)) values.set(row.fdc_id, {});
          values.get(row.fdc_id)[field] = amount;
        }
      }
    });
    const stat = fileStats.find((s) => s.file === path.join(dir, "food_nutrient.csv"));
    if (stat) stat.rows = rows;
  }

  const emitted = [];
  for (const [fdcId, food] of foods) {
    const v = values.get(fdcId);
    if (!v || !["kcal", "p", "c", "f"].every((k) => Number.isFinite(v[k]))) continue;
    emitted.push({
      id: `usda-${fdcId}`,
      name: food.description,
      kcal: Math.round(v.kcal),
      p: round1(v.p),
      c: round1(v.c),
      f: round1(v.f),
      source: "usda-fdc",
      fdcId: Number(fdcId),
      dataType: food.dataType,
    });
  }
  emitted.sort((a, b) => a.name.localeCompare(b.name));
  const limited = args.limit > 0 ? emitted.slice(0, args.limit) : emitted;

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(limited, null, 2) + "\n");

  // Provenance: source table + citation.
  const accessed = new Date().toISOString().slice(0, 10);
  const hashRows = [];
  for (const s of fileStats) {
    if (!s.rows) continue;
    hashRows.push(`| \`${path.relative(ROOT, s.file)}\` | \`${await sha256(s.file)}\` | ${s.rows.toLocaleString()} |`);
  }
  const sources = `# Data sources — Portion Daily

Generated by \`scripts/import-usda.mjs\` on ${accessed}. Do not edit by hand;
re-run the script to refresh.

## USDA FoodData Central (imported)

| Item | Value |
|---|---|
| Source | U.S. Department of Agriculture, Agricultural Research Service — FoodData Central |
| Download page | ${FDC_PAGE} |
| Data types | ${args.types.join(", ")} |
| Latest publication date in import | ${latestPublication || "n/a"} |
| License | Public domain (CC0 1.0) — no permission needed; citation below |
| Foods imported | ${limited.length.toLocaleString()} |
| Output | \`${path.relative(ROOT, outPath)}\` |

### Input files

| File | SHA-256 | Rows read |
|---|---|---|
${hashRows.join("\n")}

### Citation

> U.S. Department of Agriculture, Agricultural Research Service.
> FoodData Central. https://fdc.nal.usda.gov/ (accessed ${accessed}).
> Public domain (CC0 1.0).

Notes: values are per 100 g as published by FDC; food names are verbatim
FDC descriptions. Only the four macros the app uses (energy, protein,
carbohydrate, total fat) are imported. Branded foods are excluded by
default — see \`scripts/import-usda.mjs --types\` to change that.

## Open Food Facts (opt-in only, not shipped)

Open Food Facts data is NOT bundled with this repo. It is fetched at
runtime only when the user enables it in the app, and is shown with the
attribution required by the Open Database License (ODbL) 1.0:

> Contains information from Open Food Facts (https://world.openfoodfacts.org),
> which is made available under the Open Database License (ODbL) 1.0.
> © Open Food Facts contributors.
`;
  await fs.mkdir(path.dirname(sourcesPath), { recursive: true });
  await fs.writeFile(sourcesPath, sources);

  console.log(`Foods considered: ${foods.size.toLocaleString()}`);
  console.log(`Foods emitted:   ${limited.length.toLocaleString()}${args.limit > 0 ? ` (limit ${args.limit})` : ""}`);
  console.log(`Wrote ${path.relative(ROOT, outPath)}`);
  console.log(`Wrote ${path.relative(ROOT, sourcesPath)}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
