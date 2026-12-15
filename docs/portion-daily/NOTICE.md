# Portion Daily: credits and licences

Portion Daily itself: Copyright (c) 2026 Daniel Bates / Bates LLC. All rights
reserved. PolyForm Noncommercial 1.0.0 with a commercial-use rider; see the
repository's LICENSE.

| Used | From | Terms |
|---|---|---|
| Common foods and their vitamins (`public/portion-daily/js/data/foods-generic.json`, `foods-micros.json`) | USDA FoodData Central: SR Legacy, Foundation Foods and the survey foods (FNDDS) | Public domain (U.S. Government work, published CC0). Nutrient values and USDA's household portions are unchanged; plain names, a few everyday portions and tidied capitals are added by Portion Daily. Brand and restaurant names in the data belong to their owners and are used only to name the food |
| Brand-name foods and their barcodes, United States (an index built from the download and served from the Portion Daily server; not stored in this repository) | USDA FoodData Central, Branded Foods | Public domain (U.S. Government work, published CC0). Label data as filed by each manufacturer through the USDA Global Branded Food Products Database. Values are unchanged; names are re-capitalised and trimmed by Portion Daily. Brand names belong to their owners and are used only to name the product |
| Other packaged foods and barcodes (looked up live, not stored in this repository) | Open Food Facts | Open Database License; contents under the Database Contents License. Entries are crowd-sourced |
| Barcode scanning on browsers without a built-in detector (`public/portion-daily/vendor/html5-qrcode.min.js`) | html5-qrcode | Apache License 2.0 |
| Cloud voice (on by default, can be turned off) | Cloudflare Workers AI, open-weight models | Used as a service; no model weights are shipped |

The evidence base (`docs/portion-daily/SCIENCE.md`) cites published research
by author, year, journal and PubMed id. No text from those papers is
reproduced.

The coach's intent model (`public/portion-daily/js/coach/model.json`) was
trained only on sentences written for this project
(`tools/portion-daily/nlu-corpus.mjs`).
