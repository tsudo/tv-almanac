// The cards that take turns with the headlines. Each returns a title, or null when it has nothing to show.
import { SPORTS, TEAM } from '../config/site.js';
import { CHRISTMAS } from '../config/christmas.js';
import { WORDS, WORDS_START } from '../config/words.js';
import { daysBetween, monthGrid, pickGames, seasonAt, yearProgress } from '../lib/almanac.js';
import { CENTER, PLACE } from '../lib/place.js';
import { readHistory, turnOf, wordOn } from '../lib/daily.js';
import { seasonOf } from '../lib/places.js';
import { moonPath, moonPhase, sunTimes } from '../lib/sky.js';
import { api } from './api.js';
import { isOn, settings } from './settings.js';
import { $, clock, dateParts, every, getJson, make, monthDay, monthYear, weekday } from './util.js';

const GAMES_MS = 30 * 60_000;
const GAMES_MAX_AGE_MS = 24 * 3600_000;
const GAMES_SHOWN = 4;
const CLIMATE_MS = 60 * 60_000;
const DAILY_MS = 60 * 60_000;
const EVENTS_SHOWN = 4; // fewer when they do not fit

const SKY_SLIDES = isOn('sky') && settings.frame !== 'fixed'; // they already show the sun and moon

const CHARTS = isOn('hours') && settings.frame !== 'fixed'; // one of them has the normals and records

let games = null; // last good reply
let climate = null;
let history = null; // { date, events }
let event = 0; // where the history card left off
let tale = Math.floor(Date.now() / 3600_000); // the Christmas card starts somewhere new after a reload

const sunToday = (now) => sunTimes(...dateParts(now), CENTER.lat, CENTER.lon);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function drawSky(now) {
  const { rise, set } = sunToday(now);
  $('sunrise').textContent = clock(rise);
  $('sunset').textContent = clock(set);
  const minutes = Math.round((set - rise) / 60_000);
  $('daylight').textContent = `${Math.floor(minutes / 60)} h ${minutes % 60} min of daylight`;
  // The sun travels the arc from left to right between sunrise and sunset.
  const angle = Math.PI * (1 - (now - rise) / (set - rise));
  $('sun-dot').style.display = now < rise || now > set ? 'none' : '';
  $('sun-dot').setAttribute('cx', String(60 + 50 * Math.cos(angle)));
  $('sun-dot').setAttribute('cy', String(56 - 50 * Math.sin(angle)));
  const moon = moonPhase(now);
  $('moon-shape').setAttribute('d', moonPath(moon.angle, 10));
  $('moon-text').textContent = moon.name;
  $('moon-lit').textContent = `${moon.lit}% lit`;
  return 'Sun and moon';
}

/** Normals and records for today, or null. They belong to one date, so yesterday's are never shown as today's. */
export const climateToday = (now) => (climate?.date === dateParts(now).map((n) => String(n).padStart(2, '0')).join('-') ? climate : null);

function drawSeason(now) {
  const season = seasonAt(now);
  const today = dateParts(now);
  $('season-bar').style.width = `${((now - season.start) / (season.end - season.start)) * 100}%`;
  $('season-day').textContent = `Day ${daysBetween(dateParts(season.start), today) + 1} of ${season.name.toLowerCase()}`;
  const wait = daysBetween(today, dateParts(season.end));
  $('season-next').textContent = `${season.next.marker} ${wait ? `in ${plural(wait, 'day')}` : 'today'}, ${monthDay(season.end)}`;

  const [a, b] = [sunToday(now), sunToday(now - 24 * 3600_000)];
  const change = Math.round((a.set - a.rise - (b.set - b.rise)) / 1000);
  const amount = Math.abs(change) >= 60 ? `${Math.floor(Math.abs(change) / 60)} min ${Math.abs(change) % 60} s` : `${Math.abs(change)} s`;
  $('day-change').textContent = change ? `${amount} ${change > 0 ? 'longer' : 'shorter'} than yesterday` : 'Same as yesterday';

  for (const el of document.querySelectorAll('#season .climate')) el.hidden = CHARTS;
  const fresh = climateToday(now);
  $('normals').textContent = fresh ? `${fresh.high}° / ${fresh.low}°` : 'Unavailable';
  $('record-high').textContent = fresh ? `${fresh.recordHigh.temp}° in ${fresh.recordHigh.year}` : 'Unavailable';
  $('record-low').textContent = fresh ? `${fresh.recordLow.temp}° in ${fresh.recordLow.year}` : 'Unavailable';
  return `${season.name} in ${PLACE.name}`;
}

