// The Earth, space and station pictures for the main frame. rotation.js decides when one shows.
// While one is up, the sidebar takes turns between a card about it and the usual weather and headlines.
import { CITIES } from '../config/site.js';
import { EARTH_PICTURES, HOLIDAY_PICTURES, NEW_YEAR_PICTURES, SPACE_PICTURES, WINTER_PICTURES } from '../config/pictures.js';
import { daysBetween } from '../lib/almanac.js';
import { groundPoint, groundTrack, inSunlight, nextPass, readOrbit } from '../lib/orbit.js';
import { CENTER, PLACE, TIME_ZONE } from '../lib/place.js';
import { auroraKp, auroraText, describePass, milesBetween, hourlyPicture, peakKp, photoDate, outlineOn, photoUrl, pictureFor, planetsText, position, readEvents, readLaunches, readQuakes, seasonOf, skyAt, solarStorm, whereOn } from '../lib/places.js';
import { planetsAt } from '../lib/planets.js';
import { moonPhase, sunTimes } from '../lib/sky.js';
import { alternate, remember } from '../lib/turns.js';
import { difference } from '../lib/zones.js';
import { BASE } from '../lib/storage.js';
import { api } from './api.js';
import { climateToday } from './cards.js';
import { daySlides } from './daycharts.js';
import { hourlyForecast, weekForecast } from './hourly.js';
import { hoursSlide } from './hourchart.js';
import { favored, isOn } from './settings.js';
import { skySlides, skyTime } from './skycharts.js';
import { caption, clear, load, put } from './slides.js';
import { $, clock, dateParts, fullWeekday, getJson, hourOf, make, monthDay, saved, timeIn } from './util.js';
import { santaFlying, santaSlide } from './santa.js';
import { rainSlide, recordSlide, weekSlide } from './weathercharts.js';
import { line, makeWorld, spot } from './world.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DRAW_MS = 5000;
const CARD_MS = 25_000; // of each picture's turn, set by TURNS in config/site.js
const USUAL_MS = 20_000;
const FULL_DISK = 'https://cdn.star.nesdis.noaa.gov/GOES19/ABI/FD/GEOCOLOR/1808x1808.jpg';
const SUN = 'https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_0171.jpg';
// Asked from the page, not the Worker: the limit is 15 calls an hour per address, and Cloudflare's addresses are shared.
const LAUNCHES = 'https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=12&mode=list';
const ORBIT_MAX_AGE = 7 * 24 * HOUR;

let shown = null; // the slide on screen
let past = []; // slides already tried, oldest first

/* ---------- Feeds: kept while fresh, reused if a later load fails, dropped once too old ---------- */

function feed(name, every, keep, load) {
  let value = null;
  let good = 0;
  let tried = 0;
  let busy = false;
  let answered = false; // the first try has finished, well or badly
  return {
    missing: () => (answered ? 'unavailable right now' : 'loading'),
    get: () => (value !== null && Date.now() - good < keep ? value : null),
    async refresh() {
      if (busy || Date.now() - tried < (value === null ? 2 * MINUTE : every)) return false;
      busy = true;
      tried = Date.now();
      try {
        value = await load();
        good = Date.now();
      } catch (err) {
        console.warn(`${name} failed`, err.message);
      } finally {
        busy = false;
        answered = true;
      }
      return true;
    },
  };
}

