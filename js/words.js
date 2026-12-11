// "Aα Words": tap a verse's (or passage card's) "Aα Words" button, then tap any underlined word to see
// the Hebrew or Greek behind it and a short definition.
//
// Nothing here runs while people simply read. Word data is fetched per chapter only when "Words" is tapped
// (data/words/<BOOK>/<chapter>.json), and definitions per small chunk of Strong's numbers only when a word
// is tapped (data/lex/<H|G><n>.json). Both stay offline once used, or can all be saved with saveWordStudy().
// Each file's URL carries its own content version (stamped by tools/stamp.py), so rebuilding one book's
// data never invalidates the rest.
//
// Sources: word links from the BSB Translation Tables (Berean Bible, public domain); Hebrew definitions
// from Strong's Hebrew Dictionary (public domain; XML by the Open Scriptures Hebrew Bible Project,
// CC BY 4.0); Greek definitions from the STEPBible Brief lexicon (Abbott-Smith; Tyndale House, CC BY 4.0).
import { fetchJson, loadBooks, bookInfo, BIBLE_CACHE, saveToCache } from './bible.js';

const chapters = new Map();   // "JHN.15" -> promise of { w, v }
const lexicon = new Map();    // "G7"     -> promise of { strongs: [pos, gloss, definition] }
let lexIndex = null;          // promise of { chunk, v: { "G7": hash, ... } } (data/lex/index.json)

// Cache a promise; forget it if it fails, so the next attempt fetches again.
function memo(map, key, load) {
  if (!map.has(key)) {
    const p = load();
    p.catch(() => { if (map.get(key) === p) map.delete(key); });
    map.set(key, p);
  }
  return map.get(key);
}

const lexInfo = () => {
  if (!lexIndex) {
    lexIndex = fetchJson('data/lex/index.json');
    lexIndex.catch(() => { lexIndex = null; });
  }
  return lexIndex;
};

const chapterUrl = (b, c) => `data/words/${b}/${c}.json?v=${bookInfo(b).wv}`;
const chapterWords = (b, c) => memo(chapters, `${b}.${c}`, async () => { await loadBooks(); return fetchJson(chapterUrl(b, c)); });

async function lookup(lang, n) {
  const info = await lexInfo();
  const chunk = `${lang}${Math.floor(n / info.chunk)}`;
  const entries = await memo(lexicon, chunk, () => fetchJson(`data/lex/${chunk}.json?v=${info.v[chunk]}`));
  return entries[n] ?? null;
}

// "Offline" only when the phone says so; anything else is a problem with the data itself.
const failureText = (what) => (navigator.onLine === false
  ? `${what} isn't saved for offline use yet. It will appear when you're back online.`
  : `${what} couldn't be loaded. Please try again.`);

// ---------- Word mode ----------
// Turn one verse's text into text + tappable words. Offsets come from the build script and point into
// the exact verse text, so the verse reads exactly the same; only located words become tappable.
function wordify(el, text, flat, table) {
  // Group word indexes by their [start, length] span (several Hebrew words can share one English phrase).
  const spans = new Map();
  for (let i = 0; i < flat.length; i += 3) {
    const key = `${flat[i]}:${flat[i + 1]}`;
    if (!spans.has(key)) spans.set(key, { start: flat[i], len: flat[i + 1], words: [] });
    spans.get(key).words.push(table[flat[i + 2]]);
  }
  const ordered = [...spans.values()].sort((a, b) => a.start - b.start);
  const parts = [];
  let at = 0;
  for (const s of ordered) {
    if (s.start < at || s.start + s.len > text.length) continue;   // never trust an offset that doesn't fit
    if (s.start > at) parts.push(document.createTextNode(text.slice(at, s.start)));
    const w = document.createElement('span');
    w.className = 'w';
    w.tabIndex = 0;
    w.setAttribute('role', 'button');
    w.textContent = text.slice(s.start, s.start + s.len);
    w._words = s.words;
    parts.push(w);
    at = s.start + s.len;
  }
  if (at < text.length) parts.push(document.createTextNode(text.slice(at)));
  el.replaceChildren(...parts);
}

function setLabel(button, label) {
  clearTimeout(button._labelTimer);
  button.textContent = label;
}

// Toggle word mode for a set of verses sharing one button: a single verse slide, or every verse on a
// topic passage card. targets: [{ el, pos }] where el holds exactly the verse text.
export async function toggleWordsIn(targets, button) {
  const plain = () => { for (const { el } of targets) if (el.dataset.text != null) el.textContent = el.dataset.text; };
  if (button.getAttribute('aria-pressed') === 'true') {
    plain();
    button.setAttribute('aria-pressed', 'false');
    setLabel(button, 'Aα Words');
    return;
  }
  button.disabled = true;
  try {
    // Distinct chapters are fetched together (a passage can, in principle, span chapters).
    const data = await Promise.all(targets.map(({ pos }) => chapterWords(pos.b, pos.c)));
    targets.forEach(({ el, pos }, i) => {
      const text = el.dataset.text ?? el.textContent;
      el.dataset.text = text;
      wordify(el, text, data[i].v[pos.v - 1] ?? [], data[i].w);
    });
    button.setAttribute('aria-pressed', 'true');
    setLabel(button, 'Aα Done');
  } catch {
    plain();
    setLabel(button, navigator.onLine === false ? 'Aα Offline' : 'Aα Unavailable');
    button._labelTimer = setTimeout(() => { button.textContent = 'Aα Words'; }, 2500);
  } finally {
    button.disabled = false;
  }
}

export const toggleWords = (slide, pos, button) => toggleWordsIn([{ el: slide.querySelector('.verse'), pos }], button);

