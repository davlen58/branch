// Memory practice for saved verses (opened from the Saved page).
//
// Five games, chosen freely; the order below is the suggested ladder from easiest to hardest:
//   Put in order   tap the verse's phrases in the right order
//   Fill the blank pick the missing words from a few choices
//   Fade away      say the verse aloud while more and more words disappear
//   First letters  say it from the first letter of each word (tap a letter to peek)
//   Type it        type it from memory, word by word
// A saved passage is practised one verse at a time.
// Progress is kept on the phone ('memory' in store.js) and is separate from the reading streak.
// There is no schedule: people come back to any verse whenever they want to refresh it.
import { getRange, itemKey, itemLabel } from './bible.js';
import * as store from './store.js';

export const GAMES = [
  { id: 'order', name: 'Put in order' },
  { id: 'blanks', name: 'Fill the blank' },
  { id: 'fade', name: 'Fade away' },
  { id: 'letters', name: 'First letters' },
  { id: 'type', name: 'Type it' },
];

// ---------- Progress: { [itemKey]: { n: units, [gameId]: [unit indexes done] } } ----------
const loadProgress = () => store.get('memory', {});

function markDone(item, unit, units, game) {
  const all = loadProgress();
  const p = all[itemKey(item)] ?? {};
  p.n = units;
  p[game] = [...new Set([...(p[game] ?? []), unit])];
  all[itemKey(item)] = p;
  store.set('memory', all);
}

const doneFor = (item, unit, game) => (loadProgress()[itemKey(item)]?.[game] ?? []).includes(unit);

// How many of the five games are finished for every verse of this item (0–5).
export function gamesLearned(item) {
  const p = loadProgress()[itemKey(item)];
  if (!p) return 0;
  return GAMES.filter((g) => (p[g.id]?.length ?? 0) >= p.n).length;
}

// ---------- Words ----------
const tokensOf = (text) => text.split(/\s+/).filter(Boolean);
// The word itself, without the punctuation and quotation marks around it.
const core = (token) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const lower = (s) => s.toLowerCase().replace(/’/g, "'");

// Does a typed word count as the expected word? Used by "Type it".
// typed: what the person typed for this word (may include punctuation, any capitalization).
// expected: the verse's token, e.g. "Me," or "“Remain".
// Spelling counts (phones autocorrect), but capitals, punctuation, quotation marks and apostrophes
// don't: "lords" matches "Lord’s,". A token with no letters at all (a stray quote mark) always matches.
const bare = (s) => lower(s).replace(/[^\p{L}\p{N}]/gu, '');
export function wordsMatch(typed, expected) {
  const want = bare(expected);
  return want === '' || bare(typed) === want;
}

