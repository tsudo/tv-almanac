// Seasons, year progress, month grid and which games to show. Pure functions, no feeds.
import { sunLongitude } from './sky.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const GAME_LENGTH = 4 * HOUR;

const SEASONS = [
  { name: 'Spring', marker: 'Spring equinox' },
  { name: 'Summer', marker: 'Summer solstice' },
  { name: 'Fall', marker: 'Fall equinox' },
  { name: 'Winter', marker: 'Winter solstice' },
];

// When the sun reaches a multiple of 90 degrees. Starts from an estimate and closes in on it.
export function crossing(target, near) {
  let t = near;
  for (let i = 0; i < 6; i += 1) {
    const off = ((target - sunLongitude(t) + 540) % 360) - 180;
    t += (off / 360) * 365.2422 * DAY;
  }
  return t;
}

/** The astronomical season (northern hemisphere) and the next one, with start times in ms. */
export function seasonAt(now) {
  const index = Math.floor(sunLongitude(now) / 90);
  const into = sunLongitude(now) - index * 90;
  const start = crossing(index * 90, now - into * DAY);
  const end = crossing(((index + 1) % 4) * 90, now + (90 - into) * DAY);
  return { name: SEASONS[index].name, start, end, next: SEASONS[(index + 1) % 4] };
}

/** Progress through the year for a calendar date. */
export function yearProgress(year, month, day) {
  const start = Date.UTC(year, 0, 1);
  const total = (Date.UTC(year + 1, 0, 1) - start) / DAY;
  const dayOfYear = (Date.UTC(year, month - 1, day) - start) / DAY + 1;
  return { dayOfYear, total, left: total - dayOfYear, percent: Math.floor((dayOfYear / total) * 100) };
}

/** Whole days between two calendar dates given as [year, month, day]. */
export const daysBetween = (from, to) => (Date.UTC(to[0], to[1] - 1, to[2]) - Date.UTC(from[0], from[1] - 1, from[2])) / DAY;

/** Day numbers for a Sunday-first month grid, with null for the blanks before the 1st. */
export function monthGrid(year, month) {
  const blanks = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return [...Array(blanks).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
}

/**
 * Up to `count` games: the next one in every sport first, so baseball shows up before its season starts,
 * then the soonest of the rest. `last` is the newest finished game.
 */
export function pickGames(games, now, count) {
  const byStart = [...games].sort((a, b) => a.start - b.start);
  const coming = byStart.filter((g) => g.state !== 'post' && g.start + GAME_LENGTH > now);
  const first = coming.filter((g, i) => coming.findIndex((o) => o.sport === g.sport) === i);
  const rest = coming.filter((g) => !first.includes(g));
  return {
    next: [...first, ...rest].slice(0, count).sort((a, b) => a.start - b.start),
    last: byStart.filter((g) => g.result).pop() ?? null,
  };
}
