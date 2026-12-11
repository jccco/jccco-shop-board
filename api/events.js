const ical = require('node-ical');

// Set ICAL_URL in Vercel Environment Variables (or paste your public .ics link here as fallback)
const ICAL_URL = process.env.ICAL_URL || 'https://calendar.google.com/calendar/embed?src=johnsoncitycoffeeco%40gmail.com&ctz=America%2FChicago';
const TIMEZONE = process.env.SHOP_TIMEZONE || 'America/Chicago';

function getDateKeyInTz(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function getAllDayDateKey(date) {
  // All-day ICS dates represent floating local calendar dates
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatTimeInTz(date, timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(date)
    .replace(':00 ', ' ')
    .replace(' AM', 'am')
    .replace(' PM', 'pm');
}

module.exports = async function handler(req, res) {
  try {
    if (!ICAL_URL || ICAL_URL.startsWith('PASTE_')) {
      return res.status(500).json({ error: 'ICAL_URL is not configured.' });
    }

    const data = await ical.async.fromURL(ICAL_URL);
    const now = new Date();
    const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const windowEnd = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

    const items = [];

    for (const key of Object.keys(data)) {
      const ev = data[key];
      if (!ev || ev.type !== 'VEVENT' || !ev.summary) continue;

      const isAllDay = ev.datetype === 'date';

      if (ev.rrule) {
        const occurrences = ev.rrule.between(windowStart, windowEnd, true);
        const durationMs =
          ev.end && ev.start ? ev.end.getTime() - ev.start.getTime() : 0;

        for (const occStart of occurrences) {
          const exKey = occStart.toISOString().slice(0, 10);
          if (ev.exdate && Object.keys(ev.exdate).some((k) => k.startsWith(exKey))) {
            continue;
          }

          let summary = ev.summary;
          let description = ev.description || '';
          let start = occStart;
          let end = durationMs ? new Date(occStart.getTime() + durationMs) : null;

          if (ev.recurrences) {
            const override = Object.values(ev.recurrences).find(
              (r) =>
                r.recurrenceid &&
                r.recurrenceid.toISOString().slice(0, 10) === exKey
            );
            if (override) {
              summary = override.summary || summary;
              description = override.description || description;
              start = override.start || start;
              end = override.end || end;
            }
          }

          items.push({
            title: summary,
            description,
            isAllDay,
            dateKey: isAllDay
              ? getAllDayDateKey(start)
              : getDateKeyInTz(start, TIMEZONE),
            startTime: isAllDay ? null : formatTimeInTz(start, TIMEZONE),
            endTime: isAllDay || !end ? null : formatTimeInTz(end, TIMEZONE),
            sortMs: start.getTime(),
          });
        }
      } else {
        if (!ev.start) continue;
        if (ev.start < windowStart || ev.start > windowEnd) continue;

        items.push({
          title: ev.summary,
          description: ev.description || '',
          isAllDay,
          dateKey: isAllDay
            ? getAllDayDateKey(ev.start)
            : getDateKeyInTz(ev.start, TIMEZONE),
          startTime: isAllDay ? null : formatTimeInTz(ev.start, TIMEZONE),
          endTime:
            isAllDay || !ev.end ? null : formatTimeInTz(ev.end, TIMEZONE),
          sortMs: ev.start.getTime(),
        });
      }
    }

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    return res.status(200).json({
      timeZone: TIMEZONE,
      todayKey: getDateKeyInTz(now, TIMEZONE),
      items,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
