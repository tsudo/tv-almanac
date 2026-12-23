import { STATIONS } from '../config/site.js';
import { startMenu } from './menu.js';
import { $, clock, monthDay, saved, show } from './util.js';

// Waits before each reconnect. The last one repeats until the station is back or another button is pressed.
// A minute of good playback starts the list over.
const RETRY_SECONDS = [1, 3, 5, 10, 20, 30, 60];
const STALL_CHECK_MS = 3000;
const STALL_CHECKS = 3; // 9 seconds without playback moving counts as a drop
const LOG_LINES = 12; // drops listed on the about page

let audio = null; // a new player for every connection, because a TV can leave the old one stuck
let playedFrom = 0;
const buttons = [...document.querySelectorAll('[data-station]')];
let current = null; // null is silent, the default on every load
let tries = 0;
let retry = null; // timer for the next reconnect
let steady = null; // timer that forgives earlier drops
let position = 0;
let stuck = 0;

function release() {
  if (!audio) return;
  const old = audio;
  audio = null; // first, so its last events are ignored
  old.pause();
  old.removeAttribute('src');
  old.load(); // lets go of the connection and the TV's decoder
}

function playing() {
  if (!current || retry) return;
  playedFrom ||= Date.now();
  clearTimeout(steady);
  steady = setTimeout(() => { tries = 0; }, 60_000);
  show('audio-status', current.label);
}

/** Drops are kept for the about page, since a TV has no other way to show what went wrong. */
function log(why) {
  const minutes = playedFrom ? `after ${Math.round((Date.now() - playedFrom) / 60_000)} min` : 'before it started';
  const lines = (saved.get('audio-log') ?? '').split('\n').filter(Boolean);
  saved.set('audio-log', [`${monthDay(Date.now())} ${clock(Date.now())}: ${current.label} dropped ${minutes} (${why})`, ...lines].slice(0, LOG_LINES).join('\n'));
}

function connect() {
  retry = null;
  position = 0;
  stuck = 0;
  playedFrom = 0;
  release();
  const player = new Audio(current.url);
  audio = player;
  player.addEventListener('playing', () => player === audio && playing());
  player.addEventListener('error', () => player === audio && dropped(`error ${player.error?.code ?? ''}`.trim()));
  player.addEventListener('ended', () => player === audio && dropped('ended by the station'));
  player.play().catch((err) => {
    if (player !== audio) return; // replaced while it was starting
    // Error events and the stall check handle a dead stream. A blocked play needs a new press.
    if (err.name === 'NotAllowedError') stop('Browser blocked sound');
    else console.warn('audio failed', err.name);
  });
}

function choose(id) {
  current = STATIONS.find((s) => s.id === id) ?? null;
  tries = 0;
  clearTimeout(retry);
  clearTimeout(steady);
  retry = null;
  release();
  for (const b of buttons) {
    const chosen = b.dataset.station === (current?.id ?? 'silent');
    b.setAttribute('aria-pressed', String(chosen));
    if (chosen) $('audio-button').replaceChildren(b.querySelector('svg').cloneNode(true));
  }
  $('audio-button').classList.toggle('on', Boolean(current));
  $('audio-button').setAttribute('aria-label', `Audio: ${current?.label ?? 'Silent'}`);
  show('audio-status', current ? `${current.label} connecting` : '');
  if (current) connect();
}

function stop(message) {
  choose('silent');
  show('audio-status', message, true);
}

function dropped(why) {
  if (!current || retry) return;
  clearTimeout(steady);
  log(why);
  console.warn('audio dropped', current.id, why, `try ${tries + 1}`);
  show('audio-status', `${current.label} reconnecting`);
  retry = setTimeout(connect, RETRY_SECONDS[Math.min(tries, RETRY_SECONDS.length - 1)] * 1000);
  tries += 1;
}

export function startAudio() {
  const close = startMenu($('audio-button'), () => buttons.find((b) => b.getAttribute('aria-pressed') === 'true'));
  for (const b of buttons) {
    b.addEventListener('click', () => {
      choose(b.dataset.station);
      close();
    });
  }
  // A live stream can also go quiet with no event at all, so watch that playback keeps moving.
  setInterval(() => {
    if (!current || retry || !audio) return;
    stuck = audio.currentTime === position ? stuck + 1 : 0;
    position = audio.currentTime;
    if (stuck >= STALL_CHECKS) dropped('stalled');
  }, STALL_CHECK_MS);
  // Without this, the stall check would undo a pause from the TV remote.
  if ('mediaSession' in navigator) navigator.mediaSession.setActionHandler('pause', () => choose('silent'));
}
