// The line below the map that says what is about to happen. It takes the status text's place, so nothing moves.
import { SPORTS, TEAM } from '../config/site.js';
import { momentsAt } from '../lib/moments.js';
import { CENTER } from '../lib/place.js';
import { sunTimes } from '../lib/sky.js';
import { gamesAhead } from './cards.js';
import { loadSkyFacts, skyFacts } from './places.js';
import { $, clock, dateParts, hourOf } from './util.js';

const DRAW_MS = 5000;
const TURN_MS = 15_000; // when two things are close together
const LOAD_MS = 60_000; // each source keeps its own, slower pace

const tools = {
  clock,
  minuteOfDay: (ms) => hourOf(ms) * 60 + new Date(ms).getUTCMinutes(),
  team: TEAM,
  sport: (id) => SPORTS.find((s) => s.id === id)?.label ?? '',
};

function draw() {
  const now = Date.now();
  const quiet = ['asleep', 'storm-mode'].some((c) => document.body.classList.contains(c));
  const sunset = sunTimes(...dateParts(now), CENTER.lat, CENTER.lon).set;
  const list = quiet ? [] : momentsAt(now, { ...skyFacts(), games: gamesAhead(), sunset }, tools);
  const moment = list[Math.floor(now / TURN_MS) % list.length];
  document.body.classList.toggle('moment', Boolean(moment));
  $('moment').hidden = !moment;
  if (!moment) return;
  $('moment-title').textContent = moment.title;
  $('moment-detail').textContent = moment.detail;
}

export function startMoments() {
  const load = () => {
    if (!document.hidden) loadSkyFacts();
  };
  load();
  draw();
  setInterval(load, LOAD_MS);
  setInterval(draw, DRAW_MS);
}