// ---------- The definition sheet ----------
// The sheet is a layer of its own: opening it adds a history entry, so the phone's Back button closes the
// sheet (and only the sheet); Escape does the same. Its handlers are registered before the reader's and
// stop the event, so one press never also closes the reader or switches topics behind it.
const $ = (id) => document.getElementById(id);
let returnFocus = null;
const retries = new Set();    // entries whose definition failed to load: retried when back online

const isOpen = () => !$('word-sheet').hidden && $('word-sheet').classList.contains('open');

export function openWordSheet(span) {
  const sheet = $('word-sheet');
  retries.clear();
  $('ws-body').replaceChildren(...span._words.map((w) => entryCard(span.textContent, w)));
  $('ws-scroll').scrollTop = 0;
  if (!isOpen()) {
    returnFocus = span;
    history.pushState({ wordSheet: true }, '');
    sheet.hidden = false;
    void sheet.offsetWidth;        // apply the closed position first, so the slide-up animation runs
    sheet.classList.add('open');
  }
  $('ws-close').focus({ preventScroll: true });
}

// Closing from the UI (✕, backdrop, Escape) goes through history, so the entry the sheet added is removed.
export function closeWordSheet() {
  if (isOpen()) history.back();
}

function hideSheet() {
  const sheet = $('word-sheet');
  sheet.classList.remove('open');
  retries.clear();
  setTimeout(() => { sheet.hidden = true; }, 200);
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

function entryCard(english, [lang, n, original, translit, parsing]) {
  const el = document.createElement('section');
  el.className = 'ws-entry';
  el.innerHTML = `
    <p class="ws-english"></p>
    <p class="ws-original"><span class="ws-word"></span> <span class="ws-translit"></span></p>
    <p class="ws-meta"></p>
    <p class="ws-gloss">Loading definition…</p>
    <p class="ws-def" hidden></p>
    <button class="ws-more link-btn" hidden>More</button>`;
  el.querySelector('.ws-english').textContent = `“${english}”`;
  const word = el.querySelector('.ws-word');
  word.textContent = original;
  word.lang = lang === 'H' ? 'he' : 'grc';
  word.dir = lang === 'H' ? 'rtl' : 'ltr';
  el.querySelector('.ws-translit').textContent = translit;
  const meta = el.querySelector('.ws-meta');
  meta.textContent = [`${lang}${n}`, parsing].filter(Boolean).join(' · ');
  const more = el.querySelector('.ws-more');
  const def = el.querySelector('.ws-def');
  more.addEventListener('click', () => {
    const clamped = def.classList.toggle('clamped');
    more.textContent = clamped ? 'More' : 'Less';
  });

  const load = () => lookup(lang, n).then((entry) => {
    retries.delete(load);
    const gloss = el.querySelector('.ws-gloss');
    if (!entry) { gloss.textContent = 'No definition available.'; return; }
    const [pos, short, definition] = entry;
    gloss.textContent = short;
    if (pos) meta.textContent = [`${lang}${n}`, pos, parsing].filter(Boolean).join(' · ');
    if (definition) {
      def.textContent = definition;
      def.hidden = false;
      def.classList.add('clamped');
      // Offer "More" only when the clamp actually hides something.
      more.hidden = def.scrollHeight <= def.clientHeight + 1;
      if (more.hidden) def.classList.remove('clamped');
    }
  }).catch(() => {
    el.querySelector('.ws-gloss').textContent = failureText('This definition');
    retries.add(load);
  });
  load();
  return el;
}

export function setUpWordSheet() {
  // Words are activated by click (not pointerup): on Android the click that follows a tap would otherwise
  // land on the sheet's backdrop, which appears under the finger, and close the sheet straight away.
  document.addEventListener('click', (e) => {
    const word = e.target.closest?.('.w');
    if (word?._words) { e.stopPropagation(); openWordSheet(word); }
  }, true);
  document.addEventListener('keydown', (e) => {
    const word = e.target.closest?.('.w');
    if (word?._words && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openWordSheet(word); return; }
    if (!isOpen()) return;
    if (e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.stopImmediatePropagation();            // the reader mustn't also go back or switch topics
      if (e.key === 'Escape') closeWordSheet();
    }
  });
  window.addEventListener('popstate', (e) => {
    if (!isOpen()) return;
    e.stopImmediatePropagation();              // Back closes only the sheet
    hideSheet();
  });
  window.addEventListener('online', () => { for (const retry of [...retries]) retry(); });
  $('ws-close').addEventListener('click', closeWordSheet);
  $('word-sheet').querySelector('.sheet-backdrop').addEventListener('click', closeWordSheet);
}

// ---------- Saving word study for offline use ----------
// Every chapter's word data plus every definition chunk (about 8 MB to download, 23 MB stored), straight into the offline cache.
export async function saveWordStudy(onProgress) {
  const [books, info] = await Promise.all([loadBooks(), lexInfo()]);
  const urls = [
    ...books.flatMap((b) => Array.from({ length: b.chapters }, (_, i) => chapterUrl(b.id, i + 1))),
    ...Object.entries(info.v).map(([chunk, v]) => `data/lex/${chunk}.json?v=${v}`),
  ];
  return saveToCache(urls, onProgress);
}

export async function countSavedWordStudy() {
  const [books, info] = await Promise.all([loadBooks(), lexInfo()]);
  const cache = await caches.open(BIBLE_CACHE);
  const urls = [
    ...books.flatMap((b) => Array.from({ length: b.chapters }, (_, i) => chapterUrl(b.id, i + 1))),
    ...Object.entries(info.v).map(([chunk, v]) => `data/lex/${chunk}.json?v=${v}`),
  ];
  const hits = await Promise.all(urls.map((u) => cache.match(new URL(u, location.href).href)));
  return { saved: hits.filter(Boolean).length, total: urls.length };
}
