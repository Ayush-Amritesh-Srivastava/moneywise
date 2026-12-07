# MoneyWise

**A pocket money & savings tracker built for students — no account, no server, no tracking.**

MoneyWise turns the money already moving through a student's life into a clear picture: what came in, what went out, where it went, and exactly how much to set aside each day to reach a savings goal. It runs entirely in the browser and stores everything in `localStorage`.

![MoneyWise dashboard](docs/screenshots/desktop-overview.jpg)

---

## Submission links

> Replace these two placeholders after publishing (see [Deploy to GitHub Pages](#deploy-to-github-pages)).

- **Live app:** `https://YOUR-USERNAME.github.io/moneywise/`
- **Source code:** `https://github.com/YOUR-USERNAME/moneywise`
- **Walkthrough video:** `https://YOUR-VIDEO-LINK` (2–3 minutes, outline below)

---

## Contents

- [What it is](#what-it-is)
- [Quick start](#quick-start)
- [How "multiple individuals, no login" works](#how-multiple-individuals-no-login-works)
- [Required features (F1–F6)](#required-features-f1f6)
- [Bonus features](#bonus-features)
- [Settings, backup & restore](#settings-backup--restore)
- [Smart alerts](#smart-alerts)
- [Screenshots](#screenshots)
- [Data model](#data-model)
- [Validation rules](#validation-rules)
- [Tools & libraries](#tools--libraries)
- [File structure](#file-structure)
- [Deploy to GitHub Pages](#deploy-to-github-pages)
- [Testing checklist](#testing-checklist)
- [Video outline](#video-outline)
- [Privacy & limitations](#privacy--limitations)

---

## What it is

Students usually track money in their head, in a notes app, or not at all. MoneyWise is a focused alternative:

- **Log money in and out in seconds** — amount, direction, category, date, optional note.
- **See the whole picture** — current balance, total received, total spent, spending by category, and an 8-week money-in-vs-out trend.
- **Set one savings goal** — a target amount and a date. MoneyWise calculates the daily amount needed and shows progress.
- **Get plain-English alerts** — for example *"Save ₹55 a day"* or *"Food & snacks are 45% of your spending"*.
- **Build the habit** — no-spend streaks, a monthly budget, 12 badges, and an on-device money coach.
- **Stay in control of the data** — JSON backup download, JSON restore upload, CSV export, and a warning before anything is cleared.

The sample profile, **Kabir**, is deliberately built to match the assignment's worked example: ₹2,200 received, ₹1,300 spent, ₹900 balance, a ₹2,000 goal in 20 days, and food at exactly 45% of spending. All names and records are fictional.

---

## Quick start

No install, no build step, no dependencies to download.

1. Download or clone the folder.
2. Open `index.html` in a modern browser (Chrome, Edge, Firefox, Safari).
3. On first run, choose **Start fresh** or **Add sample profile**.

For the full experience (installable app + offline cache), serve the folder over HTTP:

```bash
cd "MONEY WISELY"
python -m http.server 8080
```

Then open <http://localhost:8080>.

> **Important:** `localStorage` is tied to the exact origin. Data saved at `file:///.../index.html` does **not** appear at `http://localhost:8080` or on the published GitHub Pages site. Pick one URL and stay on it. Use the JSON backup to move between them.

---

## How "multiple individuals, no login" works

The brief requires the app to handle several people without accounts. MoneyWise uses **local profiles**, similar to streaming-service profiles:

- Up to **8 profiles per browser**, each with its own name and emoji.
- Each profile has **completely separate entries, goal, budget, badges and streaks**.
- Switch profiles from:
  - the **profile chip** at the bottom of the desktop sidebar,
  - the **profile pill** in the top bar,
  - **Settings → Profiles → Manage**,
  - or the **"Manage profiles"** button on the Achievements page.
- Anyone using the same device can open any profile. There is **no password and no authentication** — this is profile switching, not security. A shared phone should be treated as shared.
- To move one person's data to another device, download a **JSON backup** on the old device and **upload** it on the new one. There is no cloud sync.

Why not a login? The brief explicitly says no login/sign-up, no backend, and browser storage only. Profiles give each person isolation while keeping that constraint.

---

## Required features (F1–F6)

### F1 — Add an entry with validation

- **Money out / Money in** toggle with separate category sets.
- **Amount** in ₹, numeric keyboard on mobile, max 2 decimal places, must be greater than 0, capped at ₹1,00,00,000.
- **Category** is required and updates when the direction changes.
- **Date** is required, must be a real calendar date, cannot be in the future, and cannot be before 1 Jan 2000.
- **Note** is optional (80 characters).
- Inline error messages, red field states, focus on the first invalid field, and a short shake animation.
- Success toast; the dashboard, history, charts and alerts update immediately.

![Add entry modal](docs/screenshots/desktop-add-entry.jpg)

### F2 — Persistent saved history

- Entries are stored in `localStorage` under `moneywise.state.v1`.
- History is sorted **newest first** by date, then by creation time.
- The list is grouped by day, with the net amount for each day.
- A live summary shows the count, money in, money out and net for the current filter.
- Reloading the page, closing the tab, or restarting the browser keeps everything.

### F3 — Edit and delete with immediate updates

- Hovering/focusing a row reveals **edit** and **delete** actions (always visible on touch layouts).
- Edit reopens the same validated form with existing values and saves in place.
- Delete asks for confirmation with a preview of the entry.
- After deletion, a toast offers **Undo**.
- Totals, balance, category chart, trend, goal progress, alerts, badges and streaks all recalculate on commit.

### F4 — Filter and search

- **Text search** across note, category label and amount.
- **Direction filter:** All / Money in / Money out.
- **Category filter:** all categories for the current data.
- **Exact date range:** From and To date inputs.
- **Quick ranges:** All time, This week, This month, Last 30 days.
- **Clear filters** resets everything.
- Filtering affects the list and its summary; it does not change dashboard totals, which are always all-time unless labelled otherwise.

![Transactions page](docs/screenshots/desktop-transactions.jpg)

### F5 — Savings goal and dashboard

- Goal fields: **name**, **target amount**, **target date**.
- Progress ring and bar, percentage saved, amount remaining, days left, and the required **daily saving**.
- Milestones at 25%, 50%, 75% and 100%.
- Goal status reflects the date: in progress, due today, passed, or complete.
- Confetti when a goal becomes fully funded.
- Dashboard shows:
  - current balance with a 14-day sparkline,
  - total received and total spent,
  - this week's spending versus last week,
  - spending by category donut with legend and shares,
  - money in vs out for the last 8 weeks,
  - recent activity,
  - live smart alerts.

![Goal page](docs/screenshots/desktop-goal.jpg)

**How progress is calculated:** `saved = max(0, total money in − total money out)`. MoneyWise treats the current balance as the amount available for the goal; it does not lock money into a separate savings pot. This is intentionally simple for students and is stated on the goal page. If the balance is negative, progress is 0%.

### F6 — At least two live smart alerts (including date-based)

Alerts are recalculated from the current profile on every render. The two required examples are present:

- **"Save ₹55 a day"** — to reach the ₹2,000 goal in 20 days (by 27 Dec), derived from the goal date.
- **"Food & snacks are 45% of your spending"** — ₹585 of ₹1,300 spent, derived from the category totals.

See [Smart alerts](#smart-alerts) for the full list of rules.

![Insights page](docs/screenshots/desktop-insights.jpg)

---

## Bonus features

### Monthly spending budget

- Optional soft cap per profile.
- Shows spent, remaining, percentage used, days left, and a suggested daily allowance for the rest of the month.
- Alerts at 80% used and when over budget.
- Earns the **Budget boss** badge when spending stays within the cap with at least 5 entries.

### No-spend streak

- Counts consecutive days ending today with **no recorded money-out entry**.
- Also tracks the best streak since the first record.
- A badge at 3 days and another at 7 days.
- Shown as a 4-week heatmap on the Insights page.

> Because the streak is based on recorded data, a day with no entries counts as a no-spend day. Log spending regularly for it to be meaningful.

### 12 savings milestones / badges

| Badge | Requirement |
|---|---|
| 🌱 First step | Log 1 entry |
| 📒 Getting consistent | Log 10 entries |
| 🗂️ Record keeper | Log 25 entries |
| 🪙 First ₹1,000 | Hold a balance of ₹1,000+ |
| 🎯 Goal setter | Create a goal with a date |
| 🌿 Quarter way | Reach 25% of the goal |
| ⛰️ Halfway hero | Reach 50% |
| 🚀 Almost there | Reach 75% |
| 🏆 Goal crusher | Fully fund the goal |
| 🔥 No-spend starter | 3-day no-spend streak |
| 🧘 Zen saver | 7-day no-spend streak |
| 🛡️ Budget boss | Stay within budget with 5+ entries |

Earned badges are persisted per profile in `unlocked`, so they do not disappear if the balance later falls.

![Achievements page](docs/screenshots/desktop-achievements.jpg)

### Money coach

A rule-based, on-device coach generates up to four practical tips from the student's own numbers: the biggest spending lever, goal feasibility, budget pace, streaks and balance. Nothing is sent anywhere.

### Other polish

- **Light and dark themes**, remembered per browser; respects `prefers-color-scheme` on first run.
- **Fully responsive:** sticky sidebar on desktop, 5-tab bottom bar, floating add button and bottom-sheet modals on phones.
- **Accessible:** skip link, semantic landmarks, visible focus states, ARIA labels, `aria-live` summaries and toasts, focus trapping in modals, Escape to close, reduced-motion support.
- **Keyboard shortcuts:** `N` new entry, `/` search, `G` goal, `T` theme, `Esc` close modal.
- **Installable PWA** with a manifest, icon and network-first service worker. Opening `file://` skips the service worker automatically.
- **CSV export** for spreadsheets, with formula-injection protection and a UTF-8 BOM for Excel.
- **Undo** after delete.
- **Confetti** when a goal completes.

![Dark theme](docs/screenshots/desktop-dark.jpg)

---

## Settings, backup & restore

### Where Settings lives

Three ways in:

1. **Sidebar → Settings** (desktop).
2. **Gear icon** in the top bar (desktop and phone).
3. **Achievements → Your data → Settings** link, or the data buttons there.

On mobile, Settings opens as a bottom sheet and scrolls internally.

![Settings modal](docs/screenshots/desktop-settings.jpg)

### The warning before clearing data

MoneyWise has no account and no cloud copy, so the UI is deliberately explicit:

- The **Backup & restore** block always shows an amber warning: *"Before you clear browser data, download a backup file."*
- It also states that clearing site data, uninstalling, or switching devices deletes every profile, entry, goal and budget permanently.
- The **Danger zone** repeats: *"Download a backup first."*
- Pressing **Reset** opens a second confirmation titled **Clear all data?** with:
  - a warning icon and an explanation,
  - a **Download backup** button right inside the confirmation,
  - and a destructive button labelled with the exact number of records, e.g. **Delete 17 entries**.
- Nothing is deleted until that final button is pressed.

The backup status chip shows **No backup yet**, **Backed up today**, **Backed up yesterday**, or **Last backup N days ago**, plus the exact date/time and how many profiles/entries are stored. A backup older than 7 days is flagged amber.

### Downloading a backup

**Settings → Backup & restore → Download backup (JSON)**

- Saves `moneywise-backup-YYYY-MM-DD.json`.
- Contains every profile, entry, goal, budget and unlocked badge, plus the theme.
- Sets `lastBackupAt`, so the app can show when you last backed up.
- The JSON file is the **only** restore format.

### Uploading / restoring

**Settings → Backup & restore → Upload backup file**

1. Pick a `.json` backup (max 5 MB).
2. MoneyWise validates and normalises it.
3. A confirmation preview shows how many profiles and entries will be imported.
4. **Import and replace** swaps the current browser data for the backup.

Uploading **replaces** existing data rather than merging, and the confirmation says so. Use it to restore after clearing or to move to a new device.

### CSV export

**Export records (CSV)** downloads the active profile's records for spreadsheets. CSV is a one-way export and **cannot be re-imported**; use JSON for backup/restore.

---

## Smart alerts

All alerts are derived live from the active profile. Conditions include:

| Alert | Rule |
|---|---|
| Save ₹X a day | Goal has a future date and is not complete; `ceil(remaining / days left)` |
| This target is tight for your income | Daily target is more than 125% of average daily income over 30 days |
| Goal due today | Target date is today |
| Goal date has passed | Target date is before today |
| Goal reached | Balance covers the target |
| Category share | Top spending category and its share of all expenses |
| Budget usage | Under 80%, at/over 80%, or over budget |
| Week comparison | Last 7 days vs the previous 7; shown when the change is at least 10% |
| No-spend streak | 2+ consecutive days with no recorded expense |
| Inactive | No entry for 4+ days |
| Balance warning | Total spending is ahead of income |
| Records up to date | 5+ entries and the latest is recent |

Each alert includes a next step that navigates to the relevant page, opens the relevant form, or applies a category filter.

---

## Screenshots

### Desktop (1280 px)

| Overview | Transactions |
|---|---|
| ![Overview](docs/screenshots/desktop-overview.jpg) | ![Transactions](docs/screenshots/desktop-transactions.jpg) |

| Goal | Insights |
|---|---|
| ![Goal](docs/screenshots/desktop-goal.jpg) | ![Insights](docs/screenshots/desktop-insights.jpg) |

| Achievements | Settings |
|---|---|
| ![Achievements](docs/screenshots/desktop-achievements.jpg) | ![Settings](docs/screenshots/desktop-settings.jpg) |

| Add entry | Profiles |
|---|---|
| ![Add entry](docs/screenshots/desktop-add-entry.jpg) | ![Profiles](docs/screenshots/desktop-profiles.jpg) |

### Mobile (390 px)

| Overview | Transactions | Goal |
|---|---|---|
| ![Mobile overview](docs/screenshots/mobile-overview.jpg) | ![Mobile transactions](docs/screenshots/mobile-transactions.jpg) | ![Mobile goal](docs/screenshots/mobile-goal.jpg) |

| Insights | Achievements | Settings sheet |
|---|---|---|
| ![Mobile insights](docs/screenshots/mobile-insights.jpg) | ![Mobile achievements](docs/screenshots/mobile-achievements.jpg) | ![Mobile settings](docs/screenshots/mobile-settings.jpg) |

---

## Data model

Storage key: `moneywise.state.v1`

```json
{
  "version": 1,
  "theme": "light",
  "active": "p1abcxyz",
  "profiles": [
    {
      "id": "p1abcxyz",
      "name": "Kabir",
      "emoji": "🎒",
      "createdAt": 1796500000000,
      "entries": [
        {
          "id": "e1abcxyz",
          "type": "out",
          "category": "food",
          "amount": 100,
          "date": "2026-12-05",
          "note": "Treat after the test",
          "createdAt": 1796600000000
        }
      ],
      "goal": {
        "name": "Wireless headphones",
        "target": 2000,
        "date": "2026-12-27",
        "createdAt": 1796500000000
      },
      "budget": 3000,
      "unlocked": ["first", "ten", "goal-set"]
    }
  ],
  "createdAt": 1796500000000,
  "lastBackupAt": 1796700000000
}
```

- `type` is `"in"` or `"out"`.
- Dates are local `YYYY-MM-DD` strings, never UTC-shifted.
- Amounts are positive numbers rounded to 2 decimals.
- `goal` and `budget` may be `null`.
- Imported data passes through `normalizeState`, which drops invalid entries, clamps profiles to 8, and caps string/array sizes.
- If storage is unreadable or corrupt, the app starts fresh and offers to import a backup instead of crashing.

**Categories**

- Money in: Pocket money, Gift, Scholarship, Job / tuition, Refund, Other income.
- Money out: Food & snacks, Travel, Books & stationery, Entertainment, Mobile & internet, Clothes, Health, Gifts given, Other.

---

## Validation rules

| Field | Rule |
|---|---|
| Amount | Required; digits with up to 2 decimals; `> 0`; `≤ ₹1,00,00,000` |
| Category | Required; must belong to the selected direction |
| Date | Required; real date; not in the future; not before 2000-01-01 |
| Note | Optional; trimmed; max 80 characters |
| Goal name | Optional label, max 40 characters |
| Goal target | Required; positive number |
| Goal date | Required; valid date |
| Budget | Optional; positive number |
| Profile name | Required; max 28 characters; max 8 profiles |
| Import file | `.json`, max 5 MB, must normalise to a valid state |

Amount input is sanitised as the student types: non-numeric characters are removed, multiple decimal points are collapsed, and decimals are limited to two.

---

## Tools & libraries

Runtime:

| Tool / library | Used for |
|---|---|
| **HTML5** | Semantic app shell, forms, dialog landmarks |
| **CSS3** | Custom properties, Grid, Flexbox, container-free responsive breakpoints, animations |
| **Vanilla JavaScript (ES2017)** | All app logic; no framework |
| **Web Storage API (`localStorage`)** | Persistence of profiles, entries, goals, budgets, badges, theme |
| **Google Fonts — Plus Jakarta Sans** | Brand and UI typeface (the only external runtime request) |
| **Intl.NumberFormat (`en-IN`)** | Indian rupee grouping and formatting |
| **Hand-written SVG** | Icon sprite, donut, bar chart, sparkline, progress rings, heatmap |
| **Web App Manifest** | Installable app metadata, icon, theme colour |
| **Service Worker** | Network-first caching and offline fallback |

No chart library, no UI kit, no state-management library, no npm packages, no bundler, no backend, no database, no analytics, no API keys.

Development and verification:

| Tool | Used for |
|---|---|
| **Python 3.14 + `http.server`** | Local static preview |
| **Chromium** | Desktop and 390 px mobile viewport verification |
| **OpenCode browser automation** | Functional regression checks (add/edit/delete/undo/filter/import/settings) and screenshots |
| **Pillow 13** | Cropping and resizing screenshots for this README |
| **PowerShell 5.1** | Local file operations |

---

## File structure

```text
MONEY WISELY/
├── index.html                 # App shell, pages, icon sprite, script order
├── manifest.webmanifest       # PWA metadata
├── sw.js                      # Network-first service worker
├── README.md
├── assets/
│   ├── icon.svg               # App icon
│   ├── css/
│   │   └── styles.css         # Design system, layout, components, responsive rules
│   └── js/
│       ├── store.js           # State, persistence, calculations, alerts, coach, badges, sample data
│       ├── charts.js          # SVG donut, bars, sparkline, gauge, heatmap
│       ├── ui.js              # Shared UI state, theme, routing, modals, toasts, download, confetti
│       ├── render.js          # Page rendering (state in, HTML out)
│       ├── actions.js         # Entry/goal/budget forms, validation, filters, delete/undo
│       ├── profiles.js        # Welcome, profiles, settings, backup/import/reset
│       └── data.js            # Event wiring, keyboard shortcuts, boot, service worker
└── docs/
    └── screenshots/           # Screenshots used in this README
```

Scripts are plain `<script>` files in dependency order rather than ES modules, so the app also works when opened directly with `file://`.

---

## Deploy to GitHub Pages

The app is static, so no build step is needed.

1. Create a new **public** repository, e.g. `moneywise`.
2. Upload the contents of this folder (keep `index.html` at the repository root). Only the app files, `README.md` and `docs/` are needed.
3. In the repository: **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select branch **main** and folder **/ (root)**, then **Save**.
6. Wait for the deployment, then open `https://YOUR-USERNAME.github.io/moneywise/`.
7. Update the two placeholder links at the top of this README with the live URL and repository URL.
8. Confirm the live URL stays available until **27 December 2026**.

If you use a project page, all asset paths are relative, so no base-path changes are required.

### Updating a deployed version

The service worker is network-first, so a new deployment is picked up when online. If you make breaking asset changes, bump the `?v=` query strings in `index.html` and the cache name in `sw.js` (currently `moneywise-v5`) so old caches are discarded.

---

## Testing checklist

Verified on desktop (1280 px) and mobile (390 px):

| # | Test | Result |
|---|---|---|
| 1 | Add money out with amount, category, date, note | ✅ Appears immediately; totals update |
| 2 | Submit with ₹0, no category, future date | ✅ Inline errors; modal stays open |
| 3 | Reload the page | ✅ Entries, goal, budget and theme persist |
| 4 | Edit an entry | ✅ Row, totals, chart and alerts update |
| 5 | Delete an entry, then Undo | ✅ Entry returns; totals restore |
| 6 | Search by note, category and amount | ✅ Correct filtered list and summary |
| 7 | Filter by direction, category and date range | ✅ Combined filters work |
| 8 | Quick ranges: week / month / 30 days | ✅ Boundaries correct |
| 9 | Set goal target and date | ✅ Daily amount and progress recalculate |
| 10 | Complete a goal | ✅ Confetti and "Goal reached" alert |
| 11 | Set a monthly budget | ✅ Progress, remaining and daily allowance |
| 12 | Create, switch and delete a profile | ✅ Data stays isolated per profile |
| 13 | Download JSON backup | ✅ File saved; status becomes "Backed up today" |
| 14 | Upload JSON backup | ✅ Preview then replace; data restored |
| 15 | Reset flow | ✅ Warning and Download button shown before delete |
| 16 | Achievements | ✅ 6/12 earned with sample data; persisted |
| 17 | Dark theme | ✅ Persists across reload |
| 18 | Mobile layout | ✅ No horizontal overflow; bottom nav and FAB |
| 19 | Keyboard shortcuts and Escape | ✅ Work; focus trapped in modals |
| 20 | Console | ✅ No errors |

The sample profile starts with **17 entries** across 36 days, a ₹2,000 goal 20 days out, and a ₹3,000 monthly budget. Achievements start at 6/12.

---

## Video outline

Target length: **2 minutes 30 seconds**.

| Time | Scene |
|---|---|
| 0:00–0:15 | Open on the dashboard. State the problem: students don't know where their pocket money goes. |
| 0:15–0:40 | Show the no-login profile system. Switch profiles, then add a new one. Explain local-only storage. |
| 0:40–1:05 | Add an entry. Show the category grid, validation errors, then a successful save. Point out the instant dashboard update. |
| 1:05–1:25 | Transactions: search, filter by category and date, edit a row, delete and undo. |
| 1:25–1:50 | Goal page: target, date, ₹55/day, progress ring, milestones, budget. |
| 1:50–2:10 | Insights: "Save ₹55 a day", "Food & snacks are 45% of your spending", coach tips, streak heatmap. |
| 2:10–2:25 | Achievements and badges. |
| 2:25–2:50 | Settings: download a backup, show the warning, open the reset confirmation with **Download backup** before **Delete**. Then mobile view. Close on the live link. |

---

## Privacy & limitations

- **No account, no server, no analytics, no tracking.** Records never leave the browser except when the user explicitly downloads a backup or CSV.
- **The Google Fonts request** is the only external network call. The app falls back to system fonts if it is blocked or offline. Self-host the font file if a fully offline, zero-third-party build is required.
- **Data is origin-scoped.** `file://`, `localhost`, and GitHub Pages each have separate storage.
- **No encryption at rest.** Anyone with access to the browser profile can read the data. Do not store sensitive financial information on a shared device.
- **Profiles are not passwords.** They separate data by person, not by security.
- **Goal progress uses the overall balance**, not a dedicated savings pot. A future version could add "locked savings".
- **No-spend days depend on logging.** Missing expenses make a day look like a no-spend day.
- **Single-device by design.** Cross-device transfer is manual via JSON; there is no sync.
- **Not financial advice.** It is an educational budgeting tool.
- Sample names, amounts and notes are fictional and included only to demonstrate the app.

---

Built for the IAIB 2026 pocket money & savings tracker brief. All UI, charts and logic are original and dependency-free.
