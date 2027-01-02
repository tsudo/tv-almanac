// Checks on src/config. A failure names the entry to fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCENTS, BACKGROUNDS, COLORS } from '../src/config/colors.js';
import * as site from '../src/config/site.js';
import { findPlace } from '../src/lib/findplace.js';
import { iemFile } from '../src/lib/iem.js';
import { colorCss, policy } from '../src/lib/look.js';
import { linkZip, readPlace, zipQuery } from '../src/lib/place.js';

const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const NEEDED = 4.5; // the usual minimum for text

test('text is readable on every background in colors.js', () => {
  for (const b of BACKGROUNDS) {
    const c = { ...COLORS, ...b };
    for (const text of ['text', 'muted', 'accent', 'bad']) {
      for (const under of ['bg', 'panel']) {
        const got = contrast(c[text], c[under]);
        assert.ok(got >= NEEDED, `${b.id}: ${text} on ${under} is ${got.toFixed(1)}, needs ${NEEDED}`);
      }
    }
    assert.match(b.id, /^[a-z0-9-]+$/, `${b.id}: use lowercase letters and numbers`);
    assert.ok(colorCss().includes(`--panel:${b.panel}`), b.id);
  }
});

test('every accent is readable on every background', () => {
  for (const a of ACCENTS.slice(1)) {
    assert.match(a.id, /^[a-z0-9-]+$/, `${a.id}: use lowercase letters and numbers`);
    for (const b of BACKGROUNDS) for (const under of ['bg', 'panel']) {
      const got = contrast(a.accent, b[under]);
      assert.ok(got >= NEEDED, `${a.id} on ${b.id} ${under} is ${got.toFixed(1)}, needs ${NEEDED}`);
    }
    assert.ok(colorCss().includes(`[data-accent='${a.id}']{--accent:${a.accent}}`), a.id);
  }
  assert.equal(ACCENTS[0].accent, undefined, 'the first accent keeps the background’s own');
});

test('ids are used once, and addresses are https', () => {
  for (const name of ['NEWS', 'SPORTS', 'STATIONS', 'SCENES']) {
    const ids = site[name].map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length, `${name} has the same id twice`);
  }
  for (const x of [...site.NEWS, ...site.STATIONS]) for (const key of ['url', 'home']) assert.match(x[key] ?? '', /^https:\/\/\S+$/, `${x.id}: ${key} must start with https://`);
  for (const s of site.STATIONS) assert.doesNotMatch(new URL(s.url).pathname, /\.(pls|m3u8?)$/, `${s.id}: use the stream itself, not a playlist file`);
  for (const s of site.SCENES) assert.ok(Boolean(s.video) !== Boolean(s.channel), `${s.id}: set video or channel, not both`);
});

test('every news topic has an icon', () => {
  const icons = readFileSync(new URL('../src/components/WeatherIcons.astro', import.meta.url), 'utf8');
  for (const s of site.NEWS) assert.ok(icons.includes(`id="topic-${s.topic ?? 'news'}"`), `${s.id}: no icon for the topic ${s.topic}`);
});

test('every station icon is drawn in Icon.astro', () => {
  const icons = readFileSync(new URL('../src/components/Icon.astro', import.meta.url), 'utf8');
  for (const s of site.STATIONS) assert.match(icons, new RegExp(`\\b${s.icon}\\b`), `${s.id}: no icon named ${s.icon}`);
});

test('hours and places make sense', () => {
  for (const e of site.EDITIONS) assert.ok(e.from >= 0 && e.from < e.to && e.to <= 24, `EDITIONS ${e.from} to ${e.to}`);
  for (const zone of [...site.CITIES.map((c) => c.zone), site.HOME?.zone].filter(Boolean)) assert.doesNotThrow(() => new Intl.DateTimeFormat('en-US', { timeZone: zone }), zone);
  assert.ok(site.HOME === null || readPlace(JSON.stringify(site.HOME)), 'HOME is missing something. Its comment lists what it needs');
  assert.match(site.HOME_ZIP, /^(\d{5})?$/, 'HOME_ZIP is five digits, or empty');
});

test('radar times and storm watches are asked for anew every 5 minutes, not taken from an old copy', () => {
  const at = Date.parse('2027-01-02T00:35:00Z');
  assert.equal(iemFile('/a.json', at), iemFile('/a.json', at + 299_000));
  assert.notEqual(iemFile('/a.json', at), iemFile('/a.json', at + 300_000));
});

test('a new station is allowed to play without another edit', () => {
  const text = policy({ stations: [{ url: 'https://radio.test:8000/live' }], server: false });
  assert.match(text, /media-src https:\/\/radio\.test:8000;/);
  assert.match(text, /connect-src [^;]*data\.rcc-acis\.org/);
  assert.match(text, /img-src [^;]*mapservices\.weather\.noaa\.gov/, 'rain and temperature maps load as images');
  assert.match(policy({ stations: [], server: true }), /media-src 'none';/);
  // Radar and storm watches come from here. The old address sends them on, which a browser refuses.
  for (const kind of ['img-src', 'connect-src']) assert.match(text, new RegExp(`${kind} [^;]*https://iem\\.weather\\.im[ ;]`));
  assert.doesNotMatch(text, /mesonet\.agron/);
  assert.doesNotMatch(policy({ stations: [], server: true }), /rcc-acis/);
});

