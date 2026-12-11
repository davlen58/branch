// App start-up: wires the feed, tabs, Today, Saved, Settings and the "Go to" dialog together.
import { loadBooks, getVerse, label, keyOf, itemKey, itemLabel, parseRef, fetchJson, bookUrl, BIBLE_CACHE, saveToCache } from './bible.js';
import { createFeed } from './feed.js';
import * as store from './store.js';
import { dayKey, verseOfTheDay, recordVerseRead, displayStreak, emptyStreak, VERSES_PER_DAY } from './daily.js';
import { shareVerse } from './share.js';
import { loadPlans, parsePassage, currentDay, reachedEnd } from './plans.js';
import { createReader } from './reader.js';
import { icon } from './icons.js';
import { setUpWordSheet, saveWordStudy, countSavedWordStudy } from './words.js';
import { createMemory, gamesLearned, GAMES } from './memory.js';

setUpWordSheet();   // the original-language word sheet (opened from a verse's "Aα Words" mode)

const $ = (id) => document.getElementById(id);
const START = { b: 'JHN', c: 15, v: 4 };   // first launch opens at "Remain in Me, and I will remain in you"

let saved = store.get('saved', []);          // [{ b, c, v, text }], or a passage [{ b, c, v, c2, v2, text }]
let streak = store.get('streak', emptyStreak());
let lastCounted = null;

// ---------- Theme ----------
const THEME_COLORS = { light: '#faf7f2', dark: '#14130f' };   // = --bg in css/app.css
function applyTheme(theme) {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = theme;
  // Keep the phone's status/browser bar matching: follow the phone, or the theme the user picked.
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const scheme = m.media.includes('dark') ? 'dark' : 'light';
    m.content = THEME_COLORS[theme === 'system' ? scheme : theme];
  });
}
const theme = store.get('theme', 'system');
applyTheme(theme);
$('theme').value = theme;
$('theme').addEventListener('change', (e) => { store.set('theme', e.target.value); applyTheme(e.target.value); });

// ---------- Toast ----------
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

// ---------- Saved verses ----------
// `item` is a verse { b, c, v } or a passage from a topic card { b, c, v, c2, v2 } (see bible.js itemOf).
const isSaved = (item) => saved.some((s) => itemKey(s) === itemKey(item));

function toggleSave(item, text) {
  if (isSaved(item)) saved = saved.filter((s) => itemKey(s) !== itemKey(item));
  else saved = [{ ...item, text }, ...saved];
  store.set('saved', saved);
  renderSaved();
  feed?.refreshSaved();      // keep the heart in sync in both the main feed and the side reader
  reader?.refreshSaved();
  return isSaved(item);
}

// Memory practice (js/memory.js) opens over the Saved page; its progress shows on each saved verse.
const memory = createMemory({ onClose: () => renderSaved() });

function renderSaved() {
  const list = $('saved-list');
  list.replaceChildren(...saved.map((s) => {
    const li = document.createElement('li');
    li.innerHTML = `<p class="v"></p><div class="meta"><a href="#"></a>
      <span class="mem-progress"></span><span class="saved-actions"><button class="practice">Practice</button><button class="remove">Remove</button></span></div>`;
    li.querySelector('.v').textContent = s.text;
    const link = li.querySelector('a');
    link.textContent = itemLabel(s);
    link.addEventListener('click', (e) => { e.preventDefault(); openInFeed(s); });
    // One leaf per memory game finished for this verse (all of a passage's verses).
    const learned = gamesLearned(s);
    const progress = li.querySelector('.mem-progress');
    progress.innerHTML = GAMES.map((g, i) => `<span class="${i < learned ? 'on' : ''}"></span>`).join('');
    progress.setAttribute('aria-label', `Memory games finished: ${learned} of ${GAMES.length}`);
    progress.setAttribute('role', 'img');
    li.querySelector('.practice').addEventListener('click', () => memory.open(s));
    li.querySelector('.remove').addEventListener('click', () => toggleSave(s, s.text));
    return li;
  }));
  $('saved-empty').hidden = saved.length > 0;
  $('saved-memory-hint').hidden = saved.length === 0;
}

