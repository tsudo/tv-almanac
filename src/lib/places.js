// Reads the feeds behind the Space, Station and Earth views and turns them into short facts. No page or network code here.
import { compass } from './orbit.js';

const DAY = 86_400_000;
const HOUR = 3600_000;
const MILES_PER_KM = 0.621371;
const SQ_MILES_PER_SQ_NAUTICAL = 1.3243;

/** Same picture all day, the next one tomorrow. `date` is [year, month, day]. */
export const pictureFor = (list, [y, m, d]) => list[Math.floor(Date.UTC(y, m - 1, d) / DAY) % list.length];

/** A new picture every hour. */
export const hourlyPicture = (list, now) => list[Math.floor(now / 3600_000) % list.length];

/** Which seasonal photos fit a date, [year, month, day]. Winter is the northern one, the holidays end with Christmas Day, and New Year’s runs from the day after to January 2. */
export const seasonOf = ([, m, d]) => ({ winter: m === 12 || m <= 2, holiday: m === 12 && d <= 25, newYear: (m === 12 && d > 25) || (m === 1 && d <= 2) });

/* ---------- Space ---------- */

export const passHeight = ({ height }) => (height >= 55 ? 'high overhead' : height >= 35 ? 'about halfway up the sky' : 'low in the sky');

/** How long, which way and how high, in words. */
export function describePass(pass) {
  const minutes = Math.max(1, Math.round((pass.end - pass.start) / 60_000));
  return `Look ${compass(pass.from)} for a bright star that doesn’t blink. It heads ${compass(pass.to)}, ${passHeight(pass)}, for about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

/** What the hourly forecast says about the sky at a time. Empty when the forecast does not reach that far. */
export function skyAt(hourly, time) {
  const period = (hourly?.properties?.periods ?? []).find((p) => Date.parse(p.startTime) <= time && time < Date.parse(p.endTime));
  const text = period?.shortForecast ?? '';
  if (/mostly cloudy|^cloudy|overcast|rain|shower|storm|snow|sleet|drizzle|fog/i.test(text)) return 'Clouds are likely then.';
  if (/partly/i.test(text)) return 'Expect some clouds.';
  if (/clear|sunny/i.test(text)) return 'The sky should be clear.';
  return '';
}

/** The strongest geomagnetic activity forecast for the next day, on the 0 to 9 Kp scale, or null. */
export function peakKp(rows, now) {
  const near = rows.map((r) => ({ at: Date.parse(`${r.time_tag}Z`), kp: Number(r.kp) }))
    .filter((r) => r.at > now - 3 * HOUR && r.at < now + DAY && Number.isFinite(r.kp));
  return near.length ? Math.max(...near.map((r) => r.kp)) : null;
}

// NOAA's storm scale, G1 to G5, starts at Kp 5.
const STORMS = ['minor', 'moderate', 'strong', 'severe', 'extreme'];
export function solarStorm(kp) {
  const level = STORMS[Math.min(9, Math.round(kp)) - 5];
  return level ? `A ${level} solar storm is forecast`.replace('A extreme', 'An extreme') : 'No solar storm is forecast';
}

// NOAA's table: how far from the magnetic pole the aurora reaches at each Kp, 0 to 9, in degrees of magnetic latitude.
const AURORA_EDGE = [66.5, 64.5, 62.4, 60.4, 58.3, 56.3, 54.2, 52.2, 50.1, 48.1];
const LOW_IN_THE_NORTH = 7; // degrees farther south that it can still be seen, near the horizon
const POLE = { lat: 80.7, lon: -72.7 }; // north geomagnetic pole

/** The lowest Kp that can bring an aurora into view from a place, or null when even 9 is not enough. */
export function auroraKp({ lat, lon }) {
  const rad = Math.PI / 180;
  const magnetic = Math.asin(Math.sin(lat * rad) * Math.sin(POLE.lat * rad) + Math.cos(lat * rad) * Math.cos(POLE.lat * rad) * Math.cos((lon - POLE.lon) * rad)) / rad;
  const kp = AURORA_EDGE.findIndex((edge) => edge - LOW_IN_THE_NORTH <= magnetic);
  return kp < 0 ? null : kp;
}

export function auroraText(kp, needs, area) {
  const level = Math.round(kp);
  if (needs !== null && level >= needs) return 'Possible here tonight. Look north from a dark place';
  if (level >= 6) return `Strong up north (Kp ${level}), still short of ${area}`;
  return `Not this far south (Kp ${level}${needs === null ? '' : `, needs about ${needs}`})`;
}

export function planetsText(planets) {
  const up = planets.filter((p) => p.height > 10).sort((a, b) => b.height - a.height);
  return up.length ? up.map((p) => `${p.name} ${compass(p.bearing)}`).join(', ') : 'None in view';
}

const COMING = new Set([1, 2, 8]); // go, to be determined, to be confirmed
const EXACT = new Set([0, 1, 2]); // the time is good to the second, minute or hour
const STATES = { FL: 'Florida', CA: 'California', TX: 'Texas', VA: 'Virginia', AK: 'Alaska' };
const COUNTRIES = { 'Russian Federation': 'Russia', "People's Republic of China": 'China' };

function launchPlace(location) {
  const parts = String(location ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  if (last === 'USA') return STATES[parts[parts.length - 2]] ?? 'the United States';
  return COUNTRIES[last] ?? last;
}

/** Firm launches still to come, soonest first, from a Launch Library reply. Throws on a bad reply. */
export function readLaunches(body, now) {
  return body.results
    .map((l) => ({
      rocket: String(l.name).split('|')[0].trim().replace(/ Block \d+$/, ''),
      place: launchPlace(l.location),
      at: Date.parse(l.net),
      sure: COMING.has(l.status?.id) && EXACT.has(l.net_precision?.id),
    }))
    .filter((l) => l.sure && l.at > now)
    .sort((a, b) => a.at - b.at);
}

/* ---------- Earth ---------- */

const WAYS = { N: 'north', S: 'south', E: 'east', W: 'west' };
const spell = (short) => (short.length === 3 ? `${WAYS[short[0]]}-${spell(short.slice(1))}` : [...short].map((c) => WAYS[c]).join(''));

/** "120 km S of Akureyri, Iceland" becomes "75 miles south of Akureyri, Iceland". Other wording passes through. */
export function quakePlace(text) {
  const m = /^(\d+) km ([NSEW]{1,3}) of (.+)$/.exec(text ?? '');
  if (!m) return text ?? 'Place unknown';
  const miles = Math.max(1, Math.round(Number(m[1]) * MILES_PER_KM));
  return `${miles} ${miles === 1 ? 'mile' : 'miles'} ${spell(m[2])} of ${m[3]}`;
}

/** Earthquakes from the USGS feed, biggest first. Throws on a bad reply. */
export function readQuakes(body) {
  return body.features
    .filter((f) => f.properties.type === 'earthquake' && Number.isFinite(f.properties.mag))
    .map(({ properties: p, geometry }) => ({ mag: p.mag, place: quakePlace(p.place), at: p.time, lon: geometry.coordinates[0], lat: geometry.coordinates[1], miles: geometry.coordinates[2] * MILES_PER_KM }))
    .sort((a, b) => b.mag - a.mag);
}

const KINDS = { severeStorms: 'storm', volcanoes: 'volcano', wildfires: 'fire', seaLakeIce: 'ice' };
const ORDER = ['storm', 'volcano', 'fire', 'ice'];
// Days since the last report before an event counts as old. Icebergs are measured weekly.
const FRESH_DAYS = { storm: 3, volcano: 14, fire: 7, ice: 14 };

function measure(kind, { magnitudeValue: value, magnitudeUnit: unit }) {
  if (!Number.isFinite(value)) return '';
  if (kind === 'storm' && unit === 'kts') return `${Math.round((value * 1.15078) / 5) * 5} mph winds`;
  if (kind === 'fire' && unit === 'acres') return `${Math.round(value).toLocaleString('en-US')} acres`;
  if (kind === 'ice' && unit === 'NM^2') return `${Math.round(value * SQ_MILES_PER_SQ_NAUTICAL).toLocaleString('en-US')} square miles`;
  return '';
}

/** Natural events from NASA EONET: storms, volcanoes, wildfires, icebergs, each kind biggest first. Planned burns are left out. */
export function readEvents(body, now) {
  return body.events.flatMap((e) => {
    const kind = KINDS[e.categories?.[0]?.id];
    const points = (e.geometry ?? []).filter((g) => g.type === 'Point').map((g) => ({ ...g, at: Date.parse(g.date) }));
    const last = points[points.length - 1];
    if (!kind || !last || !(now - last.at < FRESH_DAYS[kind] * DAY)) return [];
    if (kind === 'fire' && /prescribed|\brx\b/i.test(e.title)) return [];
    return [{ kind, title: e.title, size: measure(kind, last), value: last.magnitudeValue ?? 0, at: last.at, lon: last.coordinates[0], lat: last.coordinates[1], points }];
  }).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.value - a.value);
}

/** A place as people read it, such as "19° south, 170° west". */
export const position = ({ lat, lon }) => `${Math.round(Math.abs(lat))}° ${lat < 0 ? 'south' : 'north'}, ${Math.round(Math.abs(lon))}° ${lon < 0 ? 'west' : 'east'}`;

/** The UTC date of the newest whole-world satellite photo that is sure to be finished. */
export const photoDate = (now) => new Date(now - 30 * HOUR).toISOString().slice(0, 10);

/** Where a moving event was when the satellite passed over, around early afternoon there. */
export function whereOn(event, date) {
  const passed = Date.parse(`${date}T13:30:00Z`) - (event.lon / 15) * HOUR;
  const [lon, lat] = event.points.reduce((a, b) => (Math.abs(b.at - passed) < Math.abs(a.at - passed) ? b : a)).coordinates;
  return { lon, lat };
}

/** Address of a NASA satellite photo centered on a place. `tall` is degrees of latitude from top to bottom. */
export function photoUrl({ lat, lon }, tall, date) {
  const half = tall / 2;
  const wide = half * 1.5;
  const x = Math.min(180 - wide, Math.max(wide - 180, lon));
  const y = Math.min(90 - half, Math.max(half - 90, lat));
  const box = [y - half, x - wide, y + half, x + wide].map((n) => n.toFixed(2)).join(',');
  return `https://wvs.earthdata.nasa.gov/api/v1/snapshot?REQUEST=GetSnapshot&TIME=${date}&BBOX=${box}&CRS=EPSG:4326&LAYERS=VIIRS_NOAA20_CorrectedReflectance_TrueColor&FORMAT=image/jpeg&WIDTH=1200&HEIGHT=800`;
}

/** A line of [lon, lat] corners, placed on a 1200 by 800 photo from photoUrl. */
export const outlineOn = (corners, { lat, lon, tall }) => corners
  .map(([x, y]) => `${Math.round(600 + ((x - lon) / tall) * 800)},${Math.round(400 - ((y - lat) / tall) * 800)}`).join(' ');

/** Straight-line distance over the ground, in miles. */
export function milesBetween(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}
