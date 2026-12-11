// Service worker: makes the app work offline.
//
// SHELL_VERSION is written by tools/stamp.py before each deploy (a hash of the app files listed in SHELL),
// so any change to the app or its data reaches installed phones without anyone bumping a number by hand.
const SHELL_VERSION = 'shell-b027f769ad';

// Every site on <account>.github.io shares ONE cache storage, so Branch prefixes its cache names with its
// own path (e.g. "branch:/branch/:") and only ever deletes caches carrying that prefix.
// js/bible.js builds the same library cache name for downloads; keep the two in step.
const PREFIX = `branch:${new URL(self.registration.scope).pathname}:`;
const SHELL_CACHE = `${PREFIX}${SHELL_VERSION}`;
// The long-lived "library": Bible books and original-language word data. Their URLs carry content versions
// (?v=), so they survive app updates; a newer version replaces the older one when it is saved.
const LIBRARY_CACHE = `${PREFIX}bible`;
const START_BOOK = 'JHN';               // the book the app opens at first (main.js START); kept offline from install

const SHELL = [
  './', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/bible.js', 'js/feed.js', 'js/store.js', 'js/daily.js', 'js/share.js', 'js/plans.js', 'js/reader.js', 'js/icons.js', 'js/words.js', 'js/memory.js',
  'data/books.json', 'data/votd.json', 'data/plans.json', 'data/topics.json', 'data/lex/index.json',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];

// Must build the same URL as bookUrl() in js/bible.js (including when a book has no version yet).
const bookUrl = (b) => `data/bsb/${b.id}.json${b.v ? `?v=${b.v}` : ''}`;
const isLibrary = (path) => /\/data\/(bsb|words)\//.test(path) || /\/data\/lex\/[HG]\d+\.json$/.test(path);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // cache: 'reload' skips the browser's HTTP cache, which could hand back a stale copy of a changed file.
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })));
    // Keep the starting book too, so the very first launch can be followed by an offline one.
    try {
      const books = await (await shell.match('data/books.json')).json();
      const library = await caches.open(LIBRARY_CACHE);
      const url = new URL(bookUrl(books.find((b) => b.id === START_BOOK)), self.registration.scope).href;
      if (!(await library.match(url))) {
        await library.add(url);
        await removeOtherVersions(library, url);
      }
    } catch { /* not fatal: the book is cached the first time it is read */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, LIBRARY_CACHE]);
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(PREFIX) && !keep.has(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    // Any page load inside the app (including links with ?query or #hash, e.g. from a QR code) gets the app shell.
    event.respondWith(shellFirst(event, new URL('./', self.registration.scope).href));
  } else if (isLibrary(url.pathname)) {
    event.respondWith(libraryFirst(event));
  } else {
    event.respondWith(shellFirst(event));
  }
});

// App files: cache first, then the network. If cache storage itself fails, fall back to the network.
async function shellFirst(event, key = event.request) {
  let cache = null;
  try {
    cache = await caches.open(SHELL_CACHE);
    const hit = await cache.match(key);
    if (hit) return hit;
  } catch {
    cache = null;
  }
  const res = await fetch(event.request);
  if (cache && res.status === 200 && event.request.mode !== 'navigate') {
    event.waitUntil(cache.put(event.request, res.clone()).catch(() => {}));
  }
  return res;
}

// Library files: the exact version if saved; otherwise the network (saving it and removing older versions);
// and when offline with only an older version saved, that older version rather than nothing.
async function libraryFirst(event) {
  const req = event.request;
  let cache = null;
  try {
    cache = await caches.open(LIBRARY_CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;
  } catch {
    cache = null;
  }
  try {
    const res = await fetch(req);
    if (cache && res.status === 200) {
      event.waitUntil(cache.put(req, res.clone()).then(() => removeOtherVersions(cache, req.url)).catch(() => {}));
    }
    return res;
  } catch (err) {
    const older = cache && (await cache.match(req, { ignoreSearch: true }));
    if (older) return older;
    throw err;
  }
}

async function removeOtherVersions(cache, url) {
  for (const old of await cache.keys(url, { ignoreSearch: true })) {
    if (old.url !== url) await cache.delete(old);
  }
}