// ---------- Feed and side reader ----------
// Every verse read anywhere counts toward the streak.
// A plan day, though, is completed only by reading that day's passage in the reader opened for it
// ("Read day N"). A topic card or the main feed that happens to pass the same verse isn't reading the plan.
let readingPlanDay = false;   // true while the reader shows a plan day
function countVerse(pos, { inPlanReader = false } = {}) {
  if (inPlanReader && readingPlanDay && activePassage && reachedEnd(pos, activePassage)) finishPlanDay();
  if (lastCounted !== keyOf(pos)) {
    lastCounted = keyOf(pos);
    const next = recordVerseRead(streak, dayKey());
    if (next) { streak = next; store.set('streak', streak); renderStreak(); }
  }
}

// The streak everywhere it appears: the small counter at the top of every screen, and Today's
// big number and hint, so they can never disagree.
function renderStreak() {
  const n = displayStreak(streak);
  for (const badge of document.querySelectorAll('.streak-badge')) {
    badge.innerHTML = `${icon('flame', 16)}<span>${n}</span>`;
    badge.classList.toggle('active', n > 0);
    badge.setAttribute('aria-label', `Day streak: ${n}`);
    badge.title = `${n}-day reading streak`;
  }
  $('streak-count').textContent = n;
  const left = streak.today === dayKey() ? Math.max(0, VERSES_PER_DAY - streak.versesToday) : VERSES_PER_DAY;
  $('streak-hint').textContent = left > 0
    ? `Read ${left} more verse${left === 1 ? '' : 's'} today to keep your streak.`
    : 'Done for today. See you tomorrow!';
}
renderStreak();

const verseActions = {
  isSaved,
  onToggleSave: toggleSave,
  onShare: async (item, text) => {
    const what = item.c2 ? 'passage' : 'verse';
    const r = await shareVerse(text, itemLabel(item));
    if (r === 'copied') toast(what === 'passage' ? 'Passage copied' : 'Verse copied');
    if (r === 'saved') toast('Image saved');
    if (r === 'failed') toast(`Couldn't share this ${what}`);
  },
};

let saveTimer;
let reader;
// Set when the saved place couldn't load (offline, book not saved) and the feed opened at START instead:
// START is then not written over the saved place, which comes back next time the app opens online.
let heldPosition = null;
const feed = createFeed($('feed'), {
  ...verseActions,
  onVerse: (pos) => {
    clearTimeout(saveTimer);
    if (heldPosition && keyOf(pos) === keyOf(START)) return countVerse(pos);
    heldPosition = null;
    saveTimer = setTimeout(() => store.set('position', pos), 400);   // only the main feed remembers its place
    countVerse(pos);
  },
});

// Topic and daily-verse reading happen here, so the main feed keeps its place.
// { topicId: last passage index } so a topic resumes where you left it.
// ('topicPassage' replaces the older 'topicIndex': passage lists changed when cards began showing full ranges.)
let topicIndex = store.get('topicPassage', {});
reader = createReader({ ...verseActions, onVerse: (pos) => countVerse(pos, { inPlanReader: true }) }, {
  onTopicIndex: (id, i) => { topicIndex = { ...topicIndex, [id]: i }; store.set('topicPassage', topicIndex); },
  startIndexFor: (id) => topicIndex[id] ?? 0,
  onPassageSeen: (positions) => positions.forEach((p) => countVerse(p)),   // counts for the streak only
  onReadOn: (pos) => openInFeed(pos),   // "Read on" from a topic card works like Go to
  // Back on Today: show what changed while reading (plan progress, streak).
  onClose: () => {
    readingPlanDay = false;
    if (!$('view-today').hidden) renderToday();
  },
});

async function openInFeed({ b, c, v }) {   // a saved passage opens at its first verse
  const pos = { b, c, v };
  showView('feed');
  try {
    await feed.jumpTo(pos);
  } catch {
    toast(navigator.onLine ? `Couldn't open ${label(pos)}.` : `${label(pos)} isn't saved for offline use yet.`);
  }
}

