// What is about to happen: one short line each, shown only while it is close. No page or network code here.
import { compass } from './orbit.js';
import { passHeight, skyAt } from './places.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const FREEZING = 32;
const MORNING = 14 * HOUR; // from the evening to the next morning
const FREEZE_TIMES = [[18 * 60, 18 * 60 + 30], [20 * 60 + 30, 21 * 60]]; // minutes of the day, so it is not up all evening

const LEAD = { pass: 20, game: 30, launch: 15, sunset: 15 }; // minutes ahead

const wait = (at, now) => `in ${Math.max(1, Math.ceil((at - now) / MINUTE))} min`;
const cloudy = (hourly, at) => skyAt(hourly, at).startsWith('Clouds');
const near = (at, now, lead, after = 0) => now >= at - lead * MINUTE && now < at + after;

/** The hours of a forecast that have not ended, as { at, temp, rain }. */
export const hoursAhead = (hourly, now) => (hourly?.properties?.periods ?? [])
  .filter((p) => Date.parse(p.endTime) > now && Number.isFinite(p.temperature))
  .map((p) => ({ at: Date.parse(p.startTime), temp: p.temperature, rain: p.probabilityOfPrecipitation?.value ?? 0 }));

/**
 * Everything worth a line now, most fleeting first, as { id, title, detail }.
 * @param {{ pass, games: object[], launches: object[], sunset: number, hourly }} facts any of them can be empty
 * @param {{ clock: Function, minuteOfDay: Function, team: string, sport: Function }} tools
 */
export function momentsAt(now, { pass, games, launches, sunset, hourly }, { clock, minuteOfDay, team, sport }) {
  const list = [];
  if (pass && near(pass.start, now, LEAD.pass, pass.end - pass.start) && !cloudy(hourly, pass.start)) {
    list.push({ id: 'pass', title: pass.start > now ? `Space station ${wait(pass.start, now)}` : 'Space station overhead now', detail: `Look ${compass(pass.from)}, ${passHeight(pass)}` });
  }
  for (const g of games) {
    if (!g.timeKnown || g.state === 'post' || !near(g.start, now, LEAD.game, 10 * MINUTE)) continue;
    list.push({ id: `game-${g.sport}`, title: `${team} ${g.place} ${g.opponent} ${g.start > now ? wait(g.start, now) : 'now'}`, detail: [sport(g.sport), g.tv].filter(Boolean).join(', ') });
  }
  const launch = launches.find((l) => near(l.at, now, LEAD.launch));
  if (launch) list.push({ id: 'launch', title: `${launch.rocket} launch ${wait(launch.at, now)}`, detail: `From ${launch.place}` });
  if (near(sunset, now, LEAD.sunset) && !cloudy(hourly, sunset)) list.push({ id: 'sunset', title: `Sunset ${wait(sunset, now)}`, detail: '' });
  const minute = minuteOfDay(now);
  if (FREEZE_TIMES.some(([from, to]) => minute >= from && minute < to)) {
    const night = hoursAhead(hourly, now).filter((h) => h.at < now + MORNING);
    const low = night.length ? night.reduce((a, b) => (b.temp < a.temp ? b : a)) : null;
    if (low && low.temp <= FREEZING) list.push({ id: 'freeze', title: 'Freezing tonight', detail: `Down to ${low.temp}° around ${clock(low.at)}` });
  }
  return list;
}
