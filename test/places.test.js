import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { EARTH_PICTURES, HOLIDAY_PICTURES, NEW_YEAR_PICTURES, SPACE_PICTURES, WINTER_PICTURES } from '../src/config/pictures.js';
import { auroraKp, auroraText, outlineOn, position, solarStorm, describePass, hourlyPicture, milesBetween, peakKp, photoDate, photoUrl, pictureFor, planetsText, quakePlace, readEvents, readLaunches, readQuakes, seasonOf, skyAt, whereOn } from '../src/lib/places.js';
import { loadStation } from '../src/worker/space.js';

const NOW = Date.parse('2026-12-23T04:00:00Z');

test('every listed picture has a file and a credit', () => {
  for (const p of [...SPACE_PICTURES, ...EARTH_PICTURES, ...WINTER_PICTURES, ...HOLIDAY_PICTURES, ...NEW_YEAR_PICTURES]) {
    assert.ok(existsSync(new URL(`../public/pictures/${p.id}.jpg`, import.meta.url)), p.id);
    assert.ok(p.title && p.text && p.credit, p.id);
  }
  assert.ok(existsSync(new URL('../public/pictures/world.jpg', import.meta.url)));
});

test('seasonal photos are small enough, change each hour and keep to their dates', () => {
  for (const p of [...WINTER_PICTURES, ...HOLIDAY_PICTURES, ...NEW_YEAR_PICTURES]) assert.ok(statSync(new URL(`../public/pictures/${p.id}.jpg`, import.meta.url)).size < 450_000, p.id);
  const day = Array.from({ length: WINTER_PICTURES.length }, (_, i) => hourlyPicture(WINTER_PICTURES, NOW + i * 3600_000).id);
  assert.equal(new Set(day).size, WINTER_PICTURES.length);
  const on = (m, d) => Object.values(seasonOf([2026, m, d]));
  assert.deepEqual([on(11, 30), on(12, 1), on(12, 25), on(12, 26), on(1, 2), on(1, 3), on(2, 28), on(3, 1)], [[false, false, false], [true, true, false], [true, true, false], [true, false, true], [true, false, true], [true, false, false], [true, false, false], [false, false, false]]);
});

test('the daily picture changes each day and wraps around', () => {
  const list = ['a', 'b', 'c'];
  const days = [22, 23, 24, 25].map((d) => pictureFor(list, [2026, 12, d]));
  assert.equal(new Set(days.slice(0, 3)).size, 3);
  assert.equal(days[0], days[3]);
});

test('earthquake places read in miles and words', () => {
  assert.equal(quakePlace('120 km S of Akureyri, Iceland'), '75 miles south of Akureyri, Iceland');
  assert.equal(quakePlace('2 km WNW of Agrón, Spain'), '1 mile west-northwest of Agrón, Spain');
  assert.equal(quakePlace('229 km SE of Hihifo, Tonga'), '142 miles southeast of Hihifo, Tonga');
  assert.equal(quakePlace('Carlsberg Ridge'), 'Carlsberg Ridge');
});

test('quakes are sorted by strength and other shaking is left out', () => {
  const f = (mag, type = 'earthquake') => ({ properties: { mag, type, place: 'Carlsberg Ridge', time: NOW }, geometry: { coordinates: [67, -1, 10] } });
  assert.deepEqual(readQuakes({ features: [f(4.6), f(5.4), f(6, 'explosion'), f(null)] }).map((q) => q.mag), [5.4, 4.6]);
  assert.throws(() => readQuakes({}), TypeError);
});

test('events keep fresh storms, fires and ice, and drop planned burns and old reports', () => {
  const e = (id, title, date, extra = {}) => ({ title, categories: [{ id }], geometry: [{ type: 'Point', date, coordinates: [-148, -11.6], ...extra }] });
  const events = readEvents({ events: [
    e('seaLakeIce', 'Iceberg A81', '2026-12-18T00:00:00Z', { magnitudeValue: 700, magnitudeUnit: 'NM^2' }),
    e('wildfires', 'Prescribed Fire Rx Newton 0510', '2026-12-22T00:00:00Z'),
    e('wildfires', 'Wildfire Oak', '2026-12-21T00:00:00Z', { magnitudeValue: 2100, magnitudeUnit: 'acres' }),
    e('severeStorms', 'Tropical Cyclone 08P', '2026-12-22T18:00:00Z', { magnitudeValue: 55, magnitudeUnit: 'kts' }),
    e('severeStorms', 'Old storm', '2026-12-12T18:00:00Z'),
    e('dustHaze', 'Dust', '2026-12-22T18:00:00Z'),
  ] }, NOW);
  assert.deepEqual(events.map((x) => [x.kind, x.size]), [['storm', '65 mph winds'], ['fire', '2,100 acres'], ['ice', '927 square miles']]);
});