// ---------- Tabs ----------
function showView(name) {
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== `view-${name}`;
  for (const b of document.querySelectorAll('.tabs button')) {
    if (b.dataset.view === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (name === 'today') renderToday();
  if (name === 'settings') showOfflineStatus();
}
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => showView(b.dataset.view));

// ---------- Today ----------
// Each section renders on its own, so one that can't load (e.g. offline, today's verse in a book
// that isn't saved) never stops the others from showing.
function renderToday() {
  renderVotd();
  renderTopics();
  renderStreak();
  renderPlans();
}

let votd = null;   // { day: 'YYYY-MM-DD', pos } — recomputed when the date changes
async function renderVotd() {
  const today = dayKey();
  try {
    if (votd?.day !== today) votd = { day: today, pos: await verseOfTheDay(today) };
    $('votd-text').textContent = await getVerse(votd.pos);
    $('votd-ref').textContent = `${label(votd.pos)} · BSB`;
    $('votd-read').disabled = false;
  } catch {
    votd = null;   // try again next time Today is shown
    $('votd-text').textContent = "Today's verse will appear when you're back online.";
    $('votd-ref').textContent = '';
    $('votd-read').disabled = true;
  }
}

// An app left open overnight: refresh the date-dependent parts when it comes back to the screen.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  renderStreak();
  if (!$('view-today').hidden) renderToday();
});

// ---------- Reading plans ----------
let plans = [];
let planProgress = store.get('plan', null);   // { id, done: [day indexes], started } or null
let activePassage = null;                     // today's passage of the running plan: { start, end }

const activePlan = () => planProgress && plans.find((p) => p.id === planProgress.id);

// Never throws: if the day's book can't load (offline), there's simply no active passage yet,
// and "Read day N" tries again when tapped.
let passageRequest = 0;
async function refreshActivePassage() {
  const request = ++passageRequest;
  const plan = activePlan();
  const day = plan ? currentDay(plan, planProgress) : -1;
  let passage = null;
  try {
    passage = day >= 0 ? await parsePassage(plan.days[day]) : null;
  } catch { /* offline: no active passage yet */ }
  if (request === passageRequest) activePassage = passage;   // a newer refresh started meanwhile: it wins
}

async function savePlan(progress) {
  planProgress = progress;
  store.set('plan', progress);
  await refreshActivePassage();
  renderPlans();   // every change to a plan shows on Today straight away
}

async function finishPlanDay() {
  activePassage = null;   // stop a second swipe event from finishing the same day twice
  readingPlanDay = false;
  const plan = activePlan();
  const day = currentDay(plan, planProgress);
  await savePlan({ ...planProgress, done: [...planProgress.done, day] });
  const finished = currentDay(plan, planProgress) < 0;
  toast(finished ? `You finished “${plan.title}”!` : `Day ${day + 1} complete`);
}

// Open today's passage of the running plan. Reads the current day when tapped (not when the card
// was drawn), so a card can never open one day while labelled with another.
async function readPlanDay(plan) {
  const day = currentDay(plan, planProgress);
  if (day < 0) return renderPlans();
  if (!activePassage) await refreshActivePassage();
  if (!activePassage) { toast("This day's reading isn't saved for offline use yet."); return; }
  readingPlanDay = true;
  reader.openVerse(activePassage.start, `${plan.title.split(':')[0]} · Day ${day + 1}`);
}

function planCard(plan) {
  const el = document.createElement('div');
  el.className = 'plan';
  const running = planProgress?.id === plan.id;
  const day = running ? currentDay(plan, planProgress) : -1;
  const pct = running ? Math.round((planProgress.done.length / plan.days.length) * 100) : 0;

  el.innerHTML = `<h3></h3><p class="muted about"></p>${running ? '<div class="progress"><span></span></div>' : ''}
    <div class="plan-actions"><button class="btn"></button>${running ? '<button class="link stop">Stop plan</button>' : ''}</div>`;
  el.querySelector('h3').textContent = plan.title;
  const main = el.querySelector('.btn');

  if (!running) {
    el.querySelector('.about').textContent = `${plan.about} ${plan.days.length} days.`;
    main.textContent = 'Start';
    main.addEventListener('click', () => savePlan({ id: plan.id, done: [], started: dayKey() }));
    return el;
  }

  el.querySelector('.progress > span').style.width = `${pct}%`;
  el.querySelector('.stop').addEventListener('click', () => {
    if (confirm(`Stop “${plan.title}”? Your progress in this plan will be cleared.`)) savePlan(null);
  });
  if (day < 0) {
    el.querySelector('.about').textContent = 'Finished. Well done!';
    main.textContent = 'Start again';
    main.addEventListener('click', () => savePlan({ id: plan.id, done: [], started: dayKey() }));
  } else {
    el.querySelector('.about').textContent = `Day ${day + 1} of ${plan.days.length}: ${plan.days[day]}`;
    main.textContent = `Read day ${day + 1}`;
    main.addEventListener('click', () => readPlanDay(plan));
  }
  return el;
}

