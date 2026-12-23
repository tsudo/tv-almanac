// Overnight the page dims, then becomes a dim clock on black after a quiet spell. Any button brings the page back.
// A storm warning shows at once over either one: main.css hides the clock in storm mode.
import { NIGHT } from '../config/site.js';
import { nightLook } from '../lib/night.js';
import { pauseMap } from './map.js';
import { saved, settings } from './settings.js';
import { $, bigClock, hourOf } from './util.js';

const WAIT_MS = 15 * 60_000;
const MOVE_MS = 3 * 60_000;
const SPOTS = [[12, 20], [48, 55], [30, 12], [55, 30], [8, 60], [40, 38], [52, 8], [20, 45]]; // percent from left and top

let touched = Date.now();

const isAsleep = () => document.body.classList.contains('asleep');

export function drawNight() {
  const now = Date.now();
  const body = document.body.classList;
  const look = nightLook({ choice: settings.night, hour: hourOf(now), ...NIGHT, idle: now - touched, wait: WAIT_MS, zen: body.contains('zen-scene') });
  body.toggle('night', look !== 'off');
  body.toggle('asleep', look === 'clock');
  pauseMap(look === 'clock' && !body.contains('storm-mode'), 'night');
  if (look !== 'clock') return;
  const [x, y] = SPOTS[Math.floor(now / MOVE_MS) % SPOTS.length];
  $('night').style.padding = `${y}vh 0 0 ${x}vw`;
  $('night-clock').textContent = bigClock(now);
  // A watch, or a failed check for warnings, still has to be visible.
  const alerts = $('alert-status');
  const warning = $('storm-show').textContent; // dismissed, but still in effect
  $('night-note').textContent = [warning, alerts.matches('.active, .bad') && alerts.textContent].filter(Boolean).join('. ');
}

/** The morning reload should not light up a dark room. */
export function keepNight() {
  saved.set('asleep', isAsleep() ? 'yes' : '');
}

export function startNight() {
  if (saved.get('asleep') === 'yes') touched = 0;
  saved.set('asleep', '');
  const wake = (e) => {
    touched = Date.now();
    if (!isAsleep() || document.body.classList.contains('storm-mode')) return;
    // The first press only wakes the page. It must not also press a hidden button.
    e.preventDefault();
    e.stopImmediatePropagation();
    drawNight();
  };
  for (const type of ['keydown', 'pointermove', 'pointerdown', 'wheel']) window.addEventListener(type, wake, { capture: true, passive: false });
  drawNight();
}
