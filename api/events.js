const ical = require('node-ical');

const ICAL_URL = process.env.ICAL_URL || 'PASTE_YOUR_PUBLIC_ICS_URL_HERE';
const TIMEZONE = process.env.SHOP_TIMEZONE || 'America/Chicago';
const CACHE_TTL_MS = 90 * 1000;

let cachedPayload = null;
let cachedAt = 0;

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
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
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

function getTzOffsetMs(utcDate, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(utcDate);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  const asIfUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second)
  );
  return asIfUtc - utcDate.getTime();
}

// Converts a wall-clock time (year, month, day, hour, minute, second) in `timeZone` to a real UTC Date
function wallTimeInTzToDate(y, m, d, hr, min, sec, timeZone) {
  const utcGuess = new Date(Date.UTC(y, m - 1, d, hr, min, sec));
  const offset1 = getTzOffsetMs(utcGuess, timeZone);
  const adjusted1 = new Date(utcGuess.getTime() - offset1);
  const offset2 = getTzOffsetMs(adjusted1, timeZone);
  return offset1 === offset2
    ? adjusted1
    : new Date(utcGuess.getTime() - offset2);
}

// Re-anchors an rrule occurrence onto the event's original wall-clock time in its TZID timezone
function normalizeOccurrenceStart(occDate, evStart, tz) {
  if (!tz || !evStart) return occDate;
  const occParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(occDate);
  const occMap = Object.fromEntries(occParts.map((p) => [p.type, p.value]));

  const startParts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(evStart);
  const startMap = Object.fromEntries(startParts.map((p) => [p.type, p.value]));
  const hr = startMap.hour === '24' ? 0 : Number(startMap.hour);

  return wallTimeInTzToDate(
    Number(occMap.year),
    Number(occMap.month),
    Number(occMap.day),
    hr,
    Number(startMap.minute),
    Number(startMap.second),
    tz
  );
}

async function fetchIcsWithRetry(url, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'JCCCo-Shop-Board/1.0' },
      });
      clearTimeout(timer);

      if (!response.ok) {
        throw new Error(`ICS HTTP ${response.status}`);
      }
      const text = await response.text();
      return await ical.async.parseICS(text);
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

module.exports = async function handler(req, res) {
  try {
    if (!ICAL_URL || ICAL_URL.startsWith('PASTE_')) {
      return res.status(500).json({ error: 'ICAL_URL is not configured.' });
    }

    const now = new Date();
    if (cachedPayload && now.getTime() - cachedAt < CACHE_TTL_MS) {
      res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
      return res.status(200).json({
        ...cachedPayload,
        todayKey: getDateKeyInTz(now, TIMEZONE),
      });
    }

    const data = await fetchIcsWithRetry(ICAL_URL);
    const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const windowEnd = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

    const items = [];

    for (const key of Object.keys(data)) {
      const ev = data[key];
      if (!ev || ev.type !== 'VEVENT' || !ev.summary) continue;

      const isAllDay = ev.datetype === 'date';
      const evTz = (ev.start && ev.start.tz) || TIMEZONE;

      if (ev.rrule) {
        const occurrences = ev.rrule.between(windowStart, windowEnd, true);
        const durationMs =
          ev.end && ev.start ? ev.end.getTime() - ev.start.getTime() : 0;

        for (const rawOccStart of occurrences) {
          const occStart = isAllDay
            ? rawOccStart
            : normalizeOccurrenceStart(rawOccStart, ev.start, evTz);

          if (occStart < windowStart || occStart > windowEnd) continue;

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

    cachedPayload = { timeZone: TIMEZONE, items };
    cachedAt = now.getTime();

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    return res.status(200).json({
      timeZone: TIMEZONE,
      todayKey: getDateKeyInTz(now, TIMEZONE),
      items,
    });
  } catch (err) {
    if (cachedPayload) {
      return res.status(200).json({
        ...cachedPayload,
        todayKey: getDateKeyInTz(new Date(), TIMEZONE),
        stale: true,
      });
    }
    return res.status(500).json({ error: err.message });
  }
};
