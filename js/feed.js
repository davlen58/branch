// The swipe feed. The Bible has ~31,000 verses, so only a small window of
// slides exists in the page at once: more are added ahead of and behind the
// visible verse as the reader swipes, and far-away ones are removed.
import { getVerse, step, label, keyOf, bibleIsUrl } from './bible.js';
import { toggleWords } from './words.js';

const BATCH = 8;        // slides added at a time
const MAX_SLIDES = 40;  // slides kept in the page at most

// The Save button's look: ♡ Save / ♥ Saved. Shared with the topic passage cards (reader.js).
export function setSaved(item, saved) {
  const btn = item.querySelector('.save');
  btn.setAttribute('aria-pressed', String(saved));
  btn.textContent = saved ? '♥ Saved' : '♡ Save';
}

// The row of actions under a verse or a topic passage: Save, Share, Aα Words, Bible.is.
// `item` is a verse { b, c, v } or a passage { b, c, v, c2, v2 }; getText() returns its text when tapped.
// The caller wires the Words button (verses and passages show words differently).
export function makeActions(item, getText, { isSaved, onToggleSave, onShare }) {
  const kind = item.c2 ? 'passage' : 'verse';
  const box = document.createElement('div');
  box.className = 'actions';
  box.innerHTML = `
    <button class="save" aria-label="Save ${kind}">♡ Save</button>
    <button class="share" aria-label="Share ${kind}">Share</button>
    <button class="words" aria-pressed="false" aria-label="Show original-language words">Aα Words</button>
    <a class="open" target="_blank" rel="noopener">Bible.is ↗</a>`;
  box.querySelector('.open').href = bibleIsUrl(item);
  setSaved(box, isSaved(item));
  box.querySelector('.save').addEventListener('click', () => setSaved(box, onToggleSave(item, getText())));
  box.querySelector('.share').addEventListener('click', () => onShare(item, getText()));
  return box;
}

// Calls onDouble(item, x, y) when an element matching itemSelector inside `el` is double-tapped
// (touch or mouse). Taps on buttons, links and underlined words never count, and a finger that
// moved was a swipe, not a tap. Used by verse slides and topic passage cards.
const DOUBLE_TAP_MS = 320;
const MOVE_LIMIT = 12;   // px
export function addDoubleTap(el, itemSelector, onDouble) {
  let down = null;
  let lastTap = null;
  el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  el.addEventListener('pointerup', (e) => {
    const item = e.target.closest(itemSelector);
    const moved = !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > MOVE_LIMIT;
    down = null;
    // A tap on an underlined word opens its definition (words.js, on click) and never counts.
    if (!item || moved || e.target.closest('button, a, .w')) { lastTap = null; return; }
    const now = performance.now();
    if (lastTap && lastTap.item === item && now - lastTap.time < DOUBLE_TAP_MS
        && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
      lastTap = null;
      onDouble(item, e.clientX, e.clientY);
    } else {
      lastTap = { item, time: now, x: e.clientX, y: e.clientY };
    }
  });
  // A mouse double-click would also select a word; clear that so only the heart shows.
  el.addEventListener('dblclick', (e) => {
    if (e.target.closest(itemSelector) && !e.target.closest('button, a')) window.getSelection()?.removeAllRanges();
  });
}

// A heart that pops up where the reader tapped.
export function heartBurst(item, x, y) {
  const r = item.getBoundingClientRect();
  const h = document.createElement('span');
  h.className = 'heart-burst';
  h.textContent = '♥';
  h.style.left = `${x - r.left}px`;
  h.style.top = `${y - r.top}px`;
  item.append(h);
  h.addEventListener('animationend', () => h.remove());
}

