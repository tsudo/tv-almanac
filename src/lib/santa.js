// Where Santa is on Christmas Eve, worked out from the clock: he reaches each place just after midnight there.
import { STOPS } from '../config/santa.js';
import { midnight } from './holidays.js';

const HOUR = 3600_000;
const RAD = Math.PI / 180;
const POLE = { name: 'the North Pole', lat: 88, lon: 0 };

/** Longitude for sorting. Places past the date line but ahead of it in time, such as Samoa, count as the far east. */
const eastward = ({ lon, midnight: start }, year) => (lon < 0 && start < Date.UTC(year, 11, 24, 18) ? lon + 360 : lon);

/**
 * The whole trip for one Christmas, first stop to last, each with `at`. Stops that share a midnight are spread over the
 * time until the next one, east to west. `home` is always one of them.
 */
export function route(year, home) {
  const stops = [...STOPS.filter((s) => s.name !== home.name), { ...home, home: true }]
    .map((s) => ({ ...s, midnight: midnight([year, 12, 25], s.zone) }))
    .sort((a, b) => a.midnight - b.midnight || eastward(b, year) - eastward(a, year));
  const times = [...new Set(stops.map((s) => s.midnight))];
  return stops.map(({ midnight: start, zone, ...stop }) => {
    const together = stops.filter((s) => s.midnight === start);
    const next = times[times.indexOf(start) + 1] ?? start + HOUR;
    const place = together.findIndex((s) => s.name === stop.name);
    return { ...stop, at: start + (place / together.length) * Math.min(HOUR, next - start) };
  });
}

/** A point part of the way along the shortest path between two places. */
export function between(a, b, share) {
  const vector = ({ lat, lon }) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
  const [p, q] = [vector(a), vector(b)];
  const angle = Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  if (angle < 1e-6) return { lat: a.lat, lon: a.lon };
  const [m, n] = [Math.sin((1 - share) * angle) / Math.sin(angle), Math.sin(share * angle) / Math.sin(angle)];
  const [x, y, z] = p.map((v, i) => m * v + n * q[i]);
  return { lat: Math.asin(z) / RAD, lon: Math.atan2(y, x) / RAD };
}

/**
 * Santa now: `phase` is 'waiting', 'flying' or 'home', with where he is, the last and next stops and the count so far.
 * @param {{ at: number }[]} stops from route()
 */
export function santaAt(stops, now) {
  const [first, last] = [stops[0], stops[stops.length - 1]];
  const [leaves, back] = [first.at - HOUR, last.at + HOUR];
  const done = stops.filter((s) => s.at <= now).length;
  if (now < leaves) return { phase: 'waiting', where: POLE, leaves, done };
  if (now >= back) return { phase: 'home', where: POLE, leaves, done };
  const from = stops[done - 1] ?? { ...POLE, at: leaves };
  const to = stops[done] ?? { ...POLE, at: back };
  return { phase: 'flying', where: between(from, to, (now - from.at) / (to.at - from.at)), from, to, leaves, done };
}

/** The Christmas year when the tracker shows, December 23 to 25, or null. `today` is [year, month, day]. */
export const santaYear = ([year, month, day]) => (month === 12 && day >= 23 && day <= 25 ? year : null);
