// How far another time zone is from this one. Intl knows each zone's daylight saving dates.

/** The time a wall clock shows there, as if it were UTC. */
export function wallClock(zone, ms) {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
  const p = Object.fromEntries(format.formatToParts(ms).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/** "6 h ahead", "2 h behind" or "same time", as seen from `home`. */
export function difference(zone, home, ms) {
  const hours = (wallClock(zone, ms) - wallClock(home, ms)) / 3600_000;
  return hours === 0 ? 'same time' : `${Math.abs(hours)} h ${hours > 0 ? 'ahead' : 'behind'}`;
}
