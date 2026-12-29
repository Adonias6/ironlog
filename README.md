# IRONLOG — personal workout tracker

A mobile-friendly, static browser app for tracking workouts in kilograms, showing training data, and keeping a separate Excel workbook. Static GitHub Pages frontend with Firebase Authentication and Cloud Firestore for private cross-device history. The signed-out app works locally. Real logs are never uploaded to GitHub. No analytics or paid services.

## Run locally

From the repository folder run `python -m http.server 8000` and open `http://localhost:8000`. Or publish on GitHub Pages: repository Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save. The repository contains code only; never commit personal logs.

## Use the app

Sign in with the authorized Google account on your phone and PC. Existing local history merges without overwriting already-synced rows; completed workouts sync automatically. Check the sync status before switching devices. Drafts remain local until finished.

1. Log workout: enter a date and session, then add exercise sections. Each section has separate weight (kg), reps and optional RPE/notes. Every input auto-saves locally as an unfinished draft; close/reopen the site to continue. Tap **Finish & save workout** once to record all completed exercises in history, then start a new session.
2. Dashboard: choose a date window and exercise; see estimated 1RM (Epley, except single reps use actual weight), max weight, volume and personal records. These are training metrics, not predictions of safe lifting loads.
3. History: workouts are grouped by session and exercise. Filter, edit or delete individual recorded sets. Updating a saved set does not erase the active draft.
4. Data & Excel: export a real Excel `.xlsx` file; it contains the `Raw Sets` worksheet. Import the same format to merge records or restore after switching browser/device. JSON backup is also available.

Firebase stores each set separately in an account-scoped collection. A persistent local outbox queues edits while offline and retries upon reconnection. Deleted sets receive tombstones, preventing a stale device from restoring them on import. Changes to different set IDs merge; simultaneous changes to the same set use last server write. Excel remains an optional manual export, not a sync mechanism. Signed-out data stays in the device browser. Signing out hides the account's synced records and does not erase the cloud copy. Use your own trusted device.

## Firebase setup and security

This app is deployed on Firebase's Spark plan. The Firestore database is in European multi-region `eur3`. Google sign-in is restricted at the data layer to the verified owner account, using Firestore rules at `/users/{uid}/sets/{setId}`. The actual owner email must only be configured privately in Firebase's rules console, never in the public repo.

The `firebase/firestore.rules.template` file documents the server rules. Replace the placeholder privately before deployment; the template by itself grants access to nobody. Authentication must be configured for Google and the hosting domain authorized in Firebase settings. The public Firebase SDK configuration identifies the project and is not an administrator credential; rules enforce authorization independently. Do not put service-account keys, credentials, or personal training data into Git.

Rebuild the vendored SDK with `npm ci && npm run build:cloud`; the bundle and its license notices are checked in so GitHub Pages can serve it without a build pipeline.

## Data schema, version 1

One set per row. Fields: `id` (stable unique text), `date` (YYYY-MM-DD, local), `session` (session label), `exercise`, `set` (positive integer), `weight_kg` (decimal, nonnegative), `reps` (positive integer), `rpe` (optional 1–10), `notes` (optional text). Date + session groups workouts. Date + session + exercise groups sets. Keep the header row unchanged when editing a workbook; blank IDs generate new identifiers on import, so preserve existing IDs to avoid duplicates.

## Structure

- `index.html` — accessible layout, navigation and forms.
- `src/style.css` — responsive visual design.
- `src/model.js` — versioned data shape, validation, storage, aggregation.
- `src/draft.js` — persistent multi-exercise draft and idempotent workout completion.
- `src/xlsx.js` — independent OOXML workbook import/export.
- `src/sync-model.js` — account-specific cache, durable pending operations, conflict merging.
- `src/cloud.js` — Firebase Authentication, real-time database listener and offline retry.
- `src/cloud-config.js` / `src/cloud-sdk-entry.js` — browser SDK setup and bundle entry.
- `firebase/firestore.rules.template` — deny-by-default owner-only server rule template.
- `src/app.js` — UI events, charts, editing and data operations.
- `tests/model.test.js`, `tests/draft.test.js`, `tests/sync-model.test.js`, `tests/cloud.test.js` — model, metrics, drafts, conflict handling and simulated cross-device sync unit tests.
- `tests/browser_smoke.py` — phone viewport, local persistence, history editing, Excel import/export and v1 compatibility regression tests.

Test with `npm test` (Node 20+; no install required). For browser regression tests install Python Playwright, openpyxl, and a Chromium browser (`python -m playwright install chromium`), then run `python tests/browser_smoke.py`. Set `IRONLOG_CHROMIUM_PATH` to an existing Chromium executable if needed.

## Sleep tracker (v1.3)

Record bedtime and wake time, waking date, perceived quality (1–5), and optional notes in the Sleep tab. Time in bed is calculated from clock times, with midnight rollover. The seven-day view excludes unlogged dates. Sleep entries are stored separately from workouts, one per waking date, and sync to the same authorized Google account.

Before deploying this version, publish the updated Firestore template with the owner email substituted privately. Existing workout data and Excel exports stay compatible.

## Progression dashboard (v1.4)

Every logged exercise has an individual trend card for the selected date range and metric. Selecting a card opens that exercise's detailed chart. Sleep summary uses the last seven waking dates, excludes missing nights, and only assigns a recovery label after at least three logs. The 7-hour time-in-bed target is based on the [CDC adult sleep-duration guidance](https://www.cdc.gov/sleep/about/index.html), but time in bed is not measured sleep; subjective quality thresholds are application heuristics. The sleep-versus-training scatterplot matches the waking date to the exercise's daily metric, never fills missing days with zero, and does not infer causation.