test('TradingView and ESPN are allowed only on a page that shows stocks or teams', () => {
  const rules = (more) => policy({ stations: [], server: false, ...more });
  assert.doesNotMatch(rules({ stocks: [], sports: [] }), /tradingview|espn/i);
  assert.doesNotMatch(rules({}), /tradingview|espn/i);
  assert.match(rules({ stocks: [{}], sports: [] }), /frame-src [^;]*tradingview-widget\.com/);
  assert.doesNotMatch(rules({ stocks: [{}], sports: [] }), /espn/i);
  assert.match(rules({ stocks: [], sports: [{}] }), /connect-src [^;]*site\.api\.espn\.com/);
  assert.doesNotMatch(rules({ stocks: [], sports: [{}] }), /tradingview/i);
});

/* ---------- ZIP codes ---------- */

const POINT = { properties: {
  county: 'https://api.weather.gov/zones/county/COC031', forecastZone: 'https://api.weather.gov/zones/forecast/COZ040', timeZone: 'America/Denver',
  forecast: 'https://api.weather.gov/gridpoints/BOU/63,62/forecast', observationStations: 'https://api.weather.gov/gridpoints/BOU/63,62/stations',
  relativeLocation: { properties: { city: 'Denver', state: 'CO' } },
} };
const reading = (value, sky = 'Clear') => ({ features: [sky, 'Clear', sky].map((textDescription) => ({ properties: { temperature: { value }, textDescription } })) });
const web = (more = {}) => async (url) => {
  const replies = {
    '/zips/80.json': { 80202: [39.75, -105] },
    'https://api.weather.gov/points/39.75,-105': POINT,
    [POINT.properties.observationStations]: { features: ['AP123', 'KQQQ', 'KBJC', 'KBKF', 'KDEN'].map((stationIdentifier) => ({ properties: { stationIdentifier } })) },
    ...more,
  };
  if (url in replies) return replies[url];
  if (url.includes('/KQQQ/')) return reading(null);
  if (url.includes('/KBJC/')) return reading(4, ''); // leaves the sky out of most reports
  if (url.includes('/observations')) return reading(4);
  if (url.includes('rcc-acis') && url.includes('KDEN')) return { data: [['2026-12-23', '43']] };
  if (url.includes('rcc-acis')) return { data: [['2026-12-23', 'M']] };
  throw new Error(`HTTP 404 ${url}`);
};

test('a ZIP code becomes a place that can be saved, with the nearest stations that have data', async () => {
  const place = await findPlace('80202', web());
  assert.deepEqual([place.name, place.area, place.zone, place.station, place.climate, place.alertZones], ['Denver', 'Colorado', 'America/Denver', 'KBKF', 'KDEN', ['COC031', 'COZ040']]);
  assert.deepEqual(readPlace(JSON.stringify(place)), place);
});

test('a bad ZIP code, a missing one and a failed lookup each say what to do', async () => {
  console.warn = () => {};
  await assert.rejects(findPlace('802', web()), /five digits/);
  await assert.rejects(findPlace('80299', web()), /Try one next to it/);
  await assert.rejects(findPlace('10001', web()), /Could not load/);
  await assert.rejects(findPlace('00000', async () => { throw new Error('HTTP 404'); }), /not on the list/);
  await assert.rejects(findPlace('80202', web({ 'https://api.weather.gov/points/39.75,-105': {} })), /did not answer/);
});

test('a ZIP link is read with or without settings, and a fixed place ignores it', () => {
  assert.equal(linkZip('?zip=02134', null), '02134');
  assert.equal(linkZip('?s=1&time=12&zip=80202', null), '80202');
  assert.equal(linkZip('?s=1', null), '');
  assert.equal(linkZip('?zip=80202', { name: 'Denver' }), '');
  assert.equal(linkZip(zipQuery('02134'), null), '02134');
  assert.equal(zipQuery('1&s=1'), '?zip=1%26s%3D1');
});

test('a damaged saved place is ignored, and a new HOME_ZIP replaces the old one', async () => {
  const place = { ...await findPlace('80202', web()), home: true };
  assert.equal(readPlace('{'), null);
  assert.equal(readPlace('{"name":"x"}'), null);
  assert.equal(readPlace(null), null);
  assert.ok(readPlace(JSON.stringify(place), '80202'));
  assert.equal(readPlace(JSON.stringify(place), '10001'), null);
  assert.ok(readPlace(JSON.stringify({ ...place, home: undefined }), '10001')); // the visitor's own choice stays
});