export function createFeed(el, { onVerse, isSaved, onToggleSave, onShare }) {
  let busy = false;
  const posOf = (slide) => JSON.parse(slide.dataset.pos);
  const slideHeight = () => el.clientHeight;

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) onSlideVisible(e.target);
  }, { root: el, threshold: 0.6 });

  function makeSlide(pos, text) {
    const s = document.createElement('article');
    s.className = 'slide';
    s.dataset.pos = JSON.stringify(pos);
    s.innerHTML = '<p class="verse"></p><p class="ref"></p>';
    s.querySelector('.verse').textContent = text;
    s.querySelector('.ref').textContent = `${label(pos)} · BSB`;
    s.append(makeActions(pos, () => text, { isSaved, onToggleSave, onShare }));
    const wordsBtn = s.querySelector('.words');
    wordsBtn.addEventListener('click', () => toggleWords(s, pos, wordsBtn));
    io.observe(s);
    return s;
  }

  // Double-tap a verse to save it (like Instagram: it only ever saves, never un-saves;
  // the ♥ Saved button is how you remove one).
  addDoubleTap(el, '.slide', (slide, x, y) => {
    const pos = posOf(slide);
    if (!isSaved(pos)) setSaved(slide, onToggleSave(pos, slide.querySelector('.verse').textContent));
    heartBurst(slide, x, y);
  });


  // Every jump gets a number. Work that finishes after a newer jump has started is thrown away,
  // so a slow book download can never overwrite the place the reader asked for last.
  let generation = 0;

  // Slides next to `from`. If a neighbouring book can't load (offline and not saved), stop at that
  // edge and return what we have: the reader can still scroll through everything already loaded.
  async function buildSlides(from, dir, count) {
    const out = [];
    let pos = from;
    try {
      for (let i = 0; i < count; i++) {
        pos = await step(pos, dir);
        if (!pos) break;
        out.push(makeSlide(pos, await getVerse(pos)));
      }
    } catch { /* stop at the edge of what's available */ }
    return dir > 0 ? out : out.reverse();
  }

  async function append(gen) {
    const last = el.lastElementChild;
    if (!last) return;
    const slides = await buildSlides(posOf(last), 1, BATCH);
    if (gen === generation) el.append(...slides);
  }

  async function prepend(gen) {
    const first = el.firstElementChild;
    if (!first) return;
    const slides = await buildSlides(posOf(first), -1, BATCH);
    if (gen !== generation || !slides.length) return;
    el.prepend(...slides);
    el.scrollTop += slides.length * slideHeight();   // keep the current verse in place
  }

  function removeSlide(s) {
    io.unobserve(s);
    s.remove();
  }

  function trim(current) {
    while (el.children.length > MAX_SLIDES) {
      const idx = [...el.children].indexOf(current);
      if (idx > el.children.length - 1 - idx) {
        removeSlide(el.firstElementChild);
        el.scrollTop -= slideHeight();
      } else {
        removeSlide(el.lastElementChild);
      }
    }
  }

  async function onSlideVisible(slide) {
    onVerse(posOf(slide));
    if (busy) return;
    busy = true;
    const gen = generation;
    try {
      const idx = [...el.children].indexOf(slide);
      if (el.children.length - 1 - idx < BATCH / 2) await append(gen);
      if (gen === generation && idx < BATCH / 2) await prepend(gen);
      if (gen === generation) trim(slide);
    } finally {
      if (gen === generation) busy = false;
    }
  }

  // Throws if the verse itself can't be loaded (the caller shows a message); neighbours that can't load
  // are simply left out.
  async function jumpTo(pos) {
    const gen = ++generation;
    busy = true;
    try {
      const text = await getVerse(pos);
      if (gen !== generation) return;
      for (const s of el.children) io.unobserve(s);
      el.replaceChildren(makeSlide(pos, text));
      await append(gen);
      const before = await buildSlides(pos, -1, BATCH);
      if (gen !== generation) return;
      el.prepend(...before);
      el.scrollTop = before.length * slideHeight();
    } finally {
      if (gen === generation) busy = false;
    }
  }

  function refreshSaved() {
    for (const s of el.children) setSaved(s, isSaved(posOf(s)));
  }

  return { jumpTo, refreshSaved, keyOf };
}
