// The Santa tracker: a slide with his path on the world map, from December 23 to 25.
import { CENTER, PLACE, TIME_ZONE } from '../lib/place.js';
import { milesBetween } from '../lib/places.js';
import { route, santaAt, santaYear } from '../lib/santa.js';
import { clock, dateParts } from './util.js';
import { line, makeWorld, spot } from './world.js';

let map = null;
let trip = { year: 0, stops: [] };

function find(now) {
  const year = santaYear(dateParts(now));
  if (!year) return null;
  if (trip.year !== year) trip = { year, stops: route(year, { name: PLACE.name, lat: CENTER.lat, lon: CENTER.lon, zone: TIME_ZONE }) };
  return santaAt(trip.stops, now);
}

/** True while he is in the air, when the slide comes around more often. */
export const santaFlying = (now) => find(now)?.phase === 'flying';

function inWords(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function card(santa, now) {
  const { stops } = trip;
  const here = stops.find((s) => s.home);
  const visit = [PLACE.name, here.at > now ? `About ${clock(here.at)}, if everyone is asleep` : `Visited at ${clock(here.at)}`];
  const label = 'Santa tracker';
  if (santa.phase === 'waiting') return { label, lead: `Santa leaves the North Pole in ${inWords(santa.leaves - now)}`, how: 'The sleigh is being loaded.', facts: [['First stop', stops[0].name], visit] };
  if (santa.phase === 'home') return { label, lead: 'Santa is back at the North Pole', how: `All ${stops.length} stops are done. Merry Christmas.`, facts: [visit] };
  const miles = Math.round(milesBetween(santa.where, CENTER) / 10) * 10;
  return {
    label,
    lead: santa.done === stops.length ? 'Santa is on his way home' : `Next stop: ${santa.to.name}`,
    how: `${miles.toLocaleString('en-US')} miles from ${PLACE.name}.`,
    facts: [santa.done > 0 && ['Last stop', santa.from.name], ['Arrives', `${clock(santa.to.at)}, in ${inWords(santa.to.at - now)}`], ['Stops made', `${santa.done} of ${stops.length}`], visit],
  };
}

/** Null outside December 23 to 25. */
export function santaSlide(now) {
  const santa = find(now);
  if (!santa) return null;
  map ??= makeWorld('World map with Santa and the places he visits');
  const done = trip.stops.slice(0, santa.done);
  const path = [...done, ...(santa.phase === 'flying' && done.length ? [santa.where] : [])];
  // A leg that crosses the edge of the map would draw a line straight across it.
  const legs = path.slice(1).map((p, i) => [path[i], p]).filter(([a, b]) => Math.abs(a.lon - b.lon) <= 180);
  map.draw(
    ...legs.map(([a, b]) => line('flown', [[a.lon, a.lat], [b.lon, b.lat]])),
    ...trip.stops.map((s) => spot(s.at <= now ? 'stop done' : 'stop', s, 1.5)),
    spot('home', CENTER, 2.8),
    spot('santa-halo', santa.where, 7),
    spot('santa', santa.where, 3.4),
  );
  return {
    id: 'santa', title: 'Where is Santa?', text: `Red is Santa, and yellow dots are places he has been. The white ring is ${PLACE.name}. The shaded part of the map is in night.`, credit: 'Map from NASA', element: map.el, card: () => card(santa, now),
  };
}
