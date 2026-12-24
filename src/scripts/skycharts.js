// Four sky slides, all calculated on this page: day length, the month's moons, what is coming up, and a star chart.
import { ECLIPSE_PLACE, ECLIPSES } from '../config/eclipses.js';
import { FIGURES, LINES, STARS } from '../config/stars.js';
import { daysBetween, monthGrid, seasonAt } from '../lib/almanac.js';
import { CENTER, PLACE, TIME_ZONE } from '../lib/place.js';
import { moonAt, planetsAt, starAt } from '../lib/planets.js';
import { milesBetween } from '../lib/places.js';
import { nextShowers } from '../lib/showers.js';
import { moonPath, moonPhase, moonPhases, sunTimes } from '../lib/sky.js';
import { wallClock } from '../lib/zones.js';
import { clock, dateParts, make, monthDay, monthYear } from './util.js';
import { shape } from './world.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const LETTERS = [...'JFMAMJJASOND'];
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const sun = (date, height) => sunTimes(...date, CENTER.lat, CENTER.lon, height);
/** A moment when the clock here reads this hour. */
const hourHere = (h) => {
  const t = Date.UTC(2026, 0, 1, h);
  return t + (t - wallClock(TIME_ZONE, t));
};
const length = (ms) => `${Math.floor(ms / HOUR)} h ${Math.floor((ms % HOUR) / 60_000)} min`;

export function drawing(className, viewBox, label) {
  const svg = shape('svg', className, { viewBox, role: 'img', 'aria-label': label });
  const frame = document.createElement('div');
  frame.className = 'sky-chart';
  frame.append(svg);
  return { frame, svg };
}
export function words(className, x, y, text, anchor = 'middle') {
  const el = shape('text', className, { x, y, 'text-anchor': anchor });
  el.textContent = text;
  return el;
}

/** The time a sky view is for: now when it is dark, otherwise an hour after sunset. */
export function skyTime(now) {
  const { rise, set } = sun(dateParts(now));
  return now < rise || now > set + HOUR ? { at: now, live: true } : { at: set + HOUR, live: false };
}

/* ---------- Day length ---------- */

const [WIDE, TALL, LEFT] = [1000, 480, 70];
let days = null; // the year's curves, kept until the date changes

function daylightSlide(now) {
  const today = dateParts(now);
  const key = today.join('-');
  if (days?.key !== key) {
    const [year] = today;
    const count = daysBetween([year, 1, 1], [year + 1, 1, 1]);
    const dates = Array.from({ length: count }, (_, i) => dateParts(Date.UTC(year, 0, 1 + i, 18)));
    const x = (i) => LEFT + (i / (count - 1)) * (WIDE - LEFT);
    const y = (hour) => TALL - (hour / 24) * TALL;
    const hourOfDay = (ms, date) => (wallClock(TIME_ZONE, ms) - Date.UTC(date[0], date[1] - 1, date[2])) / HOUR;
    const band = (name, height) => {
      const times = dates.map((d) => sun(d, height));
      const up = times.map((t, i) => `${x(i).toFixed(1)},${y(hourOfDay(t.rise, dates[i])).toFixed(1)}`);
      const down = times.map((t, i) => `${x(i).toFixed(1)},${y(hourOfDay(t.set, dates[i])).toFixed(1)}`).reverse();
      return shape('polygon', name, { points: [...up, ...down].join(' ') });
    };
    const chart = drawing('daylight-chart', `0 0 ${WIDE} ${TALL + 40}`, 'Chart of daylight and twilight through the year');
    const place = daysBetween([year, 1, 1], today);
    const [dawn, dusk, light] = [sun(today, -18).rise, sun(today, -18).set, sun(today)];
    const side = x(place) > WIDE / 2 ? [-10, 'end'] : [10, 'start'];
    chart.svg.append(
      shape('rect', 'dark', { x: LEFT, y: 0, width: WIDE - LEFT, height: TALL }),
      band('astronomical', -18), band('nautical', -12), band('civil', -6), band('day'),
      ...[6, 12, 18].flatMap((h) => [
        shape('line', 'rule', { x1: LEFT, x2: WIDE, y1: y(h), y2: y(h) }),
        words('scale', LEFT - 10, y(h) + 8, clock(hourHere(h)), 'end'),
      ]),
      ...LETTERS.map((letter, m) => words('scale', (x(daysBetween([year, 1, 1], [year, m + 1, 1])) + x(daysBetween([year, 1, 1], [year, m + 2, 1]) - 1)) / 2, TALL + 30, letter)),
      shape('line', 'today', { x1: x(place), x2: x(place), y1: 0, y2: TALL }),
      words('mark', x(place) + side[0], y(hourOfDay(dawn, today) - 1.6), `Sunrise ${clock(light.rise)}`, side[1]),
      words('mark', x(place) + side[0], y(hourOfDay(dusk, today) + 0.6), `Sunset ${clock(light.set)}`, side[1]),
    );
    const all = dates.map((d) => ({ at: sun(d).rise, light: sun(d).set - sun(d).rise })).sort((a, b) => b.light - a.light);
    days = { key, element: chart.frame, longest: all[0], shortest: all[count - 1] };
  }
  return {
    id: 'daylight', title: 'Daylight through the year', text: 'Gold is daylight, the blue bands are twilight, and black is full night. The line is today.', credit: `Calculated for ${PLACE.name}`, element: days.element, card: () => daylightCard(now),
  };
}

