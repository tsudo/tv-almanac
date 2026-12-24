import test from 'node:test';
import assert from 'node:assert/strict';
import { midnight, nextHolidays } from '../src/lib/holidays.js';
import { crossings, moonAt, solarSystem, sunAt } from '../src/lib/planets.js';

const HERE = { lat: 34.75, lon: -92.29 };
const ZONE = 'America/Chicago';
const MINUTE = 60_000;
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a} vs ${b}`);

test('the Sun and Moon rise and set when the Naval Observatory says', () => {
  // aa.usno.navy.mil/api/rstt/oneday for 2026-12-23
  const at = (time) => Date.parse(`2026-12-23T${time}-06:00`);
  const from = midnight([2026, 12, 23], ZONE);
  assert.equal(from, at('00:00'));
  const day = (body) => crossings((t) => body(t, HERE).height, from, from + 1440 * MINUTE, -0.833);
  const [sun, moon] = [day(sunAt), day(moonAt)];
  near(sun.up, at('07:14'), 2 * MINUTE, 'sunrise');
  near(sun.down, at('17:03'), 2 * MINUTE, 'sunset');
  near(moon.down, at('06:59'), 4 * MINUTE, 'moonset');
  near(moon.up, at('16:38'), 4 * MINUTE, 'moonrise');
  near(sunAt(at('12:08'), HERE).bearing, 180, 0.5, 'due south at noon');
});

test('planets are where NASA JPL puts them', () => {
  // ssd.jpl.nasa.gov/api/horizons.api, positions from the Sun at 2026-12-23 18:00
  const jpl = { Mercury: [-0.1150651, -0.4514744, -0.0263431], Venus: [-0.4425742, 0.5649916, 0.0333010], Earth: [-0.0264542, 0.9832546, -0.0000635], Mars: [-0.9361189, 1.3472815, 0.0511872] };
  const all = solarSystem(Date.parse('2026-12-23T18:00Z'));
  assert.deepEqual(all.map((p) => p.name), ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn']);
  for (const [name, spot] of Object.entries(jpl)) {
    const p = all.find((x) => x.name === name);
    near(p.long, ((Math.atan2(spot[1], spot[0]) * 180) / Math.PI + 360) % 360, 0.1, name);
    near(p.fromEarth, Math.hypot(...spot.map((v, i) => v - jpl.Earth[i])), 0.002, `${name} distance`);
  }
});

test('holidays that move land on the right dates', () => {
  const list = nextHolidays([2026, 12, 23], ZONE, 40);
  const on = (name) => list.find((h) => h.name === name).date.join('-');
  assert.deepEqual(list.slice(0, 2).map((h) => [h.name, h.days]), [['Christmas', 2], ['New Year’s Day', 9]]);
  assert.deepEqual(['Martin Luther King Jr. Day', 'Presidents’ Day', 'Clocks go forward', 'Easter', 'Mother’s Day', 'Memorial Day', 'Father’s Day', 'Labor Day', 'Clocks go back', 'Thanksgiving'].map(on),
    ['2027-1-18', '2027-2-15', '2027-3-14', '2027-3-28', '2027-5-9', '2027-5-31', '2027-6-20', '2027-9-6', '2027-11-7', '2027-11-25']);
  assert.equal(nextHolidays([2028, 4, 1], ZONE, 1)[0].date.join('-'), '2028-4-16'); // Easter
  assert.equal(nextHolidays([2026, 12, 25], ZONE, 1)[0].days, 0);
  assert.ok(!nextHolidays([2026, 12, 23], 'America/Phoenix', 40).some((h) => h.name.startsWith('Clocks')));
});

test('a day starts at midnight on both sides of a clock change', () => {
  const hours = (a, b) => (midnight(b, ZONE) - midnight(a, ZONE)) / 3600_000;
  assert.equal(hours([2027, 3, 14], [2027, 3, 15]), 23);
  assert.equal(hours([2027, 11, 7], [2027, 11, 8]), 25);
});
