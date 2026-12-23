// The year's best meteor showers. Each peaks where Earth crosses the same stream of dust, so the sun's position gives the date.
import { crossing } from './almanac.js';
import { sunLongitude } from './sky.js';

const DAY = 86_400_000;
const YEAR = 365.2422 * DAY;

// Peaks (the sun's longitude, year 2000) and hourly rates: International Meteor Organization, 2027 calendar.
const SHOWERS = [
  { name: 'Quadrantid', peak: 283.15, rate: 80, best: 'before dawn' },
  { name: 'Lyrid', peak: 32.32, rate: 18, best: 'after midnight' },
  { name: 'Eta Aquariid', peak: 45.5, rate: 50, best: 'before dawn, low from here' },
  { name: 'Delta Aquariid', peak: 128, rate: 25, best: 'after midnight' },
  { name: 'Perseid', peak: 140, rate: 110, best: 'after midnight' },
  { name: 'Orionid', peak: 208, rate: 20, best: 'after midnight' },
  { name: 'Leonid', peak: 235.27, rate: 15, best: 'before dawn' },
  { name: 'Geminid', peak: 262.2, rate: 150, best: 'from 22:00 on' },
  { name: 'Ursid', peak: 270.7, rate: 10, best: 'before dawn' },
];

/** Every shower's next peak after `from`, soonest first. */
export function nextShowers(from) {
  const drift = 1.39697 * ((from - Date.UTC(2000, 0, 1, 12)) / DAY / 36525); // the year 2000 scale to today's
  return SHOWERS.map((s) => {
    const target = (s.peak + drift) % 360;
    const at = crossing(target, from + ((((target - sunLongitude(from)) % 360) + 360) % 360) / 360 * YEAR);
    return { ...s, at };
  }).sort((a, b) => a.at - b.at);
}
