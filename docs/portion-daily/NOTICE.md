# Portion Daily: credits and licences

Portion Daily itself: Copyright (c) 2026 Daniel Bates / Bates LLC. All rights
reserved. PolyForm Noncommercial 1.0.0 with a commercial-use rider; see the
repository's LICENSE.

| Used | From | Terms |
|---|---|---|
| Common foods (`public/portion-daily/js/data/foods-generic.json`) | USDA FoodData Central, SR Legacy and Foundation foods | Public domain (U.S. Government work). Nutrient values are unchanged; plain names and household portions are added by Portion Daily |
| Packaged foods and barcodes (looked up live, not stored in this repository) | Open Food Facts | Open Database License; contents under the Database Contents License. Entries are crowd-sourced |
| Barcode scanning on browsers without a built-in detector (`public/portion-daily/vendor/html5-qrcode.min.js`) | html5-qrcode | Apache License 2.0 |
| Cloud voice (on by default, can be turned off) | Cloudflare Workers AI, open-weight models | Used as a service; no model weights are shipped |

The evidence base (`docs/portion-daily/SCIENCE.md`) cites published research
by author, year, journal and PubMed id. No text from those papers is
reproduced.

The coach's intent model (`public/portion-daily/js/coach/model.json`) was
trained only on sentences written for this project
(`tools/portion-daily/nlu-corpus.mjs`).
