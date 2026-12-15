# Portion Daily: what happens to your data

Portion Daily keeps your diary on your device. Signing in is optional: it uses
the same BatesAI account (Google sign-in, or a BatesAI email and password) as every batesai.org app. Passwords are stored only as a salted, slow hash.

| Data | Where it lives | Leaves the device? |
|---|---|---|
| Food diary, weight, targets, habits, health-check answers, coach conversation | In the browser's storage on this device | No |
| BatesAI account (only if you sign in) | One copy of your whole diary document in your account, so it follows you to other devices | Yes, while you are signed in and sync is on. Remove it any time in More → Backup and data; deleting your BatesAI account deletes it too |
| A food search or a barcode | Brand-name foods are read from index files on the Portion Daily server (the app asks for the file that holds each word, or the file that holds the barcode's range); verified foods (products whose numbers were checked against the label) are asked of the Portion Daily server by the same words or barcode; other packaged foods are asked of Open Food Facts, directly or through the Portion Daily API | Yes: the search words or the barcode, nothing about you. Nothing is logged against a person or device |
| Backup (off unless you turn it on) | A copy of your data under a random device code | Yes, when you turn it on. Delete it any time in More → Backup and data |
| Community (off unless you join) | A display name you choose and weekly counts: days logged, weigh-ins, habit days | Yes, when you join. Never weight, calories or foods |
| Cloud voice for the coach (on by default; turn it off in More → Coach) | Your chat message, the last few messages and the numbers behind the reply go to our server, where a language model (Cloudflare Workers AI) rewords the reply | Yes, while it is on. Not stored. Health-check answers are never sent. Off automatically when the health check is skipped or flags a safety concern |
| "Describe what you ate" on Add, while the cloud voice is on | The words you type in that box go to our server, where a language model (Cloudflare Workers AI) splits them into food names and amounts | Yes, while the cloud voice is on. Not stored. With it off, the words are read on your device only |
| "Snap a photo" on Add, while the cloud voice is on | A small copy of the photo you take (shrunk on your device to at most 768 px) goes to our server, where a vision model (Cloudflare Workers AI) names the foods it sees | Yes, while the cloud voice is on, and only when you take a photo. Not stored. With the cloud voice off, the photo button only explains how to turn it on |
| Offering a packaged food to everyone (only when you tap "Offer it to everyone" or "Check it against your package" and send it) | The product's name, brand, barcode, numbers, portions and ingredients go to our server, with a photo of the nutrition label if you add one. A vision model (Cloudflare Workers AI) reads the numbers off the photo | Yes, when you send it. The photo is not stored. The product record is stored with a one-way code for your device, so the app can tell you the outcome; nothing about you or your diary is sent. Nobody else sees the food until its numbers have been checked against the label; once verified, the product facts are shared with everyone. Refused submissions are deleted after 90 days |
| Body check-ins (off unless you turn one on): waist, measured body fat, photo check-in | On your device, with the rest of your diary. For a photo check-in the two photos are opened on your device only and you place the marks yourself: no person, server or model sees them, they are discarded when you close the screen, and one number (your waist as a share of your height) is kept | The photos: never. The figures are part of your diary, so they follow it: to your account while you are signed in with sync on, and into a backup if you turn backup on. Delete any check-in under History on Progress |

- No advertising, no tracking scripts, no sale of data.
- The API keeps per-day counters to limit abuse. It does not keep what you
  type.
- Messages about medicines, symptoms, pregnancy, eating-disorder behaviors
  and similar topics are answered with fixed text on your device and are not
  sent to any model.
- You can export everything as a file, and erase everything, in
  More → Backup and data.
- Portion Daily gives general wellness guidance. It is not a medical device
  and does not replace advice from a clinician who knows you.

Questions: help@batesai.org
