// The main frame shows one thing at a time: radar, then another weather map, then a few pictures and charts.
// Radar comes back after TURNS.inARow of those. Zen mode and the overnight clock pause it, and a storm warning locks it on radar.
import { TURNS } from '../config/site.js';
import { nextMap, nextStep } from '../lib/views.js';
import { mapReady, pauseMap } from './map.js';
import { closePicture, hasPictures, loadPicture, openPicture, startPictures } from './places.js';
import { settings } from './settings.js';
import { $ } from './util.js';
import { mapEnded, mapTurns, showMap } from './views.js';

const PRESSED_MS = 60_000; // something picked with the button stays at least this long
const FIXED = settings.frame === 'fixed'; // radar stays, and the button still shows the other maps

let step = 'radar';
let lastMap = null;
let run = 0; // pictures shown since the last map
let until = 0;
let held = false;
let storm = false;
let move = 0; // goes up with every change, so a slow picture cannot appear after a newer one

const dwell = () => TURNS[step] * 1000;
const has = (name) => document.body.classList.contains(name);

function setHeld(value) {
  held = value;
  $('hold').setAttribute('aria-pressed', String(held));
}

function arrive(to, stay = 0) {
  if (step === 'picture' && to !== 'picture') closePicture();
  step = to;
  run = to === 'picture' ? run + 1 : 0;
  document.body.classList.toggle('away', to === 'picture');
  $('scene').hidden = to !== 'picture';
  pauseMap(to === 'picture', 'picture');
  if (to === 'map') showMap(lastMap);
  else showMap('radar'); // behind a picture too, so radar is ready when its turn comes
  until = Date.now() + Math.max(stay, dwell());
}

async function advance(to, stay) {
  move += 1;
  const mine = move;
  if (to === 'map') lastMap = nextMap(lastMap, mapTurns());
  if (to !== 'picture') {
    arrive(to, stay);
    return;
  }
  // The current view stays until the picture has loaded.
  until = Infinity;
  const picture = await loadPicture();
  if (mine !== move) return;
  arrive(picture ? 'picture' : 'radar', stay);
  if (picture) openPicture(picture);
}

function following() {
  const pictures = !FIXED && hasPictures();
  return nextStep(step, { radar: mapReady() || !pictures, maps: mapTurns().length > 0, pictures }, run < TURNS.inARow);
}

function tick() {
  if (storm) return;
  if (document.hidden || has('zen-mode') || has('asleep')) {
    if (until !== Infinity) until = Date.now() + dwell();
    return;
  }
  if (step === 'map' && mapEnded()) { // its data expired while it was on screen
    setHeld(false);
    advance('radar');
    return;
  }
  if (held || Date.now() < until) return;
  if (!FIXED) advance(following());
  else if (step !== 'radar') advance('radar');
}

/** A warning needs the radar, whatever is on screen. */
export function rotationStorm(active) {
  if (active === storm) return;
  storm = active;
  $('next').disabled = active;
  $('hold').disabled = active;
  setHeld(false);
  advance('radar');
}

export function startRotation() {
  if (!FIXED) startPictures();
  $('next').addEventListener('click', () => {
    setHeld(false);
    advance(following(), PRESSED_MS);
  });
  $('hold').addEventListener('click', () => {
    setHeld(!held);
    if (until !== Infinity) until = Date.now() + dwell();
  });
  // Zen covers the map, so a picture on screen has to close first.
  $('zen-button').addEventListener('click', () => advance('radar'));
  until = Date.now() + dwell();
  setInterval(tick, 1000);
}