function daylightCard(now) {
  const today = dateParts(now);
  const light = sun(today);
  const before = sun(dateParts(now - DAY));
  const change = Math.round((light.set - light.rise - (before.set - before.rise)) / 1000);
  const [twilight, night] = [sun(today, -6), sun(today, -18)];
  return {
    label: 'Daylight',
    lead: `${length(light.set - light.rise)} of daylight today`,
    how: change ? `${Math.abs(change)} seconds ${change > 0 ? 'longer' : 'shorter'} than yesterday.` : 'The same as yesterday.',
    facts: [
      ['First light', clock(twilight.rise)],
      ['Last light', clock(twilight.set)],
      ['Fully dark', clock(night.set)],
      ['Longest day', `${monthDay(days.longest.at)}, ${length(days.longest.light)}`],
      ['Shortest day', `${monthDay(days.shortest.at)}, ${length(days.shortest.light)}`],
    ],
  };
}

/* ---------- The month's moons ---------- */

let month = null;

export function moonDisk(at, r) {
  const g = shape('g', 'moon-disk', {});
  g.append(shape('circle', '', { r }), shape('path', '', { d: moonPath(moonPhase(at).angle, r) }));
  return g;
}

function moonSlide(now) {
  const today = dateParts(now);
  const key = today.join('-');
  if (month?.key !== key) {
    const [year, m] = today;
    const marks = Object.fromEntries(moonPhases(Date.UTC(year, m - 1, 1) - DAY, 6).filter((p) => dateParts(p.at)[1] === m).map((p) => [dateParts(p.at)[2], p.name]));
    const grid = document.createElement('div');
    grid.className = 'moon-month';
    grid.append(...WEEK.map((d) => make('b', '', d)), ...monthGrid(year, m).map((day) => {
      const cell = make('div', day === today[2] ? 'today' : '', '');
      if (!day) return cell;
      const svg = shape('svg', '', { viewBox: '-11 -11 22 22', 'aria-hidden': 'true' });
      svg.append(moonDisk(sun([year, m, day]).set + HOUR, 10));
      cell.append(make('span', '', String(day)), svg, make('small', '', (marks[day] ?? '').replace(' moon', '').replace(' quarter', ' qtr')));
      return cell;
    }));
    const frame = document.createElement('div');
    frame.className = 'sky-chart';
    frame.append(grid);
    month = { key, element: frame };
  }
  return { id: 'moons', title: `The Moon in ${monthYear(now)}`, text: 'As it looks each evening from here.', credit: 'Calculated on this page', element: month.element, card: () => moonCard(now) };
}

const daysAway = (time, now) => {
  const n = daysBetween(dateParts(now), dateParts(time));
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
};

function moonCard(now) {
  const moon = moonPhase(now);
  const coming = moonPhases(now, 4);
  const full = coming.find((p) => p.name === 'Full moon');
  return {
    label: 'The Moon',
    lead: `Full moon ${daysAway(full.at, now)}, ${monthDay(full.at)} at ${clock(full.at)}`,
    how: `Now: ${moon.name.toLowerCase()}, ${moon.lit}% lit.`,
    facts: coming.filter((p) => p !== full).map((p) => [p.name, `${monthDay(p.at)} at ${clock(p.at)}`]),
  };
}

