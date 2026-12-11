// Reading plans. Self-paced: the current day is the first day not yet finished,
// so missing a calendar day never puts anyone "behind".
// A day is finished when the reader, opened with "Read day N", swipes to the last verse of that day's passage.
import { loadBook, parseRef, fetchJson } from './bible.js';

export const loadPlans = () => fetchJson('data/plans.json');

// "John 15:1-8", "John 15:18-16:4", "John 3" (whole chapter), "Psalm 23", "John 3:16" -> { start, end }
export async function parsePassage(text) {
  const m = text.trim().match(/^(.*?)(?:\s*-\s*(\d+)(?::(\d+))?)?$/);
  const start = await parseRef(m[1]);
  if (!start) return null;
  let end;
  if (m[3]) end = { b: start.b, c: Number(m[2]), v: Number(m[3]) };
  else if (m[2]) end = { b: start.b, c: start.c, v: Number(m[2]) };
  else if (!m[1].includes(':')) {
    const chapter = (await loadBook(start.b))[start.c - 1];
    let v = chapter.length;
    while (v > 1 && chapter[v - 1] == null) v--;   // skip a verse the BSB omits at the very end
    end = { b: start.b, c: start.c, v };
  } else end = start;
  return { start, end };
}

// progress: { id, done: [day indexes], started: 'YYYY-MM-DD' } or null
export function currentDay(plan, progress) {
  for (let i = 0; i < plan.days.length; i++) if (!progress.done.includes(i)) return i;
  return -1;   // plan finished
}

// The feed moves one verse at a time, so landing on the passage's last verse means the day's reading is done.
export const reachedEnd = (pos, passage) =>
  pos.b === passage.end.b && pos.c === passage.end.c && pos.v === passage.end.v;
