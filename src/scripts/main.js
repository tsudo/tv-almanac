import { HOME_ZIP } from '../config/site.js';
import { findPlace } from '../lib/findplace.js';
import { HAS_PLACE, linkZip, PLACE, zipQuery } from '../lib/place.js';
import { BASE, saved } from '../lib/storage.js';
import { startAudio } from './audio.js';
import { startMap } from './map.js';
import { startMoments } from './moments.js';
import { drawNight, keepNight, startNight } from './night.js';
import { startNews } from './news.js';
import { renewCopy, startOffline } from './offline.js';
import { startRemote } from './remote.js';
import { startRotation } from './rotation.js';
import { applyLook, isOn, settings } from './settings.js';
import { $, bigClock, getJson, hourOf, sidebarDate, show } from './util.js';
import { inStormMode, startWeather } from './weather.js';
import { startZen } from './zen.js';

/* ---------- Clock, keep awake, daily reload ---------- */

const RELOAD_HOUR = 4;

function startClock() {
  const started = Date.now();
  const tick = () => {
    const now = Date.now();
    const hour = hourOf(now);
    drawNight();
    // A fresh page each morning clears anything a long run left behind. Never during a warning.
    // If 4 a.m. was missed, catch up as soon as the page has run for a day.
    const hours = (now - started) / 3600_000;
    const due = (hour === RELOAD_HOUR && hours > 2) || hours > 24;
    if (due && !inStormMode() && navigator.onLine) {
      keepNight();
      renewCopy().then(() => location.reload());
    }
  };
  tick();
  setInterval(tick, 5000);

  const draw = () => {
    const now = Date.now();
    const put = (id, text) => $(id).textContent !== text && ($(id).textContent = text);
    put('clock-time', bigClock(now));
    if (isOn('seconds')) put('clock-seconds', String(new Date(now).getSeconds()).padStart(2, '0'));
    put('date', sidebarDate(now));
    setTimeout(draw, 1000 - (now % 1000)); // on the second, so none is skipped
  };
  draw();
}

/* ---------- Pixel shift, so fixed shapes do not burn into an OLED screen ---------- */

const SHIFT_MS = 3 * 60_000;
const SHIFTS = [[0, 0], [4, 0], [4, 4], [0, 4], [-4, 4], [-4, 0], [-4, -4], [0, -4], [4, -4]]; // pixels

function startShift() {
  let step = 0;
  setInterval(() => {
    step = (step + 1) % SHIFTS.length;
    const [x, y] = SHIFTS[step];
    document.querySelector('main').style.transform = `translate(${x}px, ${y}px)`;
  }, SHIFT_MS);
}

async function keepAwake() {
  if (document.hidden) return;
  if (!('wakeLock' in navigator)) {
    show('awake-status', 'Screen may sleep');
    return;
  }
  try {
    await navigator.wakeLock.request('screen');
    show('awake-status', '');
  } catch (err) {
    console.warn('keep awake refused', err.name);
    show('awake-status', 'Screen may sleep');
  }
}

/** The first visit with HOME_ZIP set: looks the place up once, then loads again with it. */
async function findHome() {
  try {
    const place = await findPlace(HOME_ZIP, getJson, BASE);
    if (!saved.set('place', JSON.stringify({ ...place, home: true }))) throw new Error('This browser does not allow saving, so it cannot keep a place.');
    location.reload();
  } catch (err) {
    show('now-text', err.message, true);
    setTimeout(findHome, 60_000);
  }
}

function start() {
  startNight(); // first, so a press that wakes the page goes no further
  applyLook();
  startClock();
  startShift();
  startRemote();
  startAudio();
  startNews();
  startMap();
  if (settings.zen !== 'off') startZen();
  else $('zen-button').hidden = true;
  if (isOn('stocks')) {
    $('ticker').src = $('ticker').dataset.src;
    $('ticker').hidden = false;
  }
  startRotation();
  startWeather();
  startOffline();
  if (isOn('moments')) startMoments();
  keepAwake();
  document.addEventListener('visibilitychange', keepAwake);
}

const asked = linkZip(location.search);
if (asked && asked !== PLACE.zip) location.replace(`${BASE}settings/${zipQuery(asked)}`); // looks it up there, then comes back
else if (HAS_PLACE) {
  if (asked) history.replaceState(null, '', BASE); // so a later change of place is not undone by a reload
  start();
}
else if (HOME_ZIP) findHome();
else location.replace(`${BASE}settings/`);

// Icon buttons show their name on hover or remote focus.
for (const b of document.querySelectorAll('[data-hint]')) b.title = b.dataset.hint;
document.documentElement.dataset.started = 'yes'; // for public/start.js
