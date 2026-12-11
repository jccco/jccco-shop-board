# JCCCo Daily Shop Board

A landscape digital operations display for **Johnson City Coffee Co.** (`https://jccco-shop-board.vercel.app`), built to run on a shop screen (such as AbleSign) with zero login required on the display.

## How the System Works

1. **Google Tasks** holds recurring and dated operational checklists across shift/category lists.
2. **Google Apps Script (`Code.gs`)** reads open tasks from Google Tasks, strips redundant list prefixes (such as `Maintenance - `), attaches emoji prefixes, and syncs them as **public all-day events** into a dedicated **public Google Calendar** (alongside regular timed calendar events).
3. **Vercel Serverless Function (`api/events.js`)** fetches the public Google Calendar `.ics` feed, expands recurring events across a rolling window, separates all-day tasks from timed events, formats dates/times for Central Time (`America/Chicago`), and caches results briefly.
4. **Frontend Board (`public/index.html`)** renders a 2-column landscape layout:
   - **Left:** Today's tasks grouped by category with optional task notes/descriptions.
   - **Right:** Today's timed schedule (start/end times) stacked above the **Week Ahead** (next 6 days).

---

## Project Structure

```text
├── api/
│   └── events.js        # Fetches & parses public .ics feed, handles timezones & caching
├── public/
│   └── index.html       # Landscape shop display UI & client-side cleanup/rendering
├── package.json         # Dependencies (node-ical)
└── README.md            # This documentation file
