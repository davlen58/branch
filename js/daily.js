// Verse of the day and reading streak. Uses the phone's local date, with no server.
import { parseRef, fetchJson } from './bible.js';

// 'YYYY-MM-DD' for a date, in the phone's local time zone.
export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

// Whole days from day key a to day key b (b later gives a positive number).
export function daysBetween(a, b) {
  const t = (k) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86_400_000);
}

// Same verse for everyone on the same date: the date picks an entry from votd.json.
export async function verseOfTheDay(today = dayKey()) {
  const list = await fetchJson('data/votd.json');
  const index = daysBetween('2026-01-01', today);
  return parseRef(list[((index % list.length) + list.length) % list.length]);
}

// Verses someone must read in a day for it to count toward the streak.
export const VERSES_PER_DAY = 5;

export const emptyStreak = () => ({ count: 0, lastDay: null, today: null, versesToday: 0 });

// Called each time the reader lands on a new verse in the feed.
//   streak: { count, lastDay, today, versesToday }
//     count       – current streak length in days
//     lastDay     – last day key ('YYYY-MM-DD') that counted toward the streak, or null
//     today       – day key that versesToday refers to
//     versesToday – verses read so far on `today`
//   today: today's day key
// Returns a NEW streak object (don't modify the one passed in).
// Decided rule: ONE GRACE DAY. If the last counted day was 1 or 2 days ago, the streak continues;
// further back, it starts again at 1. A day counts once VERSES_PER_DAY verses have been read.
export function recordVerseRead(streak, today) {
  // A new day starts its verse count from zero.
  const versesToday = (streak.today === today ? streak.versesToday : 0) + 1;
  const next = { ...streak, today, versesToday };

  // The day counts the first time it reaches VERSES_PER_DAY; later verses that day change nothing.
  if (versesToday >= VERSES_PER_DAY && streak.lastDay !== today) {
    const gap = streak.lastDay ? daysBetween(streak.lastDay, today) : Infinity;
    if (gap >= 1 && gap <= MAX_GAP_DAYS) next.count = streak.count + 1;   // yesterday, or one day missed
    else if (gap < 1) next.count = Math.max(streak.count, 1);             // phone clock went backwards: keep it
    else next.count = 1;                                                   // first day, or the streak had lapsed
    next.lastDay = today;
  }
  return next;
}

// Last counted day may be at most this many days ago for the streak to continue (1 = strict, 2 = one grace day).
export const MAX_GAP_DAYS = 2;

// What to show on the Today screen. With one grace day, a streak is broken only once
// its last counted day is more than MAX_GAP_DAYS ago.
export function displayStreak(streak, today = dayKey()) {
  if (!streak.lastDay) return 0;
  return daysBetween(streak.lastDay, today) <= MAX_GAP_DAYS ? streak.count : 0;
}
