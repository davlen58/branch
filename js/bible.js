// Loads the bundled Bible and moves between verses.
// A position is { b: 'JHN', c: 3, v: 16 } (book ID, chapter, verse; 1-based).
// Each data/bsb/<ID>.json is an array of chapters, each an array of verse strings.
// A verse the BSB leaves out (e.g. Matthew 17:21) is stored as null and skipped.

// Bible.is link target: the Berean Standard Bible (ENGBER) on Bible.is, opened at the verse's chapter.
const BIBLE_IS_ID = 'ENGBER';

// The service worker's long-lived "library" cache (sw.js LIBRARY_CACHE builds the same name:
// "branch:<app path>:bible"). Holds Bible books and word data; downloads save straight into it.
export const BIBLE_CACHE = `branch:${new URL('./', location.href).pathname}:bible`;

let books = null;
const bookCache = new Map();

// Shared JSON loader: a clear error for a missing file instead of a confusing JSON parse error.
export async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  return res.json();
}

export async function loadBooks() {
  if (!books) books = await fetchJson('data/books.json');
  return books;
}

// A book's file URL carries its content hash (set by tools/stamp.py), so a corrected book
// is fetched fresh while unchanged books keep coming from offline storage.
export const bookUrl = (b) => `data/bsb/${b.id}.json${b.v ? `?v=${b.v}` : ''}`;

// Save files straight into the long-lived offline cache (the one the service worker reads), 4 at a time.
// Files already saved are skipped; when a new version of a file is saved, older versions of the same
// path (other ?v=) are removed, so offline storage doesn't grow with every update.
// Returns { done, failed, full, total }: `full` means the phone ran out of storage space.
export async function saveToCache(urls, onProgress = () => {}) {
  const cache = await caches.open(BIBLE_CACHE);
  const queue = urls.map((u) => new URL(u, location.href).href);
  const total = queue.length;
  let done = 0;
  let failed = 0;
  let full = false;
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        if (!(await cache.match(url))) {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`${res.status}`);
          await cache.put(url, res);
          await removeOtherVersions(cache, url);
        }
        done++;
      } catch (err) {
        failed++;
        if (err?.name === 'QuotaExceededError') full = true;
      }
      onProgress(done, total);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { done, failed, full, total };
}

export async function removeOtherVersions(cache, url) {
  for (const old of await cache.keys(url, { ignoreSearch: true })) {
    if (old.url !== url) await cache.delete(old);
  }
}

export function loadBook(id) {
  if (!bookCache.has(id)) {
    const p = loadBooks().then(() => fetchJson(bookUrl(bookInfo(id))));
    p.catch(() => bookCache.delete(id));   // allow a retry after a network failure
    bookCache.set(id, p);
  }
  return bookCache.get(id);
}

export const bookInfo = (id) => books.find((b) => b.id === id);
export const label = (pos) => `${bookInfo(pos.b).name} ${pos.c}:${pos.v}`;
export const keyOf = (pos) => `${pos.b}.${pos.c}.${pos.v}`;

// A saved item is a verse { b, c, v } or a passage { b, c, v, c2, v2 } (saved from a topic card).
// A one-verse passage is saved as a plain verse, so its heart matches the same verse in the feed.
export const itemOf = ([b, c, v, c2, v2]) => (c === c2 && v === v2 ? { b, c, v } : { b, c, v, c2, v2 });
export const itemKey = (x) => (x.c2 ? `${keyOf(x)}-${x.c2}.${x.v2}` : keyOf(x));
export const itemLabel = (x) => (x.c2 ? rangeLabel([x.b, x.c, x.v, x.c2, x.v2]) : label(x));
export const bibleIsUrl = (pos) => `https://live.bible.is/bible/${BIBLE_IS_ID}/${pos.b}/${pos.c}`;

export async function getVerse(pos) {
  const book = await loadBook(pos.b);
  return book[pos.c - 1]?.[pos.v - 1] ?? null;
}

