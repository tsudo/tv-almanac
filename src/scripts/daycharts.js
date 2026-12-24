// Four more slides calculated on this page: the Sun and Moon today, planets tonight, the planets from above, and the year.
import { crossing } from '../lib/almanac.js';
import { daysAfter, holidaysIn, midnight, nextHolidays } from '../lib/holidays.js';
import { compass } from '../lib/orbit.js';
import { CENTER, PLACE, TIME_ZONE } from '../lib/place.js';
import { crossings, moonAt, planetsAt, solarSystem, sunAt } from '../lib/planets.js';
import { sunTimes } from '../lib/sky.js';
import { countdown, drawing, moonDisk, words } from './skycharts.js';
import { clock, dateParts, fullWeekday, hourOf, make, monthDay } from './util.js';
import { shape } from './world.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RAD = Math.PI / 180;
const EDGE = -0.833; // height of the Sun or Moon as it rises or sets

const sun = (date, height) => sunTimes(...date, CENTER.lat, CENTER.lon, height);
const sunNow = (t) => sunAt(t, CENTER);
const moonNow = (t) => moonAt(t, CENTER);
const wait = (ms) => {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/** The shades of the sky from dark to day, as rectangles between two times. */
function skyBands(from, to, x, top, tall, dates) {
  return [['astronomical', -18], ['nautical', -12], ['civil', -6], ['day', undefined]].flatMap(([name, height]) => dates.map((d) => sun(d, height))
    .map(({ rise, set }) => [Math.max(rise, from), Math.min(set, to)]).filter(([a, b]) => b > a)
    .map(([a, b]) => shape('rect', name, { x: x(a), y: top, width: x(b) - x(a), height: tall })));
}

/* ---------- The Sun and Moon today ---------- */

const [WIDE, TALL, LEFT, LOW] = [1000, 440, 12, -25];
let day = null; // the curves, kept until the date changes

function drawDay(today) {
  const [from, to] = [midnight(today, TIME_ZONE), midnight(daysAfter(today, 1), TIME_ZONE)];
  const times = Array.from({ length: Math.round((to - from) / (10 * MINUTE)) + 1 }, (_, i) => from + i * 10 * MINUTE);
  const [suns, moons] = [sunNow, moonNow].map((at) => times.map((t) => at(t).height));
  const high = Math.max(...suns, ...moons) + 14; // room for a label
  const x = (t) => LEFT + ((t - from) / (to - from)) * (WIDE - 2 * LEFT);
  const y = (height) => ((high - height) / (high - LOW)) * TALL;
  const curve = (name, heights) => shape('polyline', name, { points: heights.map((h, i) => `${x(times[i]).toFixed(1)},${y(h).toFixed(1)}`).join(' ') });
  const { rise, set } = sun(today);
  const noon = (rise + set) / 2;
  const { frame, svg } = drawing('path-chart', `0 0 ${WIDE} ${TALL + 40}`, 'Chart of how high the Sun and Moon are through the day');
  const clip = shape('clipPath', '', { id: 'path-frame' });
  clip.append(shape('rect', '', { x: LEFT, y: 0, width: WIDE - 2 * LEFT, height: TALL }));
  const inside = shape('g', '', { 'clip-path': 'url(#path-frame)' });
  const marks = shape('g', '', {});
  inside.append(
    shape('rect', 'dark', { x: LEFT, y: 0, width: WIDE - 2 * LEFT, height: TALL }), ...skyBands(from, to, x, 0, TALL, [today]),
    curve('moon-line', moons), curve('sun-line', suns),
    shape('rect', 'ground', { x: LEFT, y: y(0), width: WIDE - 2 * LEFT, height: TALL - y(0) }), marks,
  );
  svg.append(
    clip, inside, shape('line', 'horizon', { x1: LEFT, x2: WIDE - LEFT, y1: y(0), y2: y(0) }),
    words('mark', x(rise), y(0) + 34, clock(rise)), words('mark', x(set), y(0) + 34, clock(set)),
    words('mark', x(noon), y(sunNow(noon).height) - 24, `${Math.round(sunNow(noon).height)}° high at ${clock(noon)}`),
    ...times.filter((t) => t > from && t < to && hourOf(t) % 3 === 0 && t % HOUR === 0).map((t) => words('scale', x(t), TALL + 32, clock(t))),
  );
  const moon = crossings((t) => moonNow(t).height, from, to, EDGE);
  return { element: frame, marks, x, y, noon, rise, set, moon };
}

function pathSlide(now) {
  const today = dateParts(now);
  const key = today.join('-');
  if (day?.key !== key) day = { key, ...drawDay(today) };
  const [s, m] = [sunNow(now), moonNow(now)];
  const disk = moonDisk(now, 13);
  disk.setAttribute('transform', `translate(${day.x(now)} ${day.y(m.height)})`);
  day.marks.replaceChildren(shape('line', 'now', { x1: day.x(now), x2: day.x(now), y1: 0, y2: TALL }), disk, shape('circle', 'sun-dot', { cx: day.x(now), cy: day.y(s.height), r: 15 }));
  return {
    id: 'path', title: 'The Sun and Moon today', text: 'Gold is the Sun and silver is the Moon. Below the line they are out of sight.', credit: `Calculated for ${PLACE.name}`, element: day.element, card: () => pathCard(now),
  };
}

function pathCard(now) {
  const next = now < day.rise ? ['Sunrise', day.rise] : now < day.set ? ['Sunset', day.set] : ['Sunrise', sun(daysAfter(dateParts(now), 1)).rise];
  const moment = (t, at) => `${clock(t)}, ${compass(at(t).bearing)}`;
  const moonFacts = [['Moonrise', day.moon.up], ['Moonset', day.moon.down]].filter(([, t]) => t).sort((a, b) => a[1] - b[1]).map(([name, t]) => [name, moment(t, moonNow)]);
  return {
    label: 'Sun and Moon',
    lead: `${next[0]} in ${wait(next[1] - now)}`,
    how: `Look ${compass(sunNow(next[1]).bearing)}, at ${clock(next[1])}.`,
    facts: [['Sunrise', moment(day.rise, sunNow)], ['Sunset', moment(day.set, sunNow)], ...moonFacts],
  };
}

/* ---------- Planets tonight ---------- */

const [NAMES, ROW, TOP] = [330, 86, 8];
const EASY = 10; // degrees. Lower than this, trees and haze get in the way
let night = null;

/** Tonight, or the night still going on, as [sunset, sunrise, the dates it touches]. */
function nightAt(now) {
  const today = dateParts(now);
  const [first, second] = now < sun(today).rise ? [daysAfter(today, -1), today] : [today, daysAfter(today, 1)];
  return [sun(first).set, sun(second).rise, [first, second]];
}

function drawNight([from, to, dates]) {
  const [darkFrom, darkTo] = [sun(dates[0], -6).set, sun(dates[1], -6).rise];
  const times = Array.from({ length: Math.floor((to - from) / (5 * MINUTE)) + 1 }, (_, i) => from + i * 5 * MINUTE);
  const sky = times.map((t) => ({ t, seen: [{ name: 'Moon', ...moonNow(t) }, ...planetsAt(t, CENTER)] }));
  const x = (t) => NAMES + ((t - from) / (to - from)) * (WIDE - NAMES - LEFT);
  const names = sky[0].seen.map((b) => b.name);
  const bottom = TOP + names.length * ROW;
  const { frame, svg } = drawing('night-chart', `0 0 ${WIDE} ${bottom + 36}`, 'Chart of when the Moon and each planet can be seen tonight');
  svg.append(shape('rect', 'dark', { x: NAMES, y: TOP, width: WIDE - NAMES - LEFT, height: bottom - TOP }), ...skyBands(from, to, x, TOP, bottom - TOP, dates));
  svg.append(...times.filter((t) => t % HOUR === 0 && hourOf(t) % 3 === 0).flatMap((t) => [
    shape('line', 'rule', { x1: x(t), x2: x(t), y1: TOP, y2: bottom }),
    ...(x(t) > NAMES + 30 && x(t) < WIDE - 40 ? [words('scale', x(t), bottom + 30, clock(t))] : []),
  ]));
  names.forEach((name, row) => {
    const middle = TOP + (row + 0.5) * ROW;
    const track = sky.map(({ t, seen }) => ({ t, ...seen[row] }));
    const bars = (least, className) => {
      const runs = [];
      for (const p of track) {
        if (p.height <= least) continue;
        const last = runs[runs.length - 1];
        if (last && p.t - last[1] <= 5 * MINUTE) last[1] = p.t;
        else runs.push([p.t, p.t]);
      }
      return runs.filter(([a, b]) => b > a).map(([a, b]) => shape('rect', `${className} ${name.toLowerCase()}`, { x: x(a), y: middle - 15, width: x(b) - x(a), height: 30, rx: 6 }));
    };
    const best = track.filter((p) => p.t >= darkFrom && p.t <= darkTo).reduce((a, b) => (b.height > a.height ? b : a));
    const good = best.height > EASY;
    svg.append(
      ...bars(0, 'low'), ...bars(EASY, 'up'),
      ...(row ? [shape('line', 'between', { x1: LEFT, x2: WIDE - LEFT, y1: middle - ROW / 2, y2: middle - ROW / 2 })] : []),
      ...(name === 'Moon' ? [] : [shape('circle', `dot ${name.toLowerCase()}`, { cx: 28, cy: middle, r: 12 })]),
      words('name', 58, middle - 4, name, 'start'),
      words('best', 58, middle + 25, good ? `Best ${clock(best.t)}, ${compass(best.bearing)}` : best.height > 0 ? 'Very low' : 'Not up tonight', 'start'),
    );
    if (name === 'Moon') {
      const disk = moonDisk(best.t, 15);
      disk.setAttribute('transform', `translate(28 ${middle})`);
      svg.append(disk);
    }
  });
  const line = shape('line', 'now', { y1: TOP, y2: bottom });
  svg.append(line);
  return { element: frame, line, x };
}

function planetsSlide(now) {
  const span = nightAt(now);
  if (night?.key !== span[0]) night = { key: span[0], ...drawNight(span) };
  const dark = now > span[0] && now < span[1];
  night.line.style.display = dark ? '' : 'none';
  if (dark) for (const end of ['x1', 'x2']) night.line.setAttribute(end, night.x(now));
  // No card: the usual sidebar stays beside it.
  return { id: 'planets', title: 'Planets tonight', text: 'From sunset to sunrise. A bright bar means high enough to see easily, without a telescope.', credit: `Calculated for ${PLACE.name}`, element: night.element };
}

/* ---------- The planets from above ---------- */

const RINGS = [17, 33, 49, 65, 81, 97];
const MILES = 92.955807; // million miles from Earth to the Sun
const LIGHT = 8.316746; // minutes for light to cross the same distance
let above = null;

function orbitsSlide(now) {
  const key = Math.floor(now / (6 * HOUR));
  if (above?.key !== key) {
    const all = solarSystem(now);
    const before = Array.from({ length: 31 }, (_, i) => solarSystem(now - (30 - i) * DAY));
    const spot = (long, r) => [r * Math.cos(long * RAD), -r * Math.sin(long * RAD)];
    const { frame, svg } = drawing('orbit-chart', '-108 -108 216 216', 'The planets around the Sun, seen from above');
    frame.classList.add('star-frame');
    svg.append(...RINGS.map((r) => shape('circle', 'ring', { r })), shape('circle', 'sun-dot', { r: 6 }));
    all.forEach((p, i) => {
      const [px, py] = spot(p.long, RINGS[i]);
      const name = p.name.toLowerCase();
      svg.append(
        shape('polyline', `trail ${name}`, { points: before.map((list) => spot(list[i].long, RINGS[i]).map((n) => n.toFixed(2)).join(',')).join(' ') }),
        shape('circle', `dot ${name}`, { cx: px.toFixed(2), cy: py.toFixed(2), r: p.name === 'Jupiter' ? 5 : p.name === 'Saturn' ? 4.4 : 3.2 }),
      );
      if (p.name === 'Saturn') svg.append(shape('ellipse', 'saturn-ring', { cx: px.toFixed(2), cy: py.toFixed(2), rx: 7.5, ry: 2.2 }));
      // Labels sit under the dot, or over it near the bottom edge.
      svg.append(words(p.name === 'Earth' ? 'earth' : '', px.toFixed(2), (py + (py > 88 ? -7 : 12)).toFixed(2), p.name, px > 88 ? 'end' : px < -88 ? 'start' : 'middle'));
    });
    above = { key, element: frame, all };
  }
  return {
    id: 'orbits', title: 'The planets right now', text: 'Seen from above, with 30-day trails. Directions are real, but the orbits are evened out to fit.', credit: 'Orbits from NASA JPL', element: above.element, card: orbitsCard,
  };
}

function orbitsCard() {
  const others = above.all.filter((p) => p.name !== 'Earth').sort((a, b) => a.fromEarth - b.fromEarth);
  const [near] = others;
  return {
    label: 'The planets',
    lead: `${near.name} is the closest planet to Earth now`,
    how: `${Math.round(near.fromEarth * MILES)} million miles away. How long light takes to get here:`,
    facts: others.map((p) => [p.name, `${Math.round(p.fromEarth * LIGHT)} minutes`]),
  };
}

/* ---------- The wheel of the year ---------- */

const SEASONS = ['Spring', 'Summer', 'Fall', 'Winter'];
const [RING, NAME, LETTER] = [178, 112, 222];
let wheel = null;

function drawWheel(today) {
  const [year] = today;
  const start = Date.UTC(year, 0, 1);
  const total = (Date.UTC(year + 1, 0, 1) - start) / DAY;
  const turn = (date) => ((Date.UTC(date[0], date[1] - 1, date[2]) - start) / DAY / total) * 360;
  const at = (angle, r) => [r * Math.sin(angle * RAD), -r * Math.cos(angle * RAD)].map((n) => Number(n.toFixed(1)));
  const starts = [[0, 2, 20], [90, 5, 21], [180, 8, 22], [270, 11, 21]].map(([long, m, d]) => crossing(long, Date.UTC(year, m, d)));
  const angles = starts.map((t) => turn(dateParts(t)));
  const { frame, svg } = drawing('wheel-chart', '-240 -240 480 480', 'The year as a wheel of four seasons');
  SEASONS.forEach((name, i) => {
    const [a, b] = [angles[i], i === 3 ? angles[0] + 360 : angles[i + 1]];
    const [[x1, y1], [x2, y2]] = [at(a + 0.8, RING), at(b - 0.8, RING)];
    const [nx, ny] = at((a + b) / 2, NAME);
    svg.append(shape('path', `season ${name.toLowerCase()}`, { d: `M${x1} ${y1}A${RING} ${RING} 0 ${b - a > 181 ? 1 : 0} 1 ${x2} ${y2}` }), words('name', nx, ny + 8, name));
  });
  svg.append(...[...'JFMAMJJASOND'].map((letter, m) => {
    const [lx, ly] = at((turn([year, m + 1, 1]) + turn([year, m + 1, 28])) / 2, LETTER);
    return words(m + 1 === today[1] ? 'month current' : 'month', lx, ly + 8, letter);
  }));
  svg.append(...holidaysIn(year, TIME_ZONE).map((date) => {
    const [cx, cy] = at(turn(date), RING);
    return shape('circle', 'holiday', { cx, cy, r: 5 });
  }));
  const [[x1, y1], [x2, y2]] = [at(turn(today), RING - 32), at(turn(today), RING + 28)];
  svg.append(shape('line', 'today', { x1, y1, x2, y2 }), words('year', 0, 18, String(year)));

  const list = document.createElement('ol');
  list.className = 'coming';
  list.append(...nextHolidays(today, TIME_ZONE, 5).map((h) => {
    const li = document.createElement('li');
    const about = document.createElement('div');
    const noon = midnight(h.date, TIME_ZONE) + 12 * HOUR;
    about.append(make('b', '', h.name), make('span', '', `${fullWeekday(noon)}, ${monthDay(noon)}`));
    li.append(make('strong', '', countdown(h.days)), about);
    return li;
  }));
  frame.classList.add('wheel');
  frame.append(list);
  return frame;
}

function yearSlide(now) {
  const today = dateParts(now);
  const key = today.join('-');
  if (wheel?.key !== key) wheel = { key, element: drawWheel(today) };
  // No card: the countdowns are on the slide.
  return { id: 'year', title: 'The wheel of the year', text: 'The seasons at their true lengths. The white line is today, and the dots are holidays and clock changes.', credit: 'Calculated on this page', element: wheel.element };
}

export const daySlides = { path: pathSlide, planets: planetsSlide, orbits: orbitsSlide, year: yearSlide };
