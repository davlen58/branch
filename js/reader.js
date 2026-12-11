// A second, full-screen reader for side trips that never moves the main feed's saved place.
//
// Topic mode (from a topic card or the topic strip):
//   Swipe up/down     = the topic's passages, each shown in full on one card (exactly as Nave cites it)
//   Tap a passage     = read on from there, verse by verse
//   Swipe left/right  = previous / next topic
//   ‹ Today           = back to the Today screen (from reading on: ‹ back to the passages)
// Verse mode (verse of the day, plan days): open-ended verse-by-verse reading.
//
// The topic's icon travels from its card into the header (and back) so the reader stays oriented.
import { createFeed } from './feed.js';
import { getRange, rangeLabel } from './bible.js';
import { icon } from './icons.js';
import { toggleWordsIn } from './words.js';

const SWIPE_MIN = 60;       // px a finger must travel sideways to count as a topic change
const SWIPE_RATIO = 1.5;    // ...and mostly sideways, so a slanted vertical swipe doesn't count
const ICON_NAME = 'topic-icon';
// Passage text size by total characters: large up to 140, medium up to 300, reading size beyond.
const SIZE_LARGE_MAX = 140;
const SIZE_MEDIUM_MAX = 300;

// Animate between two states with the View Transitions API where available (Chrome, Edge, Safari 18+);
// elsewhere, or with reduced motion, just apply the change.
// Returns { updated, finished }: the browser runs `update` a moment later, so wait for `updated`
// before doing anything that needs the new state.
function transition(update) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduce) {
    update();
    return { updated: Promise.resolve(), finished: Promise.resolve() };
  }
  const vt = document.startViewTransition(update);
  return { updated: vt.updateCallbackDone.catch(() => {}), finished: vt.finished.catch(() => {}) };
}

