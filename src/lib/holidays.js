// The next U.S. holidays and clock changes, worked out from the calendar. No feed needed.
import { daysBetween } from './almanac.js';
import { wallClock } from './zones.js';

const DAY = 86_400_000;
const parts = (ms) => {
  const d = new Date(ms);
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
};

/** The nth weekday of a month, as in "the third Monday". A negative n counts from the end. Sunday is 0. */
function nth(year, month, weekday, n) {
  if (n < 0) {
    const last = new Date(Date.UTC(year, month, 0));
    return [year, month, last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7) + (n + 1) * 7];
  }
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return [year, month, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7];
}

/** Easter Sunday, by the usual rule for the Gregorian calendar. */
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return [year, Math.floor(n / 31), (n % 31) + 1];
}

/** Nothing where the clocks stay put, as in most of Arizona. */
function clockChanges(year, zone) {
  const offset = (ms) => wallClock(zone, ms) - ms;
  return [['Clocks go forward', nth(year, 3, 0, 2)], ['Clocks go back', nth(year, 11, 0, 1)]].filter(([, [y, m, d]]) => {
    const noon = Date.UTC(y, m - 1, d, 18);
    return offset(noon) !== offset(noon - DAY);
  });
}

const inYear = (year, zone) => [
  ['New Year’s Day', [year, 1, 1]],
  ['Martin Luther King Jr. Day', nth(year, 1, 1, 3)],
  ['Valentine’s Day', [year, 2, 14]],
  ['Presidents’ Day', nth(year, 2, 1, 3)],
  ['St. Patrick’s Day', [year, 3, 17]],
  ['Easter', easter(year)],
  ['Mother’s Day', nth(year, 5, 0, 2)],
  ['Memorial Day', nth(year, 5, 1, -1)],
  ['Juneteenth', [year, 6, 19]],
  ['Father’s Day', nth(year, 6, 0, 3)],
  ['Independence Day', [year, 7, 4]],
  ['Labor Day', nth(year, 9, 1, 1)],
  ['Halloween', [year, 10, 31]],
  ['Veterans Day', [year, 11, 11]],
  ['Thanksgiving', nth(year, 11, 4, 4)],
  ['Christmas', [year, 12, 25]],
  ...clockChanges(year, zone),
];

/** The next `count` dates from today on, soonest first, as { name, date, days }. `today` is [year, month, day]. */
export function nextHolidays(today, zone, count) {
  return [today[0], today[0] + 1].flatMap((year) => inYear(year, zone))
    .map(([name, date]) => ({ name, date, days: daysBetween(today, date) }))
    .filter((h) => h.days >= 0).sort((a, b) => a.days - b.days).slice(0, count);
}

/** Every date in one year, for marks on the wheel. */
export const holidaysIn = (year, zone) => inYear(year, zone).map(([, date]) => date);

/** Midnight at the start of a calendar date in a time zone. */
export function midnight([year, month, day], zone) {
  const t = Date.UTC(year, month - 1, day);
  return t - (wallClock(zone, t) - t);
}

/** The calendar date `n` days after another. */
export const daysAfter = ([year, month, day], n) => parts(Date.UTC(year, month - 1, day + n));
