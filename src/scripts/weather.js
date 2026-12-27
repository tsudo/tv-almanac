import { CLEAR_DRY_RADAR } from '../config/site.js';
import { CENTER, PLACE } from '../lib/place.js';
import { daysBetween } from '../lib/almanac.js';
import { adviceFor, dayFact } from '../lib/advice.js';
import { currentConditions, currentFacts, dailyForecast, dismissal, factTurns, forecastPeriods, hourSteps, isDry, skyIcon, sortAlerts, undismissed, lasting } from '../lib/logic.js';
import { sunTimes } from '../lib/sky.js';
import { hourlyForecast, weekForecast } from './hourly.js';
import { setDry, showStorm } from './map.js';
import { rotationStorm } from './rotation.js';
import { isOn, settings } from './settings.js';
import { zenStorm } from './zen.js';
import { $, clock, dateParts, every, getJson, hourOf, make, saved, weekday } from './util.js';

const ALERTS_MS = 60_000;
const ALERTS_MAX_AGE_MS = 3 * 60_000;
const WEATHER_MS = 15 * 60_000;
const ROW_MS = 20_000; // days, then hours, below the current weather
const FACT_MS = 10_000; // each turn beside the temperature
const LONG = 23; // characters; more than this takes smaller type to stay on two lines
const HOURLY_MS = 10 * 60_000; // a copy this new is not loaded again
const FORECAST_MAX_AGE_MS = 2 * 3600_000;

/* ---------- Conditions and forecast ---------- */

const DAYS = 3; // from tomorrow
const RAIN_WORTH_SHOWING = 20; // percent

const SVG = 'http://www.w3.org/2000/svg';

function symbol(name) {
  const svg = document.createElementNS(SVG, 'svg');
  const use = document.createElementNS(SVG, 'use');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#wx-${name}`);
  svg.append(use);
  return svg;
}

function dayCell(d) {
  const li = document.createElement('li');
  const text = make('div', '', '');
  text.append(make('span', 'label', weekday(d.start)), make('span', 'rain', d.rain >= RAIN_WORTH_SHOWING ? `${d.rain}%` : ''), document.createElement('br'), make('span', 'temp', `${d.high}°`), make('span', 'low', `${d.low}°`));
  li.append(symbol(d.icon), text);
  return li;
}

function hourCell(h) {
  const li = document.createElement('li');
  const text = make('div', '', '');
  text.append(make('span', 'label', clock(h.start)), document.createElement('br'), make('span', 'temp', `${h.temp}°`), make('span', 'rain', h.rain >= RAIN_WORTH_SHOWING ? `${h.rain}%` : ''));
  li.append(symbol(h.icon), text);
  return li;
}

let rowHours = false; // which half of the row is showing
let hourly = { body: null, at: 0 };
let forecast = { body: null, at: 0 }; // last good reply, shown for up to two hours if later loads fail

/** Days or hours, whichever has its turn. Days show when there is no hourly forecast. */
function drawRow(days, now) {
  const hours = rowHours && hourly.body && now - hourly.at < FORECAST_MAX_AGE_MS ? hourSteps(forecastPeriods(hourly.body, now)) : [];
  $('daily').replaceChildren(...(hours.length ? hours.map(hourCell) : days.length ? days.map(dayCell) : [make('li', 'bad', 'Forecast unavailable')]));
}

function turnRow() {
  const covered = ['zen-mode', 'asleep', 'storm-mode', 'carded'].some((c) => document.body.classList.contains(c));
  if (document.hidden || covered) return;
  rowHours = !rowHours;
  drawForecast();
}

function drawForecast() {
  const now = Date.now();
  const periods = forecast.body && now - forecast.at < FORECAST_MAX_AGE_MS ? forecastPeriods(forecast.body, now) : [];
  const ahead = dailyForecast(periods).map((d) => ({ ...d, away: daysBetween(dateParts(now), dateParts(d.start)) }));

  const days = ahead.filter((d) => d.away > 0).slice(0, DAYS);
  drawRow(days, now);

  // By day: today's high and tonight's low. After sunset only the low is left.
  const [first, second] = periods;
  range = !first ? null : first.day ? { high: first.temp, low: second?.temp } : { low: first.temp };
}