/* ---------- Coming up ---------- */

const AT_ECLIPSE_PLACE = milesBetween(CENTER, ECLIPSE_PLACE) < 60;
const MOON_UP = 10; // degrees above the horizon
const DARK_LIT = 35; // percent of the moon lit; more than this hides faint meteors

export function countdown(n, tonight) {
  if (n <= 0) return tonight ? 'Tonight' : 'Today';
  if (n >= 700) return `${Math.floor(n / 365.25)} years`;
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}

function comingUp(now) {
  const today = dateParts(now);
  // A shower belongs to a night, which runs past midnight. Until 6 in the morning it is still last night's.
  const night = dateParts(now - 6 * HOUR);
  const showers = nextShowers(now - DAY).map((s) => ({ ...s, evening: dateParts(s.at - 12 * HOUR) })).filter((s) => daysBetween(night, s.evening) >= 0).slice(0, 2)
    .map((s) => {
      const late = Date.UTC(...[s.evening[0], s.evening[1] - 1, s.evening[2]], 30); // midnight here, in standard time
      const { lit } = moonPhase(late);
      return {
        days: daysBetween(night, s.evening) ? daysBetween(today, s.evening) : 0, tonight: true, name: `${s.name} meteor shower`, at: s.at,
        text: `Night of ${monthDay(late - 12 * HOUR)}, best ${s.best}. Up to ${s.rate} an hour far from city lights${lit > DARK_LIT ? `, but the Moon is ${lit}% lit` : ', with little moonlight'}.`,
      };
    });
  const season = seasonAt(now);
  const ahead = ECLIPSES.map((e) => ({ ...e, at: Date.parse(e.at) })).filter((e) => (e.local ? AT_ECLIPSE_PLACE : moonAt(e.at, CENTER).height > MOON_UP)).filter((e) => e.at + 2 * HOUR > now);
  const eclipses = [ahead.find((e) => e.kind === 'lunar'), ahead.find((e) => e.kind === 'solar'), ahead.find((e) => e.total)].filter((e, i, all) => e && all.indexOf(e) === i);
  return [
    ...showers,
    { at: season.end, name: season.next.marker, days: daysBetween(today, dateParts(season.end)), text: `${monthDay(season.end)} at ${clock(season.end)}. ${season.next.name} begins.` },
    ...eclipses.map((e) => ({ ...e, days: daysBetween(today, dateParts(e.at)), text: `${monthDay(e.at)}, ${dateParts(e.at)[0]} at ${clock(e.at)}. ${e.text}` })),
  ].sort((a, b) => a.at - b.at);
}

let coming = null;

function comingSlide(now) {
  coming ??= document.createElement('div');
  coming.className = 'sky-chart';
  const list = document.createElement('ol');
  list.className = 'coming';
  list.append(...comingUp(now).map((e) => {
    const li = document.createElement('li');
    const about = document.createElement('div');
    about.append(make('b', '', e.name), make('span', '', e.text));
    li.append(make('strong', '', countdown(e.days, e.tonight)), about);
    return li;
  }));
  coming.replaceChildren(list);
  // No card: the usual sidebar stays beside it.
  return { id: 'coming', title: 'Coming up in the sky', text: `Only what can be seen from ${PLACE.name}.`, credit: 'Dates from NASA and the International Meteor Organization', element: coming };
}

/* ---------- Star chart ---------- */

const EDGE = 100;
let chart = null;

/** North at the top and east on the left, which is right for looking up. */
function onChart({ height, bearing }) {
  const r = ((90 - height) / 90) * EDGE;
  const turn = (bearing * Math.PI) / 180;
  return [-r * Math.sin(turn), -r * Math.cos(turn)];
}

