# JCCCo Daily Shop Board

A landscape digital operations display for **Johnson City Coffee Co.** (`https://jccco-shop-board.vercel.app`), built to run on a shop screen (such as AbleSign) with zero login required on the display.

---

## What Can Break the Board (Quick Checklist)

### 1. Google Tasks → Apps Script (`Code.gs`)
- `CALENDAR_ID` in `Code.gs` is reset, blank, or still on a placeholder instead of `'johnsoncitycoffeeco@gmail.com'`, causing `Error: Calendar not found. Check CALENDAR_ID.` in `syncTasksToPublicCalendar`.
- A task list (such as **Orders**) is missing from `TASK_LISTS` in `Code.gs`, or its emoji/prefix does not match `CATEGORIES` in `public/index.html`.
- The `syncTasksToPublicCalendar` function in Apps Script has not run yet—run it manually if you do not want to wait for the scheduled trigger.
- The Tasks advanced service isn't enabled or authorized in Apps Script.

### 2. Public Google Calendar & `.ics` Feed
- The target Google Calendar is not set to public, or `ICAL_URL` in Vercel is not set to that calendar's **Public address in iCal format** (`...basic.ics`).
- Google's public `.ics` feed takes time to reflect recent changes—give it ~60–90 seconds before assuming a sync failed.
- All-day vs. timed items: all-day tasks with a time in the title (such as `@ 1pm`) stay under **Today's Tasks**, while **Today's Events** only shows timed calendar entries (`isAllDay: false`).

### 3. Timezones (`America/Chicago`)
- `SHOP_TIMEZONE` in Vercel is not set to `America/Chicago` (or the project was not redeployed after changing it).
- All-day dates shift by a day if not read with UTC date parts (`getUTCFullYear` / `getUTCMonth` / `getUTCDate`), or recurring `TZID` events shift if not normalized to wall-clock time in `api/events.js`.
- The header clock or **Week Ahead** day labels drift if not formatted with `timeZone: activeTimeZone` in `public/index.html`.

### 4. Caching & Refresh Windows
- `api/events.js` caches parsed feed results in memory for `CACHE_TTL_MS` (`90` seconds), and `public/index.html` polls every `120` seconds (`120000` ms).
- `localStorage` (`jccco_board_cache`) can display cached data during a transient hiccup or throw if blocked on a signage browser (keep `localStorage` access wrapped in `try/catch`).

### 5. Vercel & File Paths
- `index.html` must sit at **`public/index.html`** (not the project root) so `/` serves properly.
- Any edit to code or Vercel **Environment Variables** requires a **redeploy** to update the live site.
- Check `https://jccco-shop-board.vercel.app/api/events` first—if that returns valid JSON, the feed and server parser are working and the issue is in `public/index.html` or browser cache.

---

## How the System Works

1. **Google Tasks** holds recurring and dated operational checklists across shift/category lists.
2. **Google Apps Script (`Code.gs`)** runs `syncTasksToPublicCalendar()` to read open tasks from Google Tasks, strips redundant list prefixes (such as `Maintenance - `), attaches emoji prefixes, and syncs them as public all-day events into `CALENDAR_ID` (`johnsoncitycoffeeco@gmail.com`) alongside regular timed calendar events.
3. **Vercel Serverless Function (`api/events.js`)** fetches the public Google Calendar `.ics` feed, expands recurring events across a rolling window, separates all-day tasks from timed events, formats dates/times for Central Time (`America/Chicago`), and caches results briefly.
4. **Frontend Board (`public/index.html`)** renders a 2-column landscape layout:
   - **Left:** Today's tasks grouped by category showing clean titles (with a `Note` badge and click/tap modal when a task has a description).
   - **Right:** Today's events (timed calendar items with start/end times) stacked above the **Week Ahead** (next 6 days).

---

## Project Structure

```text
├── api/
│   └── events.js        # Fetches & parses public .ics feed, handles timezones & caching
├── public/
│   └── index.html       # Landscape shop display UI, note modal & client-side rendering
├── Code.gs              # Google Apps Script syncing Google Tasks to Google Calendar
├── package.json         # Dependencies (node-ical)
└── README.md            # This documentation file