function drawCalendar(now) {
  const [year, month, day] = dateParts(now);
  $('calendar').replaceChildren(
    ...['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => make('span', 'weekday', d)),
    ...monthGrid(year, month).map((d) => make('span', d === day ? 'today' : d && d < day ? 'past' : '', d ? String(d) : '')),
  );
  return monthYear(now);
}

function drawYear(now) {
  const [year, month, day] = dateParts(now);
  const p = yearProgress(year, month, day);
  $('year-percent').textContent = `${p.percent}%`;
  $('year-days').textContent = `Day ${p.dayOfYear} of ${p.total}. ${p.left ? `${plural(p.left, 'day')} left.` : 'Last day of the year.'}`;
  const daysIn = monthGrid(year, month).filter(Boolean).length;
  $('year-months').replaceChildren(...[...'JFMAMJJASOND'].map((letter, i) => {
    const cell = make('span', '', '');
    const fill = make('i', '', '');
    fill.style.height = `${i + 1 < month ? 100 : i + 1 === month ? (day / daysIn) * 100 : 0}%`;
    const bar = make('span', 'bar', '');
    bar.append(fill);
    cell.append(bar, letter);
    return cell;
  }));
  return `${year} so far`;
}

function when(game, now) {
  if (game.state === 'in' || (game.timeKnown && game.start <= now)) return 'Now';
  const days = daysBetween(dateParts(now), dateParts(game.start));
  const date = days === 0 ? 'Today' : days < 7 ? weekday(game.start) : monthDay(game.start);
  return game.timeKnown ? `${date} ${clock(game.start)}` : date;
}

function drawGames(now) {
  if (!games || now - games.at > GAMES_MAX_AGE_MS) return null;
  const { next, last } = pickGames(games.games, now, GAMES_SHOWN);
  if (!next.length && !last) return null;
  const label = (id) => SPORTS.find((s) => s.id === id)?.label ?? '';
  $('game-list').replaceChildren(...next.map((g) => {
    const li = document.createElement('li');
    li.append(make('span', 'when', when(g, now)), make('b', '', `${g.place} ${g.opponent}`), make('span', 'sport', [label(g.sport), g.tv].filter(Boolean).join(', ')));
    return li;
  }));
  const missing = games.failed.map(label).filter(Boolean);
  $('last-game').textContent = missing.length
    ? `Not loaded: ${missing.join(', ')}`
    : last ? `Last: ${last.result.won ? 'beat' : 'lost to'} ${last.opponent} ${last.result.score} (${label(last.sport)})` : '';
  return TEAM;
}

/* ---------- Today in history and word of the day ---------- */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dateKey = (now) => dateParts(now).join('-'); // each belongs to one date, so yesterday's is never shown

async function loadHistory() {
  const now = Date.now();
  if (history?.date === dateKey(now)) return;
  const [, month, day] = dateParts(now);
  const two = (n) => String(n).padStart(2, '0');
  const events = readHistory(await getJson(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/selected/${two(month)}/${two(day)}`));
  if (!events.length) throw new Error('no events');
  history = { date: dateKey(now), events };
}

function drawHistory(now) {
  if (history?.date !== dateKey(now)) return null;
  const { events } = history;
  $('history').replaceChildren(...turnOf(events, event, EVENTS_SHOWN).map(({ year, text }) => {
    const li = document.createElement('li');
    li.append(make('b', '', year), make('span', '', text));
    return li;
  }));
  return `${MONTHS[dateParts(now)[1] - 1]} ${dateParts(now)[2]} in history, from Wikipedia`;
}

// Runs once the card has the space to itself, since only then is it known which events fit.
function fitHistory() {
  const { events } = history;
  const [first, ...rest] = $('history').children;
  for (const li of rest) if (li.offsetLeft > first.offsetLeft) li.remove();
  event = (event + $('history').children.length) % events.length;
}

function drawWord(now) {
  const [word, kind, meaning, example] = wordOn(WORDS, daysBetween(WORDS_START, dateParts(now)));
  $('word-name').textContent = word;
  $('word-kind').textContent = kind;
  $('word-meanings').replaceChildren(make('p', '', meaning), make('p', 'example', example));
  return 'Word of the day';
}

/** A new fact or piece of lore each time the card comes up, during the holidays only. */
function drawChristmas(now) {
  if (!seasonOf(dateParts(now)).holiday) return null;
  const [kind, name, text] = CHRISTMAS[tale % CHRISTMAS.length];
  tale += 1;
  $('christmas-name').textContent = name;
  $('christmas-text').textContent = text;
  return kind === 'lore' ? 'Christmas lore' : 'Christmas fact';
}

export const CARDS = [
  { id: 'sky', draw: drawSky, setting: 'cards' },
  { id: 'games', draw: drawGames, setting: 'sports' },
  { id: 'history', draw: drawHistory, fit: fitHistory, setting: 'history' },
  { id: 'christmas', draw: drawChristmas, setting: 'christmas' },
  { id: 'season', draw: drawSeason, setting: 'cards' },
  { id: 'word', draw: drawWord, setting: 'word' },
  { id: 'month', draw: drawCalendar, setting: 'cards' },
  { id: 'year', draw: drawYear, setting: 'cards' },
].filter((c) => isOn(c.setting) && !(c.id === 'sky' && SKY_SLIDES));

const daily = (name, load) => every(DAILY_MS, async () => {
  try {
    await load();
    return true;
  } catch (err) {
    console.warn(`${name} failed`, err.message);
    return false;
  }
});

/** Games for the moments line. Empty when the schedule is off, missing or old. */
export const gamesAhead = () => (games && Date.now() - games.at < GAMES_MAX_AGE_MS ? games.games : []);

export function startCards() {
  if (isOn('history')) daily('history', loadHistory);
  if (isOn('sports')) every(GAMES_MS, async () => {
    try {
      const data = await api('games');
      if (!Array.isArray(data.games) || !Array.isArray(data.failed)) throw new TypeError('games reply has no list');
      games = data;
      return true;
    } catch (err) {
      console.warn('games failed', err.message);
      return false;
    }
  });
  if (isOn('cards') || CHARTS) every(CLIMATE_MS, async () => {
    try {
      climate = await api('climate');
      return true;
    } catch (err) {
      console.warn('climate failed', err.message);
      return false;
    }
  });
}