function starSlide(now) {
  const { at, live } = skyTime(now);
  if (!chart) {
    chart = drawing('star-chart', '-108 -108 216 216', `Chart of the stars, planets and Moon above ${PLACE.name}`);
    chart.frame.classList.add('star-frame');
    const defs = shape('defs', '', {});
    const clip = shape('clipPath', '', { id: 'horizon' });
    clip.append(shape('circle', '', { r: EDGE }));
    defs.append(clip);
    chart.sky = shape('g', '', { 'clip-path': 'url(#horizon)' });
    chart.labels = shape('g', '', {});
    chart.svg.append(defs, shape('circle', 'ground', { r: EDGE }), chart.sky, chart.labels,
      ...[['N', 0, -102], ['S', 0, 107], ['E', -104, 2], ['W', 104, 2]].map(([t, x, y]) => words('compass', x, y, t)));
  }
  const spots = [];
  const taken = []; // label boxes, so no two overlap
  const labels = [];
  const label = (className, x, y, text, gap) => {
    const width = text.length * 3.7;
    const middle = x - width / 2;
    // Right of the mark, then left, below and above, taking the first that stays in the circle and covers no other label.
    const tries = gap ? [[x + gap, y, 'start'], [x - gap - width, y, 'end'], [middle, y + gap + 4, 'middle'], [middle, y - gap - 3, 'middle']]
      : [0, 8, -8, 16, -16].map((d) => [middle, y + d, 'middle']);
    for (const [left, level, anchor] of tries) {
      const box = [left, level - 4, left + width, level + 3];
      if (Math.max(Math.hypot(box[0], level), Math.hypot(box[2], level)) > EDGE - 2) continue;
      if (taken.some((b) => box[0] < b[2] && b[0] < box[2] && box[1] < b[3] && b[1] < box[3])) continue;
      taken.push(box);
      labels.push(words(className, anchor === 'start' ? left : anchor === 'end' ? left + width : x, level + 2, text, anchor));
      return;
    }
  };
  for (const list of LINES) {
    const seen = list.map(([a, d]) => starAt(a, d, at, CENTER));
    if (seen.every((p) => p.height < 0)) continue;
    // Far below the horizon the flat chart stretches, so a line stops soon after it sets.
    spots.push(...seen.slice(1).map((p, i) => [seen[i], p]).filter(([p, q]) => Math.min(p.height, q.height) > -25)
      .map(([p, q]) => shape('polyline', 'figure', { points: [p, q].map((s) => onChart(s).map((n) => n.toFixed(1)).join(',')).join(' ') })));
  }
  const named = [];
  for (const [a, d, mag, name] of STARS) {
    const p = starAt(a, d, at, CENTER);
    if (p.height < 0) continue;
    const [x, y] = onChart(p);
    spots.push(shape('circle', 'star', { cx: x.toFixed(1), cy: y.toFixed(1), r: Math.max(0.4, 1.7 - 0.36 * mag).toFixed(2) }));
    if (name) named.push([x, y, name]);
  }
  const planets = planetsAt(at, CENTER).filter((p) => p.height > 0).map((p) => ({ name: p.name, spot: onChart(p) }));
  for (const { spot: [x, y] } of planets) taken.push([x - 2.2, y - 2.2, x + 2.2, y + 2.2]);
  const moon = moonAt(at, CENTER);
  if (moon.height > 0) {
    const [x, y] = onChart(moon);
    const disk = moonDisk(at, 4.5);
    disk.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    spots.push(disk);
    taken.push([x - 5, y - 5, x + 5, y + 5]);
    label('planet', x, y, 'Moon', 6.5);
  }
  for (const { name, spot: [x, y] } of planets) {
    spots.push(shape('circle', 'planet', { cx: x.toFixed(1), cy: y.toFixed(1), r: 2.2 }));
    label('planet', x, y, name, 4);
  }
  for (const [x, y, name] of named) label('name', x, y, name, 3);
  for (const [name, a, d] of FIGURES) {
    const p = starAt(a, d, at, CENTER);
    if (p.height > 12) label('figure-name', ...onChart(p), name, 0);
  }
  chart.sky.replaceChildren(...spots);
  chart.labels.replaceChildren(...labels);
  return {
    id: 'stars', title: live ? 'The sky now' : `Tonight’s sky at ${clock(at)}`, text: 'Face south: the bottom edge is the horizon ahead of you, and the middle is straight up.', credit: 'Star data from d3-celestial', element: chart.frame,
  };
}

export const skySlides = { stars: starSlide, daylight: daylightSlide, moons: moonSlide, coming: comingSlide };