const feeds = {
  orbit: feed('station orbit', 3 * HOUR, 48 * HOUR, async () => {
    const record = await api('station');
    const orbit = readOrbit(record);
    saved.set('orbit', JSON.stringify(record)); // lets the views work through an outage
    return orbit;
  }),
  launches: feed('launches', 30 * MINUTE, 6 * HOUR, async () => readLaunches(await getJson(LAUNCHES), Date.now())),
  hourly: feed('hourly forecast', HOUR, 6 * HOUR, async () => (await hourlyForecast(HOUR)).body),
  week: feed('seven-day forecast', HOUR, 6 * HOUR, async () => (await weekForecast(HOUR)).body),
  kp: feed('aurora forecast', HOUR, 6 * HOUR, () => getJson('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json')),
  disk: feed('whole Earth time', 10 * MINUTE, HOUR, async () => {
    const res = await fetch(FULL_DISK, { method: 'HEAD', cache: 'no-store' });
    const at = Date.parse(res.headers.get('last-modified'));
    if (!res.ok || Number.isNaN(at)) throw new Error(`HTTP ${res.status}, no time`);
    return at;
  }),
  quakes: feed('earthquakes', 15 * MINUTE, 6 * HOUR, async () => readQuakes(await getJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson'))),
  events: feed('natural events', 2 * HOUR, 24 * HOUR, async () => readEvents(await getJson('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=14&limit=80'), Date.now())),
};

function orbitNow() {
  let orbit = feeds.orbit.get();
  if (!orbit) {
    try {
      orbit = readOrbit(JSON.parse(saved.get('orbit') ?? 'null'));
    } catch (err) {
      if (!(err instanceof TypeError || err instanceof SyntaxError)) throw err;
      return null; // nothing usable saved yet
    }
  }
  return Date.now() - orbit.epoch < ORBIT_MAX_AGE ? orbit : null;
}

/* ---------- The panel ---------- */

function panel({ label, lead, how = '', facts }) {
  $('place-label').textContent = label;
  $('place-lead').textContent = lead;
  $('place-how').textContent = how;
  $('place-facts').replaceChildren(...facts.filter(Boolean).map(([name, value]) => {
    const row = document.createElement('div');
    row.append(make('dt', '', name), make('dd', '', value));
    return row;
  }));
}

function dayName(time) {
  const now = Date.now();
  const away = daysBetween(dateParts(now), dateParts(time));
  return away === 0 ? 'today' : away === 1 ? 'tomorrow' : fullWeekday(time);
}
const capital = (s) => s[0].toUpperCase() + s.slice(1);
const when = (time) => `${dayName(time)} at ${clock(time)}`;

// Searching a week of orbits takes a moment, so the answer is kept until the pass ends or the orbit changes.
let pass = { orbit: null, checked: 0, value: null };
function nextSeen() {
  const orbit = orbitNow();
  if (!orbit) return null;
  const now = Date.now();
  const stale = pass.orbit !== orbit.epoch || (pass.value ? now > pass.value.end : now - pass.checked > HOUR);
  if (stale) pass = { orbit: orbit.epoch, checked: now, value: nextPass(orbit, CENTER, now) };
  return pass.value;
}

/* ---------- Cards ---------- */

function skyCard() {
  const now = Date.now();
  const seen = nextSeen();
  const moon = moonPhase(now);
  return {
    label: 'Look up',
    lead: !seen ? `${moon.name} tonight`
      : seen.start <= now ? 'The space station is crossing your sky now'
        : `The space station crosses your sky ${when(seen.start)}`,
    how: seen ? [describePass(seen), skyAt(feeds.hourly.get(), seen.start)].join(' ').trim()
      : orbitNow() ? 'No good view of the space station in the next week.' : `Space station times are ${feeds.orbit.missing()}.`,
    facts: [
      ['Planets', planetsText(planetsAt(skyTime(now).at, CENTER))],
      ['Moon', `${moon.name}, ${moon.lit}% lit`],
    ],
  };
}

function sunCard() {
  const now = Date.now();
  const kp = feeds.kp.get() && peakKp(feeds.kp.get(), now);
  const known = typeof kp === 'number';
  const { rise, set } = sunTimes(...dateParts(now), CENTER.lat, CENTER.lon);
  const light = Math.round((set - rise) / MINUTE);
  return {
    label: 'Space weather',
    lead: known ? solarStorm(kp) : `The aurora forecast is ${feeds.kp.missing()}`,
    how: known ? `The forecast for the next day peaks at Kp ${Math.round(kp)} on a scale of 0 to 9.` : '',
    facts: [
      known && ['Aurora', auroraText(kp, auroraKp(CENTER), PLACE.area)],
      ['Sunrise', clock(rise)],
      ['Sunset', clock(set)],
      ['Daylight', `${Math.floor(light / 60)} hours ${light % 60} minutes`],
    ],
  };
}

function launchCard() {
  const now = Date.now();
  const [next, ...later] = (feeds.launches.get() ?? []).filter((l) => l.at > now);
  if (!next) return skyCard();
  return {
    label: 'Next launch',
    lead: `${next.rocket} from ${next.place}`,
    how: `${capital(when(next.at))} our time.`,
    facts: later.slice(0, 3).map((l) => [capital(dayName(l.at)), `${l.rocket} from ${l.place}, ${clock(l.at)}`]),
  };
}

/* ---------- Station ---------- */

let stationMap = null;
let track = { at: 0, lines: [] };

function sunChange(orbit, now) {
  const lit = inSunlight(orbit, now);
  for (let t = now; t < now + 100 * MINUTE; t += 15_000) if (inSunlight(orbit, t) !== lit) return { lit, at: t };
  return { lit, at: null };
}

function stationSlide() {
  const now = Date.now();
  const orbit = orbitNow();
  if (!orbit) return null;
  stationMap ??= makeWorld('World map with the space station and its path');

  const here = groundPoint(orbit, now);
  if (now - track.at > MINUTE) {
    track = { at: now, lines: [...groundTrack(orbit, now - 45 * MINUTE, now).map((l) => line('past', l)), ...groundTrack(orbit, now, now + 92 * MINUTE).map((l) => line('ahead', l))] };
  }
  stationMap.draw(...track.lines, spot('home', CENTER, 2.2), spot('halo', here, 7), spot('station', here, 3.2));
  return {
    id: 'station', title: 'Space station path', text: 'The solid line is where it goes next. The shaded part of the map is in night.', credit: 'Orbit from CelesTrak, map from NASA', element: stationMap.el, card: () => stationCard(orbit, now, here),
  };
}

function stationCard(orbit, now, here) {
  const seen = nextSeen();
  const sun = sunChange(orbit, now);
  const miles = Math.round(milesBetween(here, CENTER) / 10) * 10;
  return {
    label: 'International Space Station',
    lead: `${miles.toLocaleString('en-US')} miles from ${PLACE.name}, in ${sun.lit ? 'daylight' : 'darkness'}`,
    facts: [
      sun.at && [sun.lit ? 'Sunset aboard' : 'Sunrise aboard', clock(sun.at)],
      ['Height', `${Math.round(here.miles)} miles`],
      ['Each orbit', `${Math.round((2 * Math.PI) / orbit.motion / 60)} minutes`],
      seen && ['See it from here', capital(when(seen.start))],
    ],
  };
}

/* ---------- World clock ---------- */

let clockMap = null;
let clockSlide = null;

function citiesSlide() {
  if (!clockMap) {
    clockMap = makeWorld('World map of day and night');
    clockSlide = document.createElement('div');
    clockSlide.className = 'cities';
    clockSlide.append(clockMap.el, document.createElement('ul'));
  }
  const now = Date.now();
  clockMap.draw(...CITIES.map((c) => spot('city', c, 2.4)), spot('home', CENTER, 1.8));
  clockSlide.lastElementChild.replaceChildren(...CITIES.map(({ name, zone }) => {
    const { time, half, day } = timeIn(zone, now);
    const face = make('time', '', time);
    if (half) face.append(make('small', '', half));
    const item = document.createElement('li');
    item.append(make('b', '', name), face, make('span', '', `${day}, ${difference(zone, TIME_ZONE, now)}`));
    return item;
  }));
  // No card: the usual sidebar stays beside it.
  return { id: 'cities', title: 'World clock', text: `The shaded part of the map is in night. The white ring is ${PLACE.name}.`, credit: 'Map from NASA', element: clockSlide };
}

/* ---------- Earth and space pictures ---------- */

let earthMap = null;

const EVENT_TEXT = {
  storm: { tall: 14, name: 'Storm' },
  volcano: { tall: 3, name: 'Volcano' },
  fire: { tall: 2.5, name: 'Wildfire' },
  ice: { tall: 5, name: 'Iceberg' },
};
const REGION = PLACE.photo ?? { ...CENTER, tall: 7 };
const LIT_LATITUDE = 55; // farther from the equator, winter photos are dark

const firstEvent = (kind) => (feeds.events.get() ?? []).find((e) => e.kind === kind);
const eventName = (e) => e.title.replace(/^(Wildfire|Iceberg) /, '');
const eventFact = (kind) => {
  const e = firstEvent(kind);
  return e && [EVENT_TEXT[kind].name, [eventName(e), e.size].filter(Boolean).join(', ')];
};

function earthCard() {
  const quakes = feeds.quakes.get();
  const [top] = quakes ?? [];
  return {
    label: 'Earth today',
    lead: top ? `Magnitude ${top.mag.toFixed(1)} earthquake, ${top.place}` : quakes ? 'No strong earthquakes in the past day' : `Earthquake reports are ${feeds.quakes.missing()}`,
    how: top ? `${dayName(top.at) === 'today' ? 'Today' : 'Yesterday'} at ${clock(top.at)} our time. ${quakes.length === 1 ? 'The only one' : `The strongest of ${quakes.length}`} at magnitude 4.5 or more in the past day.` : '',
    facts: ['storm', 'volcano', 'fire', 'ice'].map(eventFact),
  };
}

function eventCard(e) {
  const miles = Math.round(milesBetween(e, CENTER) / 10) * 10;
  return {
    label: EVENT_TEXT[e.kind].name,
    lead: e.kind === 'ice' ? e.title : eventName(e),
    how: `${miles.toLocaleString('en-US')} miles from ${PLACE.name}.`,
    facts: [
      e.size && [e.kind === 'storm' ? 'Strength' : 'Size', capital(e.size)],
      ['Position', position(e)],
      ['Last report', dayName(e.at) === 'today' ? `Today at ${clock(e.at)}` : monthDay(e.at)],
      ...['storm', 'volcano', 'fire', 'ice'].filter((kind) => kind !== e.kind).map(eventFact),
    ],
  };
}

/** A photo that changes every hour. The slide keeps its own id, so all of them share one turn. */
function seasonal(id, list, now) {
  const { id: file, ...picture } = hourlyPicture(list, now);
  return { ...picture, id, src: `${BASE}pictures/${file}.jpg`, card: skyCard };
}

/** Every picture that can show now, in order. Earth, space and the station are each a switch in Settings. */
function slides() {
  const now = Date.now();
  const today = dateParts(now);
  const quakes = feeds.quakes.get();
  const events = feeds.events.get() ?? [];
  const disk = feeds.disk.get();
  const space = pictureFor(SPACE_PICTURES, today);
  const earth = pictureFor(EARTH_PICTURES, today);

  earthMap ??= makeWorld('World map of recent earthquakes, storms, volcanoes and wildfires');
  earthMap.draw(
    ...events.map((e) => spot(e.kind, e, e.kind === 'storm' ? 4 : 2.6)),
    ...(quakes ?? []).map((q) => spot('quake', q, (1.2 + (q.mag - 4.5) * 2).toFixed(1))),
    spot('home', CENTER, 1.8),
  );
  const date = photoDate(now);
  const day = fullWeekday(Date.parse(`${date}T18:00:00Z`));
  const photos = events.filter((e) => Math.abs(e.lat) < LIT_LATITUDE).filter((e, i, all) => all.findIndex((o) => o.kind === e.kind) === i).slice(0, 3);
  const key = [quakes?.length && 'Yellow: earthquakes in the past day.', firstEvent('storm') && 'Blue: storms.', (firstEvent('fire') || firstEvent('volcano')) && 'Red: fires and volcanoes.', firstEvent('ice') && 'White: large icebergs.'];
  const [photo, ...morePhotos] = photos.map((e) => ({
    id: e.title, title: e.title, text: [`Satellite photo from ${day}.`, e.size && `${capital(e.size)}.`].filter(Boolean).join(' '), credit: 'NASA Worldview Snapshots', src: photoUrl(whereOn(e, date), EVENT_TEXT[e.kind].tall, date), card: () => eventCard(e),
  }));
  const [onEarth, inSpace] = [isOn('earth'), isOn('space')];
  const season = isOn('winter') ? seasonOf(today) : {};
  const sky = (id) => isOn('sky') && (skySlides[id] ?? daySlides[id])(now);
  return [
    isOn('santa') && santaSlide(now),
    isOn('hours') && hoursSlide(feeds.hourly.get(), now),
    isOn('hours') && weekSlide(feeds.week.get(), now),
    sky('path'),
    isOn('hours') && recordSlide(feeds.week.get(), climateToday(now), now),
    isOn('hours') && rainSlide(climateToday(now)),
    onEarth && { id: 'world', title: 'What is happening', text: key.filter(Boolean).join(' ') || `Live reports are ${feeds.quakes.missing()}.`, credit: 'USGS and NASA EONET', element: earthMap.el, card: earthCard },
    onEarth && { id: 'disk', title: disk ? `Earth at ${clock(disk)}` : 'Earth from space', text: 'The whole planet from 22,236 miles up. City lights show on the night side.', credit: 'NOAA GOES-19', kind: 'disk', src: `${FULL_DISK}?t=${Math.floor((disk ?? now) / (10 * MINUTE))}`, card: skyCard },
    season.holiday && seasonal('holiday', HOLIDAY_PICTURES, now),
    season.newYear && seasonal('new-year', NEW_YEAR_PICTURES, now),
    isOn('station') && stationSlide(),
    onEarth && photo,
    season.winter && seasonal('winter', WINTER_PICTURES, now),
    isOn('cities') && citiesSlide(),
    isOn('sky') && { ...sky('stars'), card: skyCard },
    inSpace && { id: 'sun', title: 'The Sun today', text: 'In ultraviolet light. The bright loops are hot gas held by magnetic fields.', credit: 'NASA/SDO and the AIA science team', kind: 'whole', src: `${SUN}?t=${Math.floor(now / HOUR)}`, card: sunCard },
    sky('orbits'),
    sky('daylight'),
    onEarth && { id: 'region', title: `${PLACE.outline ? PLACE.area : `The ${PLACE.name} area`} from orbit`, text: `Satellite photo from ${day}.`, credit: 'NASA Worldview Snapshots', src: photoUrl(REGION, REGION.tall, date), outline: PLACE.outline && outlineOn(PLACE.outline, REGION), card: skyCard },
    sky('planets'),
    sky('moons'),
    inSpace && { ...space, src: `${BASE}pictures/${space.id}.jpg`, card: launchCard },
    sky('year'),
    sky('coming'),
    ...(onEarth ? morePhotos : []),
    onEarth && { ...earth, src: `${BASE}pictures/${earth.id}.jpg`, card: earthCard },
  ].filter(Boolean);
}

/* ---------- For the moments line, which works without the pictures ---------- */

export const skyFacts = () => ({ pass: nextSeen(), launches: feeds.launches.get() ?? [], hourly: feeds.hourly.get() });
export function loadSkyFacts() {
  for (const name of ['orbit', 'launches', 'hourly']) feeds[name].refresh();
}

/* ---------- Showing one ---------- */

const USES = [...(isOn('earth') || isOn('space') ? ['quakes', 'events', 'disk', 'orbit', 'hourly', 'kp', 'launches'] : [(isOn('station') || isOn('sky')) && 'orbit', (isOn('sky') || isOn('hours')) && 'hourly']), isOn('hours') && 'week'].filter(Boolean);

let drawn = 0;
let cardTimer = null;

function setCard(value) {
  document.body.classList.toggle('carded', value);
  $('place').hidden = !value;
}

/** The card, then the usual sidebar, and around again for as long as the picture is held. */
function startCard() {
  clearTimeout(cardTimer);
  setCard(Boolean(shown.card));
  if (!shown.card) return;
  panel(shown.card());
  cardTimer = setTimeout(() => {
    setCard(false);
    cardTimer = setTimeout(startCard, USUAL_MS);
  }, CARD_MS);
}

export const hasPictures = () => isOn('earth') || isOn('space') || isOn('cities') || isOn('sky') || (isOn('winter') && seasonOf(dateParts(Date.now())).winter) || (isOn('santa') && santaSlide(Date.now()) !== null) || (isOn('station') && orbitNow() !== null) || (isOn('hours') && feeds.hourly.get() !== null);

/** Loads the picture whose turn it is, skipping any that fail. Resolves to null when none loads. */
export async function loadPicture() {
  const all = slides();
  const liked = isOn('santa') && santaFlying(Date.now()) ? ['santa'] : favored(hourOf(Date.now())).slides; // he gets every other chart
  for (const id of alternate(all, liked, past)) {
    const slide = all.find((s) => s.id === id);
    past = remember(past, id); // even if it fails, so a broken one waits like the rest
    const el = await load(slide);
    if (el) return { slide, el };
  }
  return null;
}

export function openPicture({ slide, el }) {
  shown = slide;
  drawn = Date.now();
  put(slide, el);
  startCard();
}

export function closePicture() {
  shown = null;
  clearTimeout(cardTimer);
  setCard(false);
  clear();
}

/** Keeps the picture on screen current: its text, its card, and the photo itself if a newer one is out. */
async function redraw() {
  drawn = Date.now();
  const old = shown;
  const slide = slides().find((s) => s.id === old.id);
  if (!slide) return;
  if (slide.src !== old.src) {
    const el = await load(slide);
    if (!el || shown !== old) return;
    put(slide, el);
  }
  shown = slide;
  caption(slide);
  if (slide.card && !$('place').hidden) panel(slide.card());
}

function refresh() {
  const body = document.body.classList;
  if (document.hidden || ['asleep', 'zen-mode', 'storm-mode'].some((c) => body.contains(c))) return;
  for (const name of USES) {
    feeds[name].refresh().then((changed) => {
      if (changed && shown) redraw();
    });
  }
  if (shown && (['station', 'cities', 'santa'].includes(shown.id) || Date.now() - drawn >= MINUTE)) redraw();
}

export function startPictures() {
  if (!['hours', 'earth', 'space', 'station', 'cities', 'sky', 'santa', 'winter'].some(isOn)) return;
  refresh();
  setInterval(refresh, DRAW_MS);
}