// "Type it" splits words the BSB joins with a dash ("born—to") so each half is typed as its own word.
const typingWordsOf = (text) => text.match(/[^\s—–]+[—–]?|[—–]/g) ?? [];

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Phrases for "Put in order": break after punctuation, or every 4 words.
function phrasesOf(tokens) {
  const out = [];
  let cur = [];
  for (const t of tokens) {
    cur.push(t);
    if ((/[,;:.!?”]$/.test(t) && cur.length >= 2) || cur.length === 4) { out.push(cur.join(' ')); cur = []; }
  }
  if (cur.length) out.push(cur.join(' '));
  return out;
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

function shake(btn) {
  btn.classList.remove('wrong');
  void btn.offsetWidth;
  btn.classList.add('wrong');
}

// ---------- The practice screen ----------
export function createMemory({ onClose } = {}) {
  const $ = (id) => document.getElementById(id);
  const root = $('memory');
  const stage = $('mem-stage');
  let item = null;
  let units = [];        // the verse texts being practised (one for a verse, several for a passage)
  let unit = 0;
  let game = 'order';
  let leaving = false;

  async function open(saved) {
    item = saved;
    units = [saved.text];
    if (saved.c2) {
      try {
        const { verses } = await getRange([saved.b, saved.c, saved.v, saved.c2, saved.v2]);
        if (verses.length) units = verses.map((x) => x.text);
      } catch { /* book not available offline: practise the passage as one piece */ }
    }
    unit = 0;
    game = nextGame();
    if (root.hidden) history.pushState({ memory: true }, '');
    root.hidden = false;
    render();
  }

  // The first game in the ladder not yet finished for this verse (or the first, once all are done).
  const nextGame = () => (GAMES.find((g) => !doneFor(item, unit, g.id)) ?? GAMES[0]).id;

  function render() {
    $('mem-title').textContent = itemLabel(item);
    $('mem-sub').textContent = units.length > 1 ? `Verse ${unit + 1} of ${units.length}` : 'Memory practice';
    $('mem-games').replaceChildren(...GAMES.map((g) => {
      const chip = el('button', `chip${g.id === game ? ' active' : ''}`, `${doneFor(item, unit, g.id) ? '✓ ' : ''}${g.name}`);
      if (g.id === game) chip.setAttribute('aria-current', 'true');
      chip.addEventListener('click', () => { game = g.id; render(); });
      return chip;
    }));
    $('mem-nav').hidden = units.length < 2;
    $('mem-prev').disabled = unit === 0;
    $('mem-next').disabled = unit === units.length - 1;
    stage.replaceChildren();
    const tokens = tokensOf(units[unit]);
    ({ order, blanks, fade, letters, type })[game](game === 'type' ? typingWordsOf(units[unit]) : tokens);
  }

  function goToUnit(i) {
    unit = i;
    game = nextGame();
    render();
  }
  $('mem-prev').addEventListener('click', () => goToUnit(unit - 1));
  $('mem-next').addEventListener('click', () => goToUnit(unit + 1));

  // Shown when a game is finished: what next?
  function complete() {
    markDone(item, unit, units.length, game);
    const box = el('div', 'mem-done');
    box.append(el('p', 'mem-done-title', 'Well done!'));
    const actions = el('div', 'mem-actions');
    const again = el('button', 'btn ghost', 'Again');
    again.addEventListener('click', render);
    actions.append(again);
    const i = GAMES.findIndex((g) => g.id === game);
    if (i < GAMES.length - 1) {
      const next = el('button', 'btn', `Next: ${GAMES[i + 1].name}`);
      next.addEventListener('click', () => { game = GAMES[i + 1].id; render(); });
      actions.append(next);
    }
    if (unit < units.length - 1) {
      const nextVerse = el('button', 'btn', 'Next verse ›');
      nextVerse.addEventListener('click', () => goToUnit(unit + 1));
      actions.append(nextVerse);
    }
    box.append(actions);
    stage.append(box);
    // Refresh the chips' check marks without rebuilding the finished game.
    for (const chip of $('mem-games').children) {
      const g = GAMES.find((x) => chip.textContent.endsWith(x.name));
      chip.textContent = `${doneFor(item, unit, g.id) ? '✓ ' : ''}${g.name}`;
    }
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  const hint = (text) => stage.append(el('p', 'mem-hint muted', text));

  // ---------- Put in order ----------
  function order(tokens) {
    hint('Tap the phrases in order.');
    const phrases = phrasesOf(tokens);
    const built = el('p', 'mem-verse');
    const pool = el('div', 'mem-pool');
    let next = 0;
    let shuffled = shuffle(phrases);
    if (phrases.length > 1) while (shuffled.every((p, i) => p === phrases[i])) shuffled = shuffle(phrases);
    for (const text of shuffled) {
      const b = el('button', 'mem-piece', text);
      b.addEventListener('click', () => {
        if (text !== phrases[next]) { shake(b); return; }   // compare text: two phrases can be identical
        built.append(`${next ? ' ' : ''}${text}`);
        b.remove();
        if (++next === phrases.length) complete();
      });
      pool.append(b);
    }
    stage.append(built, pool);
  }

  // ---------- Fill the blank ----------
  function blanks(tokens) {
    hint('Choose the missing word.');
    const candidates = tokens.map((t, i) => i).filter((i) => core(tokens[i]).length >= 3);
    const count = Math.min(8, Math.max(1, Math.round(candidates.length * 0.3)));
    const picked = shuffle(candidates).slice(0, count).sort((a, b) => a - b);
    const verse = el('p', 'mem-verse');
    const slots = new Map();
    tokens.forEach((t, i) => {
      if (i) verse.append(' ');
      if (!picked.includes(i)) { verse.append(t); return; }
      const slot = el('span', 'mem-blank', '_'.repeat(Math.max(3, core(t).length)));
      slots.set(i, slot);
      verse.append(slot);
    });
    const choices = el('div', 'mem-pool');
    stage.append(verse, choices);
    const fallback = ['Lord', 'love', 'grace', 'faith', 'peace', 'light', 'heart', 'life'];
    let k = 0;
    const ask = () => {
      if (k === picked.length) { complete(); return; }
      const i = picked[k];
      const answer = core(tokens[i]);
      for (const s of slots.values()) s.classList.remove('current');
      slots.get(i).classList.add('current');
      const others = shuffle([...new Set([...tokens.map(core), ...fallback])]
        .filter((w) => w.length >= 3 && lower(w) !== lower(answer))).slice(0, 3);
      choices.replaceChildren(...shuffle([answer, ...others]).map((w) => {
        const b = el('button', 'mem-piece', w);
        b.addEventListener('click', () => {
          if (w !== answer) { shake(b); return; }
          const slot = slots.get(i);
          slot.textContent = tokens[i];
          slot.classList.remove('current');
          slot.classList.add('filled');
          k++;
          ask();
        });
        return b;
      }));
    };
    ask();
  }

  // ---------- Fade away ----------
  function fade(tokens) {
    const steps = [0, 0.25, 0.5, 0.75, 1];
    const hideOrder = shuffle(tokens.map((t, i) => i));
    let round = 0;
    const help = el('p', 'mem-hint muted');
    const verse = el('p', 'mem-verse');
    const button = el('button', 'btn');
    const draw = () => {
      const hidden = new Set(hideOrder.slice(0, Math.round(steps[round] * tokens.length)));
      help.textContent = round === 0
        ? 'Read the verse aloud, then hide some words.'
        : 'Say the whole verse aloud. Tap a blank to peek.';
      verse.replaceChildren();
      tokens.forEach((t, i) => {
        if (i) verse.append(' ');
        if (!hidden.has(i)) { verse.append(t); return; }
        const blank = el('button', 'mem-blank', '_'.repeat(Math.max(2, core(t).length)));
        blank.setAttribute('aria-label', 'Hidden word: tap to peek');
        blank.addEventListener('click', () => { blank.textContent = t; blank.classList.add('filled'); });
        verse.append(blank);
      });
      button.textContent = round === steps.length - 1 ? 'I said it' : 'Hide more words';
    };
    button.addEventListener('click', () => {
      if (round === steps.length - 1) { button.remove(); complete(); return; }
      round++;
      draw();
    });
    stage.append(help, verse, button);
    draw();
  }

  // ---------- First letters ----------
  function letters(tokens) {
    hint('Say the verse from the first letters. Tap a letter to peek.');
    const verse = el('p', 'mem-verse mem-letters');
    tokens.forEach((t, i) => {
      if (i) verse.append(' ');
      const w = core(t);
      if (!w) { verse.append(t); return; }
      const start = t.indexOf(w);
      const short = t.slice(0, start) + w[0] + t.slice(start + w.length);
      const b = el('button', 'mem-letter', short);
      b.setAttribute('aria-label', 'Tap to show this word');
      b.addEventListener('click', () => { b.textContent = b.textContent === t ? short : t; });
      verse.append(b);
    });
    const done = el('button', 'btn', 'I said it');
    done.addEventListener('click', () => { done.remove(); complete(); });
    stage.append(verse, done);
  }

  // ---------- Type it ----------
  function type(tokens) {
    hint('Type the verse from memory. Words appear as you get them right.');
    const verse = el('p', 'mem-verse');
    const input = el('textarea', 'mem-input');
    input.rows = 3;
    input.setAttribute('autocapitalize', 'sentences');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('spellcheck', 'false');
    input.setAttribute('aria-label', 'Type the verse');
    const peek = el('button', 'btn ghost', 'Show next word');
    let finished = false;
    // A word ending in a dash ("born—") joins the next one on screen without a space.
    const gap = (i) => (i && !/[—–]$/.test(tokens[i - 1]) ? ' ' : '');
    const typedWords = () => input.value.split(/[\s—–]+/).filter(Boolean);
    // How far the typing has got: n = verse words revealed, used = typed words consumed.
    // A token with no letters (a lone dash or quote mark) is revealed without using up a typed word.
    const matched = () => {
      const typed = typedWords();
      let n = 0;
      let used = 0;
      while (n < tokens.length) {
        if (!bare(tokens[n])) n++;
        else if (used < typed.length && wordsMatch(typed[used], tokens[n])) { n++; used++; }
        else break;
      }
      return { n, used };
    };
    const draw = () => {
      const { n } = matched();
      verse.replaceChildren();
      tokens.forEach((t, i) => {
        verse.append(gap(i));
        verse.append(i < n ? t : el('span', i === n ? 'mem-blank current' : 'mem-blank', '_'.repeat(Math.max(2, core(t).length))));
      });
      if (n === tokens.length && !finished) {
        finished = true;
        input.disabled = true;
        peek.remove();
        complete();
      }
    };
    input.addEventListener('input', draw);
    peek.addEventListener('click', () => {
      const { n, used } = matched();
      if (n >= tokens.length) return;
      const typed = typedWords().slice(0, used);
      input.value = `${[...typed, core(tokens[n]) || tokens[n]].join(' ')} `;
      input.focus();
      draw();
    });
    stage.append(verse, input, peek);
    draw();
  }

  // ---------- Closing ----------
  // Through history, like the reader, so the phone's Back button closes it; one step at a time.
  function leave() {
    if (leaving || root.hidden) return;
    leaving = true;
    history.back();
  }
  $('mem-close').addEventListener('click', leave);
  document.addEventListener('keydown', (e) => {
    if (!root.hidden && e.key === 'Escape') leave();
  });
  window.addEventListener('popstate', () => {
    leaving = false;
    if (root.hidden) return;
    root.hidden = true;
    stage.replaceChildren();
    onClose?.();
  });

  return { open };
}
