# Farm Hours — Equipment Hour & Service Tracker

A mobile-first, fully-offline Progressive Web App for tracking farm equipment
hour-meter readings and service history. Installs to an Android home screen
like a native app — no app store, no build tooling on the phone.

- **Storage:** IndexedDB, 100% on-device. No server, no accounts, no network
  calls of any kind.
- **Offline:** a service worker caches the whole app shell on first visit, so
  it keeps working with zero connectivity from then on.
- **Export:** CSV export per-equipment or for everything, shared straight into
  Proton Drive / Google Drive / Files / email via the Android share sheet
  (falls back to a plain file download if `navigator.share` isn't available).

## Project structure

```
farm-tracker/
  index.html          Single-page app shell (all screens live here, toggled by JS)
  manifest.json        Web app manifest (installability)
  sw.js                 Service worker (offline caching)
  css/styles.css
  js/db.js             IndexedDB data layer (equipment, log entries, quick notes)
  js/app.js             Routing, rendering, event wiring
  js/export.js           CSV building + Web Share / download
  icons/                 App icons (192/512, plus maskable variants)
  scripts/gen-icons.js    One-off script that generated the icons (no need to re-run)
  scripts/serve.js         Tiny local static server, for development only
```

## Deploying with GitHub Pages (free, HTTPS)

A service worker and "Add to Home Screen" both require HTTPS — you can't just
open `index.html` from disk. GitHub Pages is the simplest free option.

1. **Create a GitHub repo** (via [github.com/new](https://github.com/new)) —
   e.g. `farm-hours`. Public or private both work with Pages.

2. **Push this folder to it.** From inside `farm-tracker/`:

   ```bash
   git init
   git add -A
   git commit -m "Farm Hours PWA"
   git branch -M main
   git remote add origin https://github.com/<your-username>/farm-hours.git
   git push -u origin main
   ```

3. **Enable Pages:** on GitHub, go to the repo's **Settings → Pages**. Under
   "Build and deployment", set **Source** to "Deploy from a branch", pick
   branch `main` and folder `/ (root)`, then **Save**.

4. Wait a minute or two, then your app is live at:

   ```
   https://<your-username>.github.io/farm-hours/
   ```

   (GitHub shows you the exact URL on the same Pages settings screen once
   it's ready.)

Every file here uses **relative paths** on purpose, so it works whether it's
served from a domain root or from a GitHub Pages project subpath like the one
above — no path editing needed.

### Updating later

Whenever you change the app, bump `CACHE_NAME` in [`sw.js`](sw.js) (e.g.
`farm-tracker-v2`) — this forces installed phones to pick up the new version
instead of continuing to serve the old cached copy. Then commit and push:

```bash
git add -A
git commit -m "Update app"
git push
```

## Installing on an Android phone

1. Open the GitHub Pages URL above in **Chrome** on the phone.
2. Tap the **⋮** menu (top right) → **"Add to Home screen"** (sometimes shown
   as **"Install app"**).
3. Confirm the name and tap **Add** / **Install**.
4. A "Farm Hours" icon appears on the home screen. Opening it launches the
   app full-screen, no browser address bar — and it keeps working with the
   phone in airplane mode or with no signal at all (e.g. out in the field or
   barn).

Data lives in the phone's browser storage for that installed app. It's not
synced anywhere automatically — use the CSV export/share button periodically
to back a copy up into Proton Drive, Google Drive, email, etc.

## Local development

No build step. To preview locally:

```bash
node scripts/serve.js
```

Then open `http://localhost:5522`. (The service worker still works over
plain `http://localhost`, since browsers treat localhost as a secure context
— but real deployment needs HTTPS, which GitHub Pages provides automatically.)

## Data model notes

- **Total hours is what you type in** — read it straight off the machine's
  hour meter when you log an entry (the field is pre-filled with the last
  known reading, so you're just dialing it up to what's on the meter now).
  **Hours used is always derived**, shown live as *(total hours you entered) −
  (previous reading)*. Entries form a ledger in the order they were created:
  a new total can't be less than the previous reading or more than the next
  logged reading, which keeps the meter history monotonic. Editing or
  deleting an entry automatically recalculates the derived hours-used for
  entries around it. The entry `date` field is just a record of when the
  work happened (so you can backdate a forgotten entry) — it doesn't reorder
  the ledger.
- Deleting a piece of equipment deletes its log entries too (you're asked to
  confirm first, and told how many entries will go with it).
- Quick-note presets are fully user-editable (Settings — the pencil icon in
  the header). A handful of common defaults are seeded the first time the app
  runs: Oil change, Greased fittings, Filter replaced, Field mowing, Hauling,
  Tire check, Belt inspected, Blades sharpened.