export function createReader(feedOptions, { onTopicIndex, startIndexFor = () => 0, onPassageSeen, onClose } = {}) {
  const $ = (id) => document.getElementById(id);
  const root = $('reader');
  const feedEl = $('reader-feed');
  const list = $('reader-passages');
  const strip = $('topic-strip');
  const feed = createFeed(feedEl, feedOptions);
  let topics = [];
  let topic = null;
  let index = 0;
  let mode = 'verses';   // 'passages' (topic cards) or 'verses' (reading verse by verse)
  let pendingTopic = null;   // a topic chosen from the strip while reading on

  const headerIcon = () => $('reader-icon').querySelector('svg');
  const cardIcon = (id) => document.querySelector(`.topic-card[data-topic="${id}"] svg`);

  function show() {
    if (root.hidden) history.pushState({ reader: true }, '');   // so the phone's Back button returns to Today
    root.hidden = false;
  }

  function setMode(m) {
    mode = m;
    list.hidden = m !== 'passages';
    feedEl.hidden = m !== 'verses';
    $('reader-close').textContent = m === 'verses' && topic ? `‹ ${topic.name}` : '‹ Today';
    $('reader-close').setAttribute('aria-label', m === 'verses' && topic ? `Back to ${topic.name} passages` : 'Back to Today');
  }

  function setHeader(t) {
    $('reader-icon').innerHTML = t ? icon(t.icon, 22) : '';
    strip.hidden = !t;
    for (const chip of strip.children) {
      const active = t && chip.dataset.topic === t.id;
      chip.classList.toggle('active', !!active);
      if (active) chip.setAttribute('aria-current', 'true'); else chip.removeAttribute('aria-current');
    }
    const active = strip.querySelector('.active');
    if (active) strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;   // centre it
  }

  function updateCount() {
    $('reader-title').textContent = topic.name;
    $('reader-count').textContent = mode === 'passages'
      ? `${index + 1} of ${topic.passages.length} · ↔ topics`
      : 'Reading on, verse by verse';
  }

  // ---------- Topic strip ----------
  function setTopics(all) {
    topics = all;
    strip.replaceChildren(...all.map((t) => {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.dataset.topic = t.id;
      chip.innerHTML = `${icon(t.icon, 18)}<span></span>`;
      chip.querySelector('span').textContent = t.name;
      chip.addEventListener('click', () => {
        if (t === topic && mode === 'passages') return;
        if (mode === 'verses' && topic) {
          // Leave "reading on" through history first (keeps the phone's Back button in step),
          // then open the chosen topic once that has happened.
          pendingTopic = { t, icon: chip.querySelector('svg') };
          history.back();
          return;
        }
        openTopic(t, startIndexFor(t.id), chip.querySelector('svg'));
      });
      return chip;
    }));
  }

  // ---------- Passage cards ----------
  // Cards are created empty and filled with text only as they come near the screen,
  // so a topic with 500+ passages opens instantly.
  const filler = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) fillCard(e.target);
  }, { root: list, rootMargin: '150% 0px' });

  // Which passage is current: the card under a line 40% down the screen. (A long passage can be
  // several screens tall, so "mostly visible" doesn't work; position does.) Cards are in order,
  // so a binary search over their tops is enough even for 500+ cards.
  function cardAtReadingLine() {
    const line = list.scrollTop + list.clientHeight * 0.4;
    const cards = list.children;
    let lo = 0, hi = cards.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cards[mid].offsetTop <= line) lo = mid; else hi = mid - 1;
    }
    return cards[lo];
  }

  function updateCurrent() {
    if (mode !== 'passages' || !topic || root.hidden || !list.children.length) return;
    const card = cardAtReadingLine();
    const i = Number(card.dataset.i);
    // Position changes and counting are separate: the saved topic position is written only when it
    // actually changes (not on every scroll frame while a card is still loading or failed to load).
    if (i !== index || !list._shown) {
      list._shown = true;
      index = i;
      updateCount();
      onTopicIndex?.(topic.id, index);
    }
    if (card._positions && !card._counted) { card._counted = true; onPassageSeen?.(card._positions); }
  }

  let ticking = false;
  list.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; updateCurrent(); });
  }, { passive: true });

  function makeCard(range, i) {
    // A plain article with two real buttons ("Read on", "Aα Words"), not one big button: screen readers
    // treat everything inside a button as a single item, which would hide the words and the Words button.
    const card = document.createElement('article');
    card.className = 'pcard';
    card.dataset.i = i;
    card.innerHTML = `<div class="pinner"><p class="pref"></p><div class="ptext"></div>
      <div class="pfoot"><button class="pmore link-btn">Read on ›</button>
      <button class="words" aria-pressed="false" aria-label="Show original-language words" hidden>Aα Words</button></div></div>`;
    card.querySelector('.pref').textContent = rangeLabel(range);
    card._range = range;
    // A card whose passage couldn't load retries instead of opening an empty reading.
    const activate = () => (card._filled ? readOn(range) : fillCard(card));
    const wordsBtn = card.querySelector('.words');
    wordsBtn.addEventListener('click', () => toggleWordsIn(
      [...card.querySelectorAll('.pverse')].map((el) => ({ el, pos: el._pos })), wordsBtn));
    // Tapping anywhere on the card (except the Words button; words are handled by words.js) also reads on.
    card.addEventListener('click', (e) => {
      if (!e.target.closest('.words, .w')) activate();
    });
    filler.observe(card);
    return card;
  }

  // Fill a card with the whole passage at full reading size. A long passage makes the card taller
  // than the screen: the reader scrolls through it, and only after its end does the next card snap in.
  // A card is marked filled only once its text has actually arrived; if the book can't load (offline,
  // not saved), the card says so and tries again when tapped, when it comes back into view, or when
  // the phone reconnects.
  async function fillCard(card) {
    if (card._filled || card._loading) return;
    card._loading = true;
    let result;
    try {
      result = await getRange(card._range);
    } catch {
      card._loading = false;
      card.classList.add('unavailable');
      card.querySelector('.ptext').textContent = "This passage isn't saved for offline use yet. It will appear when you're back online.";
      card.querySelector('.pmore').textContent = 'Try again';
      return;
    }
    card._loading = false;
    card._filled = true;
    filler.unobserve(card);
    card.classList.remove('unavailable');
    card.querySelector('.pmore').textContent = 'Read on ›';
    const { verses, total } = result;
    const before = card.offsetHeight;
    const box = card.querySelector('.ptext');
    // Text size follows the passage's total length, not its verse count:
    // one long verse can be longer than three short ones.
    const chars = verses.reduce((n, x) => n + x.text.length, 0);
    box.classList.add(chars <= SIZE_LARGE_MAX ? 'size-l' : chars <= SIZE_MEDIUM_MAX ? 'size-m' : 'size-s');
    // Each verse's text sits in its own element (exactly the verse text), so "Aα Words" can make its words tappable.
    box.replaceChildren(...verses.flatMap(({ pos, text }) => {
      const v = document.createElement('span');
      v.className = 'pverse';
      v.textContent = text;
      v._pos = pos;
      if (total === 1) return [v];
      const n = document.createElement('sup');
      n.className = 'vnum';
      n.textContent = pos.v;
      return [n, v, document.createTextNode(' ')];
    }));
    card.querySelector('.words').hidden = false;
    card.classList.toggle('tall', card.offsetHeight > list.clientHeight + 1);
    // A card above the reader that just grew would push the text they're reading down.
    // Shift the scroll by the same amount so nothing moves (not every browser does this itself).
    const grew = card.offsetHeight - before;
    if (grew && card.offsetTop < list.scrollTop) list.scrollTop += grew;
    card._positions = verses.map((x) => x.pos);
    updateCurrent();
  }

  function scrollToCard(i) {
    const card = list.children[i];
    if (card) list.scrollTop = card.offsetTop;
  }

  function renderPassages(t, startIndex) {
    filler.disconnect();   // release the previous topic's cards (makeCard observes the new ones)
    list._shown = false;   // first updateCurrent for this topic always shows the count
    list.replaceChildren(...t.passages.map(makeCard));
    scrollToCard(startIndex);
    updateCurrent();
  }

  // fromIcon: the tapped card's or chip's icon, which glides into the header.
  // dir: -1 / +1 when arriving by a sideways swipe (slides the cards in from that side).
  async function openTopic(t, startIndex = 0, fromIcon = null, dir = 0) {
    if (fromIcon) fromIcon.style.viewTransitionName = ICON_NAME;
    const { updated, finished } = transition(() => {
      if (fromIcon) fromIcon.style.viewTransitionName = '';
      topic = t;
      index = Math.min(startIndex, t.passages.length - 1);
      show();          // before laying out: hidden elements can't scroll
      setMode('passages');
      setHeader(t);
      renderPassages(t, index);
      updateCount();
      if (fromIcon) headerIcon().style.viewTransitionName = ICON_NAME;
      list.classList.remove('slide-left', 'slide-right');
      if (dir) { void list.offsetWidth; list.classList.add(dir > 0 ? 'slide-left' : 'slide-right'); }
    });
    await updated;
    await finished;
    if (headerIcon()) headerIcon().style.viewTransitionName = '';
  }

  function switchTopic(dir) {
    if (!topic || mode !== 'passages' || !topics.length) return;
    const i = topics.indexOf(topic);
    const next = topics[(i + dir + topics.length) % topics.length];   // wraps around
    openTopic(next, startIndexFor(next.id), null, dir);
  }

  // Back online: fill any cards that couldn't load.
  window.addEventListener('online', () => {
    for (const card of list.querySelectorAll('.pcard.unavailable')) fillCard(card);
  });

  // ---------- Reading on, verse by verse ----------
  async function readOn(range) {
    const [b, c, v] = range;
    history.pushState({ reader: true, readingOn: true }, '');   // phone Back returns to the passages
    setMode('verses');
    updateCount();
    try {
      await feed.jumpTo({ b, c, v });
    } catch {
      history.back();   // couldn't load: return to the passage cards rather than show old verses
    }
  }

  function backToPassages() {
    setMode('passages');
    updateCount();
    scrollToCard(index);
  }

  // ---------- Verse of the day, plan days ----------
  async function openVerse(pos, heading) {
    topic = null;
    setHeader(null);
    show();
    setMode('verses');
    $('reader-title').textContent = heading;
    $('reader-count').textContent = 'Keep swiping to read on';
    await feed.jumpTo(pos);
  }

  // ---------- Closing ----------
  // Back to Today; the header icon glides back to its card.
  function close() {
    const from = headerIcon();
    const to = topic && cardIcon(topic.id);
    if (from && to) from.style.viewTransitionName = ICON_NAME;
    transition(() => {
      if (from) from.style.viewTransitionName = '';
      root.hidden = true;
      topic = null;
      onClose?.();
      if (to) {
        to.scrollIntoView({ block: 'nearest', inline: 'center' });
        to.style.viewTransitionName = ICON_NAME;
      }
    }).finished.then(() => { if (to) to.style.viewTransitionName = ''; });
  }

  // ---------- Gestures and keys ----------
  // Sideways swipe on the passage cards = previous / next topic (vertical scrolling is the browser's).
  let start = null;
  list.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    start = { x: t.clientX, y: t.clientY };
  }, { passive: true });
  list.addEventListener('touchend', (e) => {
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    start = null;
    if (Math.abs(dx) > SWIPE_MIN && Math.abs(dx) > SWIPE_RATIO * Math.abs(dy)) switchTopic(dx < 0 ? 1 : -1);
  }, { passive: true });

  document.addEventListener('keydown', (e) => {
    if (root.hidden) return;
    if (e.key === 'ArrowRight') switchTopic(1);
    if (e.key === 'ArrowLeft') switchTopic(-1);
    if (e.key === 'Escape') history.back();
  });

  $('reader-close').addEventListener('click', () => history.back());
  window.addEventListener('popstate', () => {
    if (root.hidden) return;
    if (pendingTopic) {
      const { t, icon: from } = pendingTopic;
      pendingTopic = null;
      openTopic(t, startIndexFor(t.id), from);
    } else if (mode === 'verses' && topic) backToPassages();
    else close();
  });

  return { openVerse, openTopic, setTopics, refreshSaved: feed.refreshSaved };
}
