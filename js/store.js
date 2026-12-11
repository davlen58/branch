// Small wrapper around localStorage. Every read/write is guarded because storage
// can be unavailable (private browsing, cleared site data) and the app must still work.
//
// Every site on <account>.github.io shares ONE localStorage, so keys carry the app's own path
// ("branch:/branch/:saved"), like the cache names in sw.js. Without it, a second copy of Branch
// (or a test copy) on the same account would read and overwrite this one's saved verses and streak.
const PREFIX = `branch:${new URL('./', location.href).pathname}:`;
const OLD_PREFIX = 'branch:';   // before keys were path-scoped
// 'topicIndex' was replaced by 'topicPassage' and is only removed.
const KEYS = ['saved', 'streak', 'position', 'theme', 'plan', 'topicPassage', 'installDismissed'];

// One-time move of data saved under the old unscoped keys, so nobody loses their streak or verses.
try {
  for (const key of KEYS) {
    const old = localStorage.getItem(OLD_PREFIX + key);
    if (old != null && localStorage.getItem(PREFIX + key) == null) localStorage.setItem(PREFIX + key, old);
    if (old != null) localStorage.removeItem(OLD_PREFIX + key);
  }
  localStorage.removeItem(OLD_PREFIX + 'topicIndex');
} catch { /* storage unavailable: nothing to move */ }

export function get(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function set(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the app keeps working, it just won't remember */
  }
}
