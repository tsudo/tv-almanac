// Zen mode covers the page with a large clock, the weather and any alerts. Settings can make it a silent live scene
// from YouTube instead. A storm warning brings the map back until it ends.
import { SCENES } from '../config/site.js';
import { fernAt, fernDay } from '../lib/fern.js';
import { pauseMap } from './map.js';
import { settings } from './settings.js';
import { $, hourOf, saved, show } from './util.js';
import { shape } from './world.js';

const YOUTUBE = 'https://www.youtube-nocookie.com';
const CHECK_MS = 5000;
const DEAD_MS = 45_000; // this long without playing counts as offline
const PLAYING = 1;
const FERN = settings.zen === 'clock';
const SCENE = settings.zen === 'scene';

let on = false;
let storm = false;
let scene = 0;
let failures = 0;
let frame = null;
let playing = false;
let lastPlayed = 0;

let fernDrawn = null; // the hour it was drawn for

/** Redrawn only when the hour changes, so it never moves while someone is looking at it. */
function drawFern() {
  const hour = hourOf(Date.now());
  if (!FERN || !on || hour === fernDrawn) return;
  fernDrawn = hour;
  $('fern').replaceChildren(...fernAt(fernDay(hour)).flatMap(({ shade, leaves, stem }) => [shape('path', 'shade', { d: shade }), shape('path', 'leaves', { d: leaves }), shape('path', 'stem', { d: stem })]));
}

function play() {
  frame?.remove();
  const { video, channel, label } = SCENES[scene];
  // A channel address follows the channel's current live stream. A video address is one fixed stream.
  const params = new URLSearchParams({
    ...(channel && { channel }), autoplay: 1, mute: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0, enablejsapi: 1, origin: location.origin,
  });
  frame = document.createElement('iframe');
  frame.src = `${YOUTUBE}/embed/${video ?? 'live_stream'}?${params}`;
  frame.title = `Live video: ${label}`;
  frame.allow = 'autoplay; encrypted-media';
  frame.tabIndex = -1;
  $('zen').append(frame);
  playing = false;
  lastPlayed = Date.now();
  show('zen-status', `${label} loading`);
}

function apply() {
  const visible = on && !storm;
  $('zen-button').setAttribute('aria-pressed', String(on));
  document.body.classList.toggle('zen-mode', visible);
  document.body.classList.toggle(SCENE ? 'zen-scene' : 'zen-cover', visible);
  $('zen').hidden = !visible || !SCENE;
  pauseMap(visible, 'zen');
  drawFern();
  if (visible && SCENE && !frame) play();
  if (!visible && frame) {
    frame.remove();
    frame = null;
  }
  if (!visible) show('zen-status', '');
}

function setZen(value) {
  on = value;
  failures = 0;
  saved.set('zen', on ? 'on' : 'off'); // the daily reload comes back to the same view
  apply();
}

function next() {
  scene = (scene + 1) % SCENES.length;
  saved.set('scene', SCENES[scene].id);
  play();
}

/** A warning needs the map, so it closes the video. The scene returns when the warning ends. */
export function zenStorm(active) {
  if (active === storm) return;
  storm = active;
  apply();
}

// The player reports its state by message, once asked. This avoids loading YouTube's script into this page.
function onMessage(e) {
  if (e.origin !== YOUTUBE || !frame || e.source !== frame.contentWindow) return;
  let data;
  try {
    data = JSON.parse(e.data);
  } catch (err) {
    if (err instanceof SyntaxError) return; // not a player message
    throw err;
  }
  if (data?.event === 'onError') {
    console.warn('zen scene failed', SCENES[scene].id, data.info);
    lastPlayed = 0; // the next check moves on
  }
  const state = data?.info?.playerState;
  if (typeof state !== 'number') return;
  playing = state === PLAYING;
  if (!playing) return;
  lastPlayed = Date.now();
  failures = 0;
  show('zen-status', SCENES[scene].label);
}

function check() {
  drawFern();
  if (!frame) return;
  frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YOUTUBE);
  if (playing) lastPlayed = Date.now();
  if (Date.now() - lastPlayed < DEAD_MS) return;
  failures += 1;
  console.warn('zen scene offline', SCENES[scene].id);
  if (failures < SCENES.length) {
    next();
    return;
  }
  setZen(false);
  show('zen-status', 'Live scenes unavailable', true);
}

export function startZen() {
  scene = Math.max(0, SCENES.findIndex((s) => s.id === saved.get('scene')));
  $('zen-button').addEventListener('click', () => setZen(!on));
  $('zen-next').addEventListener('click', () => {
    failures = 0;
    next();
  });
  window.addEventListener('message', onMessage);
  // A click on the video would keep the remote's key presses inside it.
  window.addEventListener('blur', () => setTimeout(() => {
    if (document.activeElement !== frame) return;
    frame.blur();
    window.focus();
  }, 300));
  setInterval(check, CHECK_MS);
  if (saved.get('zen') === 'on') setZen(true);
}
