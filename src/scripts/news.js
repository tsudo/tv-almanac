import { NEWS } from '../config/site.js';
import { remember, takeTurns } from '../lib/turns.js';
import { api } from './api.js';
import { CARDS, startCards } from './cards.js';
import { favored, isOn } from './settings.js';
import { $, clock, every, hourOf, make, show } from './util.js';

const NEWS_MS = 10 * 60_000;
const OLD_MS = 3 * 60 * 60_000; // headlines older than this say when they are from
const HEADLINES_SHOWN = 5; // fewer when they do not fit
const ROTATE_S = 25; // seconds in view, so a turn waits while something covers it

const good = new Map(); // source id -> { id, name, items, at }, kept when a later load fails
const next = new Map(); // source id -> first headline to show on its next turn
let missing = new Set();
let failed = false;
let turn = 0; // even turns show headlines, odd turns show a card
let past = []; // cards already tried, oldest first
let shownId = null; // the source on screen
let cursor = { turn: -1, start: 0 };

const TOPICS = new Map(NEWS.map((s) => [s.id, s.topic ?? 'news']));

/** The icon beside a source's name. Cards have none. */
function showIcon(topic) {
  $('news-icon').toggleAttribute('hidden', !topic);
  if (topic) $('news-icon').firstElementChild.setAttribute('href', `#topic-${topic}`);
}

function drawHeadlines({ id, name, items, at }) {
  showIcon(TOPICS.get(id));
  const old = missing.has(id) || Date.now() - at > OLD_MS;
  show('news-source', old ? `${name}, last updated ${clock(at)}` : name, old);
  // Each time a source comes around, start after the last headline it showed.
  if (cursor.turn !== turn) cursor = { turn, start: (next.get(id) ?? 0) % items.length };
  const ordered = [...items.slice(cursor.start), ...items.slice(0, cursor.start)].slice(0, HEADLINES_SHOWN);
  $('headlines').replaceChildren(...ordered.map((item) => {
    const li = document.createElement('li');
    const a = make('a', '', item.title);
    a.href = item.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    li.append(a);
    return li;
  }));
  shownId = id;
  fitHeadlines();
}

/** Drops the ones that wrapped into the clipped second column, so a remote cannot land on them. */
function fitHeadlines() {
  const [first, ...rest] = $('headlines').children;
  if (!first) return;
  for (const li of rest) if (li.offsetLeft > first.offsetLeft) li.remove();
  next.set(shownId, cursor.start + $('headlines').children.length);
}

const SHOWN = new Set(NEWS.filter((s) => isOn(s.science ? 'science' : 'headlines')).map((s) => s.id));
const HEADLINES = SHOWN.size > 0;

function showOnly(id) {
  for (const el of ['headlines', ...CARDS.map((c) => c.id)]) $(el).hidden = el !== id;
}

function drawNews() {
  showOnly('headlines');
  const sources = NEWS.filter((s) => good.has(s.id)).map((s) => good.get(s.id));
  if (sources.length) drawHeadlines(sources[(turn / 2) % sources.length]);
  else show('news-source', failed || missing.size ? 'Headlines unavailable' : 'Headlines loading', failed || missing.size > 0);
}

// Move to the next card that has something to show.
function drawNextCard() {
  for (const id of takeTurns(CARDS.map((c) => c.id), favored(hourOf(Date.now())).cards, past)) {
    const card = CARDS.find((c) => c.id === id);
    const title = card.draw(Date.now());
    if (!title) continue;
    past = remember(past, id);
    showOnly(id);
    show('news-source', title);
    showIcon(null);
    card.fit?.();
    return;
  }
}

// A picture card, Zen, the overnight clock or a warning is over the sidebar.
const covered = () => ['carded', 'zen-mode', 'asleep', 'storm-mode'].some((c) => document.body.classList.contains(c));
let redraw = false; // headlines arrived while covered, and what fits can only be measured in view

function everyTurn(step) {
  let seen = 0;
  setInterval(() => {
    if (covered()) return;
    if (redraw) {
      redraw = false;
      if (turn % 2 === 0 && !choosing()) drawNews();
    }
    // The space shrinks when the forecast or an alert arrives.
    if (!$('headlines').hidden && !choosing()) fitHeadlines();
    seen += 1;
    if (seen < ROTATE_S || choosing()) return;
    seen = 0;
    step();
  }, 1000);
}

// Do not swap headlines while someone is choosing one.
const choosing = () => $('headlines').contains(document.activeElement);

export function startNews() {
  startCards();
  if (!HEADLINES && !CARDS.length) {
    $('news').hidden = true;
    return;
  }
  if (!HEADLINES) {
    turn = 1;
    drawNextCard();
    everyTurn(drawNextCard);
    return;
  }
  every(NEWS_MS, async () => {
    try {
      const data = await api('news');
      if (!Array.isArray(data.sources)) throw new TypeError('news reply has no sources');
      const wanted = data.sources.filter((s) => SHOWN.has(s.id));
      missing = new Set(wanted.filter((s) => !s.items).map((s) => s.id));
      for (const s of wanted) if (s.items) good.set(s.id, { ...s, at: data.at });
      failed = false;
    } catch (err) {
      console.warn('news failed', err.message);
      missing = new Set(good.keys());
      failed = true;
    }
    if (covered()) redraw = true;
    else if (turn % 2 === 0 && !choosing()) drawNews();
    return !failed;
  });
  everyTurn(() => {
    turn += CARDS.length ? 1 : 2; // with no cards, every turn is headlines
    if (turn % 2) drawNextCard();
    else drawNews();
  });
}