test('satellite photos use a finished day and stay on the map', () => {
  assert.equal(photoDate(NOW), '2026-12-21');
  const box = new URL(photoUrl({ lat: -12, lon: 179 }, 14, '2026-12-21')).searchParams.get('BBOX').split(',').map(Number);
  assert.deepEqual(box, [-19, 159, -5, 180]);
  // The northwest corner of the state, 36.5 north and 94.62 west.
  assert.equal(outlineOn([[-94.62, 36.5]], { lat: 34.8, lon: -92.3, tall: 7 }).split(' ')[0], '335,206');
  const storm = { lon: 150, points: [{ at: Date.parse('2026-12-21T00:00Z'), coordinates: [150, -10] }, { at: Date.parse('2026-12-22T00:00Z'), coordinates: [145, -12] }] };
  assert.deepEqual(whereOn(storm, '2026-12-21'), { lon: 150, lat: -10 });
});

test('pass, sky, aurora and planet wording', () => {
  const text = describePass({ start: 0, end: 396_000, from: 319, to: 123, height: 61 });
  assert.equal(text, 'Look northwest for a bright star that doesn’t blink. It heads southeast, high overhead, for about 7 minutes.');
  const hourly = (shortForecast) => ({ properties: { periods: [{ startTime: '2026-12-29T06:00:00-06:00', endTime: '2026-12-29T07:00:00-06:00', shortForecast }] } });
  const at = Date.parse('2026-12-29T06:40:00-06:00');
  assert.match(skyAt(hourly('Mostly Cloudy'), at), /Clouds/);
  assert.match(skyAt(hourly('Mostly Clear'), at), /clear/);
  assert.match(skyAt(hourly('Partly Cloudy'), at), /some clouds/);
  assert.equal(skyAt(hourly('Mostly Clear'), at + 3600_000), '');
  assert.equal(skyAt(null, at), '');
  const kp = [['2026-12-22T00:00:00', 9], ['2026-12-23T03:00:00', 3], ['2026-12-23T21:00:00', '4.33'], ['2026-12-25T00:00:00', 8]].map(([time_tag, v]) => ({ time_tag, kp: v }));
  assert.equal(peakKp(kp, NOW), 4.33);
  assert.equal(peakKp([], NOW), null);
  assert.match(auroraText(3, 8, 'Arkansas'), /needs about 8/);
  assert.match(auroraText(7, 8, 'Arkansas'), /short of Arkansas/);
  assert.match(auroraText(8, 8, 'Arkansas'), /Look north/);
  assert.equal(auroraText(3, null, 'Florida'), 'Not this far south (Kp 3)');
  assert.deepEqual([[34.75, -92.29], [25.8, -80.2], [47.6, -122.3]].map(([lat, lon]) => auroraKp({ lat, lon })), [8, null, 4]);
  assert.equal(planetsText([{ name: 'Mars', height: 4, bearing: 0 }, { name: 'Saturn', height: 55, bearing: 165 }]), 'Saturn south');
  assert.equal(planetsText([]), 'None in view');
});

test('distance over the ground', () => {
  assert.ok(Math.abs(milesBetween({ lat: 34.75, lon: -92.29 }, { lat: 51.5, lon: -0.13 }) - 4490) < 60);
});

test('launches keep firm, future times and plain place names', () => {
  const l = (name, net, location, precision = 1, status = 1) => ({ name, net, location, net_precision: { id: precision }, status: { id: status } });
  const reply = { results: [
    l('Falcon 9 Block 5 | Starlink', '2026-12-23T20:02:00Z', 'Vandenberg SFB, CA, USA'),
    l('Soyuz 2.1b | Kosmos', '2026-12-23T21:00:00Z', 'Plesetsk Cosmodrome, Russian Federation', 5),
    l('Electron | LOXSAT', '2026-12-23T04:45:00Z', 'Rocket Lab Launch Complex 1, Mahia Peninsula, New Zealand'),
    l('Old | One', '2026-12-22T04:45:00Z', 'Somewhere'),
    l('Held | One', '2026-12-24T04:45:00Z', 'Somewhere', 1, 5),
  ] };
  const got = readLaunches(reply, NOW);
  assert.deepEqual(got.map((x) => [x.rocket, x.place]), [['Electron', 'New Zealand'], ['Falcon 9', 'California']]);
  assert.throws(() => readLaunches({}, NOW), TypeError);
});

test('the station route refuses a bad reply', async () => {
  assert.equal(await loadStation(async () => Response.json([])), null);
  assert.equal(await loadStation(async () => new Response('no', { status: 503 })), null);
});

test('solar storm names follow the NOAA scale', () => {
  assert.equal(solarStorm(4.33), 'No solar storm is forecast');
  assert.equal(solarStorm(5), 'A minor solar storm is forecast');
  assert.equal(solarStorm(9), 'An extreme solar storm is forecast');
});

test('positions read as directions', () => {
  assert.equal(position({ lat: -19.2, lon: -170.4 }), '19° south, 170° west');
});
