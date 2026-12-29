# IRONLOG — personal workout tracker

A mobile-friendly, static browser app for tracking workouts in kilograms, showing training data, and keeping a separate Excel workbook. No framework, external dependencies, API keys, or backend. Your logs are **local to your browser**, not uploaded to GitHub. Export regularly and keep the workbook in a private folder.

## Run locally

From the repository folder run `python -m http.server 8000` and open `http://localhost:8000`. Or publish on GitHub Pages: repository Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save. The repository contains code only; never commit personal logs.

## Use the app

1. Log workout: enter a date and session, then add exercise sections. Each section has separate weight (kg), reps and optional RPE/notes. Every input auto-saves locally as an unfinished draft; close/reopen the site to continue. Tap **Finish & save workout** once to record all completed exercises in history, then start a new session.
2. Dashboard: choose a date window and exercise; see estimated 1RM (Epley, except single reps use actual weight), max weight, volume and personal records. These are training metrics, not predictions of safe lifting loads.
3. History: workouts are grouped by session and exercise. Filter, edit or delete individual recorded sets. Updating a saved set does not erase the active draft.
4. Data & Excel: export a real Excel `.xlsx` file; it contains the `Raw Sets` worksheet. Import the same format to merge records or restore after switching browser/device. JSON backup is also available.

GitHub Pages is static hosting; it cannot continuously update a local workbook in the background. The browser auto-saves unfinished input and completed workouts locally. Excel is only an optional backup or export; no file upload is needed to continue using the same browser. Import is explicit and merges by stable `id` (it does not delete records absent from a workbook). There is no cross-device automatic synchronization. Use the same non-private browser on your phone; clearing site storage can erase local records, so optionally export a backup periodically. Anyone else who opens the public URL gets separate local data. Excel is data only and not published on GitHub.

## Data schema, version 1

One set per row. Fields: `id` (stable unique text), `date` (YYYY-MM-DD, local), `session` (session label), `exercise`, `set` (positive integer), `weight_kg` (decimal, nonnegative), `reps` (positive integer), `rpe` (optional 1–10), `notes` (optional text). Date + session groups workouts. Date + session + exercise groups sets. Keep the header row unchanged when editing a workbook; blank IDs generate new identifiers on import, so preserve existing IDs to avoid duplicates.

## Structure

- `index.html` — accessible layout, navigation and forms.
- `src/style.css` — responsive visual design.
- `src/model.js` — versioned data shape, validation, storage, aggregation.
- `src/draft.js` — persistent multi-exercise draft and idempotent workout completion.
- `src/xlsx.js` — independent OOXML workbook import/export.
- `src/app.js` — UI events, charts, editing and data operations.
- `tests/model.test.js` / `tests/draft.test.js` — model, metrics, and draft unit tests.
- `tests/browser_smoke.py` — phone viewport, local persistence, history editing, Excel import/export and v1 compatibility regression tests.

Test with `npm test` (Node 20+; no install required). For browser regression tests install Python Playwright, openpyxl, and a Chromium browser (`python -m playwright install chromium`), then run `python tests/browser_smoke.py`. Set `IRONLOG_CHROMIUM_PATH` to an existing Chromium executable if needed.