let range = null; // { high, low }
let current = null; // last reading, or null when the load failed
let faulty = false; // the last load of current weather failed
let day = null; // the day in a line, as a fact
let notices = { alerts: [], urgent: false };
let factAt = 0;

function drawFact() {
  const old = current && Date.now() - current.at > 70 * 60_000; // the airport normally reports at least hourly
  const readings = current ? currentFacts(current, range, old ? clock(current.at) : '') : faulty ? [['Current weather', 'Unavailable', 'bad']] : [];
  const facts = factTurns({ readings, day, ...notices, zen: document.body.classList.contains('zen-mode') });
  if (!facts.length) return;
  const [label, value, kind = ''] = facts[factAt % facts.length];
  const [was, text] = $('fact').children;
  if (text && was.textContent === label && text.textContent === value) return; // no fade when nothing changed
  const shown = make('p', value.length > LONG ? 'long' : '', value);
  shown.id = 'now-text';
  $('fact').className = kind;
  $('fact').replaceChildren(make('p', 'label', label), shown);
}

/** The next turn. Zen has only one, unless there are several alerts. A warning keeps the turns going. */
function turnFact() {
  if (document.hidden || document.body.classList.contains('asleep')) return;
  factAt += 1;
  drawFact();
}

async function loadForecast() {
  let ok = true;
  try {
    const copy = await weekForecast(HOURLY_MS);
    if (!forecastPeriods(copy.body, Date.now()).length) throw new Error('no current periods');
    forecast = copy;
  } catch (err) {
    console.warn('forecast failed', err.message);
    ok = false;
  }
  drawForecast();
  return ok;
}

function drawAdvice() {
  const now = Date.now();
  const body = now - hourly.at < FORECAST_MAX_AGE_MS ? hourly.body : null;
  day = dayFact(adviceFor(body, now, { hourOf, dayOf: (t) => dateParts(t).join('-'), clock }));
  drawFact();
}

async function loadHourly() {
  let ok = true;
  try {
    hourly = await hourlyForecast(HOURLY_MS);
  } catch (err) {
    console.warn('hourly forecast failed', err.message);
    ok = false;
  }
  if (isOn('advice')) drawAdvice();
  return ok;
}

async function loadConditions() {
  try {
    const now = currentConditions(await getJson(`https://api.weather.gov/stations/${PLACE.station}/observations?limit=8`), Date.now());
    if (!now) throw new Error('no recent reading');
    $('temp').textContent = `${now.temp}°`;
    const today = sunTimes(...dateParts(Date.now()), CENTER.lat, CENTER.lon);
    const isDay = Date.now() > today.rise && Date.now() < today.set;
    $('now-icon').replaceChildren(symbol(skyIcon(now.text, isDay)));
    current = now;
    faulty = false;
    drawFact();
    return true;
  } catch (err) {
    console.warn('conditions failed', err.message);
    current = null;
    $('temp').textContent = '';
    $('now-icon').replaceChildren();
    faulty = true;
    drawFact();
    return false;
  }
}

/* ---------- Alerts and storm mode ---------- */

export const inStormMode = () => document.body.classList.contains('storm-mode');

let last = null; // last good reply, re-checked against the clock so a warning ends on time
let lastAt = 0;
let failed = false;
let dismissed = readDismissed();

/** Kept on the device, so a reload does not bring back a warning that was already dismissed. */
function readDismissed() {
  try {
    const value = JSON.parse(saved.get('dismissed') || 'null');
    return value?.seen ? value : null;
  } catch (err) {
    console.warn('dismissed warnings unreadable', err.message);
    return null;
  }
}

function setDismissed(value) {
  dismissed = value;
  saved.set('dismissed', value ? JSON.stringify(value) : '');
  drawAlerts();
}