async function renderPlans() {
  if (!plans.length) {
    plans = await loadPlans().catch(() => []);
    if (plans.length) await refreshActivePassage();   // plans arrived late: find today's passage now
  }
  const running = activePlan();
  // The running plan first, then the others to choose from (only one plan runs at a time).
  const list = running ? [running] : plans;
  $('plans').replaceChildren(...list.map(planCard));
  if (!plans.length) $('plans').textContent = 'Reading plans are not available offline yet.';
}
$('votd-read').addEventListener('click', () => {
  if (!votd) return;
  readingPlanDay = false;
  reader.openVerse(votd.pos, 'Verse of the day');
});

// ---------- Explore by topic ----------
// The row swipes sideways on a phone; "See all" wraps it into a grid (also the easy way on a computer).
$('topics-toggle').addEventListener('click', () => {
  const expanded = $('topic-row').classList.toggle('expanded');
  $('topics-toggle').setAttribute('aria-expanded', String(expanded));
  $('topics-toggle').textContent = expanded ? 'Show less' : 'See all';
});

// Card size reflects how much a topic holds: small, medium (wide), large (wide and tall).
// With the current 18 topics this gives 7 small (9–54), 8 medium (66–171) and 3 large (Thanks, Wisdom, Prayer).
const sizeFor = (count) => (count >= 200 ? 'large' : count >= 60 ? 'medium' : 'small');

let topics = null;
async function renderTopics() {
  if (topics) return;   // built once; the row doesn't change
  try {
    topics = await fetchJson('data/topics.json');
  } catch {
    $('topic-row').textContent = 'Topics will appear when you are back online.';
    return;
  }
  $('topic-row').replaceChildren(...topics.map((t) => {
    const card = document.createElement('button');
    card.className = `topic-card ${sizeFor(t.passages.length)}`;   // small / medium / large
    card.dataset.topic = t.id;                                       // lets the reader send the icon back here
    card.setAttribute('role', 'listitem');
    const size = sizeFor(t.passages.length);
    card.innerHTML = `<span class="tc-head">${icon(t.icon, size === 'large' ? 28 : 24)}<strong></strong></span>
      <span class="tc-phrase"></span><span class="tc-foot"></span>`;
    card.querySelector('strong').textContent = t.name;
    card.querySelector('.tc-phrase').textContent = `“${t.phrase}”`;
    card.querySelector('.tc-foot').textContent = `${t.ref} · ${t.passages.length} passages`;
    card.setAttribute('aria-label', `${t.name}: ${t.passages.length} passages`);
    card.addEventListener('click', () => {
      readingPlanDay = false;
      reader.openTopic(t, topicIndex[t.id] ?? 0, card.querySelector('svg'));
    });
    return card;
  }));
  reader.setTopics(topics);   // the reader's topic strip lists the same topics
}

// ---------- Go to a verse ----------
const dialog = $('jump');
$('jump-open').addEventListener('click', () => {
  $('jump-error').hidden = true;
  $('jump-input').value = '';
  dialog.showModal();
});
$('jump-cancel').addEventListener('click', () => dialog.close());
$('jump-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  let pos = null;
  let unavailable = false;
  try {
    pos = await parseRef($('jump-input').value);
  } catch {
    unavailable = true;   // the book couldn't load (offline and not saved), not a bad reference
  }
  if (!pos) {
    $('jump-error').textContent = unavailable
      ? "That book isn't saved for offline use yet. Connect to the internet, or use Download all in Settings."
      : 'Couldn’t find that verse. Try “Psalm 23” or “Romans 8:28”.';
    $('jump-error').hidden = false;
    return;
  }
  dialog.close();
  openInFeed(pos);
});

// ---------- Offline download ----------
// Books and word data are saved straight into the offline cache the service worker reads from
// (bible.js saveToCache), and the status reports what is actually stored there.
const absolute = (url) => new URL(url, location.href).href;
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

async function countSavedBooks() {
  const [books, cache] = await Promise.all([loadBooks(), caches.open(BIBLE_CACHE)]);
  const hits = await Promise.all(books.map((b) => cache.match(absolute(bookUrl(b)))));
  return { saved: hits.filter(Boolean).length, total: books.length };
}