// Step one verse forward (dir = 1) or back (dir = -1), crossing chapters and books,
// skipping verses the translation omits. Returns null at either end of the Bible.
export async function step(pos, dir) {
  let { b, c, v } = pos;
  for (;;) {
    let book = await loadBook(b);
    v += dir;
    if (v < 1 || v > book[c - 1].length) {
      c += dir;
      if (c < 1 || c > book.length) {
        const i = books.findIndex((x) => x.id === b) + dir;
        if (i < 0 || i >= books.length) return null;
        b = books[i].id;
        book = await loadBook(b);
        c = dir > 0 ? 1 : book.length;
      }
      v = dir > 0 ? 1 : book[c - 1].length;
    }
    if (book[c - 1][v - 1] != null) return { b, c, v };
  }
}

// A range is [book, chapter, verse, endChapter, endVerse] (how topics.json stores Nave's passages).
// "Psalms 9:18", "Romans 5:2–5", "John 15:18–16:4"
export function rangeLabel([b, c, v, c2, v2]) {
  const name = bookInfo(b).name;
  if (c === c2 && v === v2) return `${name} ${c}:${v}`;
  return c === c2 ? `${name} ${c}:${v}–${v2}` : `${name} ${c}:${v}–${c2}:${v2}`;
}

// The verses of a range, in order, skipping ones the BSB omits.
// Stops AT the range's last verse rather than stepping past it: stepping past a book's final verse
// would load the next book for nothing (and fail offline when that book isn't saved).
export async function getRange([b, c, v, c2, v2]) {
  const verses = [];
  const atEnd = (p) => p.c > c2 || (p.c === c2 && p.v >= v2);
  let pos = { b, c, v };
  if ((await getVerse(pos)) == null) pos = await step(pos, 1);
  while (pos && pos.b === b && (pos.c < c2 || (pos.c === c2 && pos.v <= v2))) {
    verses.push({ pos, text: await getVerse(pos) });
    if (atEnd(pos)) break;
    pos = await step(pos, 1);
  }
  return { verses, total: verses.length };
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIASES = {
  psalm: 'PSA', ps: 'PSA', pss: 'PSA', songofsongs: 'SNG', song: 'SNG', canticles: 'SNG',
  jn: 'JHN', mt: 'MAT', mk: 'MRK', lk: 'LUK', pr: 'PRO', prv: 'PRO', jg: 'JDG',
  '1jn': '1JN', '2jn': '2JN', '3jn': '3JN',
};

// "John 3:16", "John 3 16", "jn 3", "1 cor 13:4", "Psalm 23", "Jude 3" -> position (verse defaults to 1).
// Chapter and verse may be separated by ":", "." or just a space (common on phone keyboards).
export async function parseRef(text) {
  const m = text.trim().match(/^(.+?)\s*(\d+)(?:(?:\s*[:.]\s*|\s+)(\d+))?$/);
  if (!m) return null;
  const name = norm(m[1]);
  if (!name) return null;
  const list = await loadBooks();
  const book = list.find((b) => norm(b.name) === name)
    ?? list.find((b) => b.id === ALIASES[name] || b.id.toLowerCase() === name)   // jn, mt, or codes like jhn, ezk
    ?? list.find((b) => norm(b.name).startsWith(name));
  if (!book) return null;

  const chapters = await loadBook(book.id);
  // One-chapter books (Obadiah, Philemon, 2–3 John, Jude) are cited by verse alone: "Jude 3" = Jude 1:3.
  const oneChapter = chapters.length === 1 && m[3] == null;
  const c = oneChapter ? 1 : Number(m[2]);
  const v = oneChapter ? Number(m[2]) : Number(m[3] ?? 1);
  if (c < 1 || c > chapters.length || v < 1 || v > chapters[c - 1].length) return null;
  const pos = { b: book.id, c, v };
  return (await getVerse(pos)) == null ? step(pos, 1) : pos;
}
