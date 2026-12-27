import { TIME_ZONE } from '../lib/place.js';
import { settings } from './settings.js';

export { saved } from './settings.js';

export const $ = (id) => document.getElementById(id);

// The place's own time always, because a TV's own time zone is often wrong.
const format = (options) => new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, ...options });
const TWELVE = settings.time === '12';
const TIME = format(TWELVE ? { hour: 'numeric', minute: '2-digit', hour12: true } : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const WEEKDAY = format({ weekday: 'short' });
const FULL_WEEKDAY = format({ weekday: 'long' });
const YMD = format({ year: 'numeric', month: 'numeric', day: 'numeric' });
const HOUR = format({ hour: 'numeric', hourCycle: 'h23' });
export const clock = (ms) => TIME.format(ms);
const cityFormats = {};
/** The time and weekday in another time zone, as { time, half, day }. `half` is AM or PM on a 12-hour clock. */
export function timeIn(zone, ms) {
  cityFormats[zone] ??= new Intl.DateTimeFormat('en-US', { ...(TWELVE ? { hour: 'numeric', hour12: true } : { hour: '2-digit', hourCycle: 'h23' }), minute: '2-digit', weekday: 'short', timeZone: zone });
  const parts = Object.fromEntries(cityFormats[zone].formatToParts(ms).map((p) => [p.type, p.value]));
  return { time: `${parts.hour}:${parts.minute}`, half: parts.dayPeriod ?? '', day: parts.weekday };
}
/** The large clocks leave out AM and PM. */
export const bigClock = (ms) => TIME.format(ms).replace(/\s*[AP]M$/, '');
export const fullWeekday = (ms) => FULL_WEEKDAY.format(ms);
export const weekday = (ms) => WEEKDAY.format(ms);
const MONTH_DAY = format({ month: 'short', day: 'numeric' });
const MONTH_YEAR = format({ month: 'long', year: 'numeric' });
export const monthDay = (ms) => MONTH_DAY.format(ms);
export const monthYear = (ms) => MONTH_YEAR.format(ms);
/** The place's calendar date as [year, month, day]. */
export const dateParts = (ms) => {
  const parts = YMD.formatToParts(ms);
  return ['year', 'month', 'day'].map((type) => Number(parts.find((p) => p.type === type).value));
};
/** The sidebar date, in the format picked in Settings. */
export const sidebarDate = (ms) => (settings.date === 'iso' ? dateParts(ms).map((n) => String(n).padStart(2, '0')).join('-') : `${weekday(ms)} ${monthDay(ms)}`);
export const hourOf = (ms) => Number(HOUR.format(ms));

const DESIGN_WIDTH = 1536; // the screen the page was drawn for
const PHONE_WIDTH = 760; // as in main.css

/** How much larger than the design this screen is. Phones keep their own sizes. main.css has it as --scale. */
export const screenScale = () => (window.innerWidth <= PHONE_WIDTH ? 1 : window.innerWidth / DESIGN_WIDTH);

export function show(id, text, bad = false) {
  $(id).textContent = text;
  $(id).classList.toggle('bad', bad);
}

export function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
}

export async function getJson(url) {
  // AbortSignal.timeout is missing from older TV browsers.
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), 15_000);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: control.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const RETRY_MS = 60_000;

/** Runs a task now and on a timer, never twice at once. A task that returns false failed, and runs again in a minute. */
export function every(ms, task) {
  let busy = false;
  let retry;
  const run = async () => {
    if (busy) return;
    busy = true;
    clearTimeout(retry);
    try {
      if (await task() === false && ms > RETRY_MS) retry = setTimeout(run, RETRY_MS);
    } finally {
      busy = false;
    }
  };
  run();
  setInterval(run, ms);
  return run;
}