// Extra notes that matter for whether downloads actually work offline.
function offlineCaveat() {
  if (!navigator.serviceWorker?.controller) return ' Offline reading starts after the app is reopened once.';
  // iPhone keeps a home-screen app's storage apart from Safari's, so download from the installed app.
  if (ios && !standalone()) return ' On iPhone, add Branch to your home screen and download there.';
  return '';
}

async function showOfflineStatus() {
  if (!('caches' in window)) {
    $('offline-status').textContent = "This browser can't save the Bible for offline use.";
    $('words-status').textContent = '';
    return;
  }
  try {
    const n = await countSavedBooks();
    $('offline-status').textContent = (n.saved === n.total
      ? 'The whole Bible is saved on this phone.'
      : `${n.saved} of ${n.total} books saved. Books are also saved as you read them.`) + offlineCaveat();
  } catch { /* leave the default text */ }
  try {
    const w = await countSavedWordStudy();
    $('words-status').textContent = w.saved === w.total
      ? 'Original-language words are saved on this phone.'
      : w.saved
        ? `Partly saved (${Math.max(1, Math.floor((w.saved / w.total) * 100))}%). Words are also saved as you use them.`
        : 'Words are saved as you use them, or all at once (about an 8 MB download).';
  } catch { /* leave the default text */ }
}

// One handler for both download buttons: same progress, storage-full and connection messages.
async function download(btn, status, what, save) {
  if (!('caches' in window)) { status.textContent = "This browser can't save files for offline use."; return; }
  btn.disabled = true;
  try {
    navigator.storage?.persist?.().catch(() => {});   // ask the browser not to clear it when space runs low
    const r = await save((done, total) => { status.textContent = `Saving… ${Math.round((done / total) * 100)}%`; });
    if (r.full) status.textContent = `Your phone is out of storage space. Free some up, then tap again to finish saving ${what}.`;
    else if (r.failed) status.textContent = `Saved ${r.done} of ${r.total} files. Check your connection and tap again to finish.`;
    else status.textContent = `${what[0].toUpperCase()}${what.slice(1)} is saved on this phone.${offlineCaveat()}`;
  } catch {
    status.textContent = `Couldn't save ${what}. Check your connection and try again.`;
  } finally {
    btn.disabled = false;
  }
}

$('download-all').addEventListener('click', () => download($('download-all'), $('offline-status'), 'the whole Bible',
  async (onProgress) => saveToCache((await loadBooks()).map(bookUrl), onProgress)));
$('download-words').addEventListener('click', () => download($('download-words'), $('words-status'), 'the word study',
  saveWordStudy));

// ---------- Install helper ----------
function showInstallHelp() {
  if (standalone() || store.get('installDismissed', false)) return;
  $('install-steps').textContent = ios
    ? 'In Safari, tap the Share button, then “Add to Home Screen”.'
    : 'Open your browser menu (⋮) and tap “Install app” or “Add to Home screen”.';
  $('install-card').hidden = false;
  $('install-dismiss').addEventListener('click', () => {
    $('install-card').hidden = true;
    store.set('installDismissed', true);
  });
}

// ---------- Start ----------
// The feed comes first and depends only on the book list and the reading position's book.
// Plans are optional and load afterwards, so a plan whose book isn't saved can never stop the feed.
async function start() {
  try {
    await loadBooks();
    renderSaved();
    const pos = store.get('position', START);
    const ok = (await getVerse(pos).catch(() => null)) != null;
    if (!ok && keyOf(pos) !== keyOf(START)) {
      heldPosition = pos;
      toast(`${label(pos)} isn't saved offline yet. Opening ${label(START)}.`);
    }
    await feed.jumpTo(ok ? pos : START);
    setTimeout(showInstallHelp, 4000);
  } catch (err) {
    $('feed-status').textContent = "Couldn't load the Bible. Check your connection and reopen the app.";
    console.error(err);
  }
  plans = await loadPlans().catch(() => []);
  await refreshActivePassage();
}
start();

if ('serviceWorker' in navigator) {
  // When an updated version takes over, this page is still running the old files it started with.
  // Reload once so people see the update straight away, not on their next visit.
  // (Skipped on the very first install, when there was no previous version.)
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline mode unavailable:', e));
}