const activeStorms = () => (last ? sortAlerts(last, Date.now()).storm : []);
const untilText = (alert) => (Number.isNaN(alert.ends) ? 'end time unknown' : `until ${clock(alert.ends)}`);

function drawAlerts() {
  // A stalled timer must not leave an old "no alerts" on screen.
  if (last && Date.now() - lastAt > ALERTS_MAX_AGE_MS) failed = true;
  const { storm, other } = last ? sortAlerts(last, Date.now()) : { storm: [], other: [] };
  const [worst] = undismissed(storm, dismissed, Date.now());
  const quiet = !worst && lasting(storm); // dismissed, but still in effect
  document.body.classList.toggle('storm-mode', Boolean(worst));
  $('storm').hidden = !worst;
  if (worst) {
    // Rewriting unchanged text would make a screen reader announce it every minute.
    const put = (id, text) => $(id).textContent !== text && ($(id).textContent = text);
    put('storm-event', worst.event);
    put('storm-until', Number.isNaN(worst.ends) ? 'End time unknown' : `Until ${clock(worst.ends)}`);
    put('storm-area', worst.area);
    put('storm-action', worst.instruction);
    put('storm-more', storm.length > 1 ? `Also active: ${storm.filter((a) => a !== worst).map((a) => a.event).join(', ')}` : '');
  }
  $('storm-show').hidden = !quiet;
  $('storm-show').textContent = quiet ? `${quiet.event} ${untilText(quiet)}${storm.length > 1 ? `, and ${storm.length - 1} more` : ''}` : '';
  rotationStorm(Boolean(worst)); // radar, whatever is on screen
  zenStorm(Boolean(worst)); // then, so the map is back before it moves to the warned area
  showStorm((worst ?? quiet)?.geometry ?? null, Boolean(worst)); // a dismissed warning keeps its outline

  setDry(isDry({ report: current, hourly, alerts: last, alertsFailed: failed }, Date.now()));

  const status = $('alert-status');
  status.classList.toggle('bad', failed);
  status.classList.toggle('active', !failed && other.length > 0);
  // A failed check must never read as "no alerts".
  const text = failed
    ? 'Alerts unavailable. Check another source.'
    : !last ? 'Checking alerts'
      : other.length ? [...new Set(other.map((a) => a.event))].join(', ')
        : storm.length ? 'No other alerts' : `No alerts for ${PLACE.alertArea}`;
  if (status.textContent !== text) status.textContent = text; // read out by screen readers and used by the overnight clock

  const alerts = failed ? [['Alerts', 'Unavailable. Check another source.', 'bad']]
    : other.length ? [...new Set(other.map((a) => a.event))].map((event) => ['Alert', event, 'alert'])
      : last && !storm.length ? [['Alerts', `None for ${PLACE.alertArea}`]] : [];
  const next = { alerts, urgent: failed || other.length > 0 };
  if (JSON.stringify(next) === JSON.stringify(notices)) return;
  notices = next;
  if (next.urgent) factAt = 0; // news goes first
  drawFact();
}

async function loadAlerts() {
  try {
    const body = await getJson(`https://api.weather.gov/alerts/active?zone=${PLACE.alertZones.join(',')}`);
    sortAlerts(body, Date.now()); // throws on a bad reply before it replaces a good one
    last = body;
    lastAt = Date.now();
    failed = false;
  } catch (err) {
    console.warn('alerts failed', err.message);
    failed = true;
  }
  drawAlerts();
}

export function startWeather() {
  every(WEATHER_MS, loadForecast);
  every(WEATHER_MS, loadConditions);
  setInterval(turnFact, FACT_MS);
  if (isOn('advice') || settings.row === 'both' || CLEAR_DRY_RADAR) every(WEATHER_MS, loadHourly);
  if (settings.row === 'both') setInterval(turnRow, ROW_MS);
  const check = every(ALERTS_MS, loadAlerts);
  setInterval(drawAlerts, 10_000);
  $('storm-dismiss').addEventListener('click', () => setDismissed(dismissal(activeStorms(), Date.now())));
  $('storm-show').addEventListener('click', () => setDismissed(null));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) check();
  });
}
