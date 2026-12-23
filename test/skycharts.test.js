import test from 'node:test';
import assert from 'node:assert/strict';
import { ECLIPSES } from '../src/config/eclipses.js';
import { STARS } from '../src/config/stars.js';
import { moonAt, planetsAt, starAt } from '../src/lib/planets.js';
import { nextShowers } from '../src/lib/showers.js';
import { moonPhase, moonPhases, sunTimes } from '../src/lib/sky.js';

const HERE = { lat: 34.75, lon: -92.29 };
const MINUTE = 60_000;
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a} vs ${b}`);

test('moon phase times match the Naval Observatory within three minutes', () => {
  // aa.usno.navy.mil/api/moon/phases/year
  const list = moonPhases(Date.parse('2026-12-31T12:00Z'), 8);
  assert.deepEqual(list.slice(0, 4).map((p) => p.name), ['New moon', 'First quarter', 'Full moon', 'Last quarter']);
  near(list[0].at, Date.parse('2027-01-07T20:24Z'), 3 * MINUTE, 'new');
  near(list[1].at, Date.parse('2027-01-15T20:34Z'), 3 * MINUTE, 'first quarter');
  near(moonPhases(Date.parse('2026-12-23T12:00Z'), 1)[0].at, Date.parse('2026-12-24T01:28Z'), 3 * MINUTE, 'full');
});

test('stars and the Moon are where the Naval Observatory puts them', () => {
  // aa.usno.navy.mil/api/celnav for 2026-12-23 02:00 UTC
  const now = Date.parse('2026-12-23T02:00Z');
  const moon = moonAt(now, HERE);
  near(moon.height, 49.33, 0.6, 'moon height'); // 49.99 from Earth's center, less 0.66 for standing on the surface
  near(moon.bearing, 87.4, 0.8, 'moon bearing');
  const alpheratz = starAt(2.0969, 29.0904, now, HERE);
  near(alpheratz.height, 66.61, 0.1, 'Alpheratz height');
  near(alpheratz.bearing, 263.9, 0.2, 'Alpheratz bearing');
  const saturn = planetsAt(now, HERE).find((p) => p.name === 'Saturn');
  near(saturn.height, 50.92, 0.3, 'Saturn height');
  near(saturn.bearing, 214.55, 0.3, 'Saturn bearing');
});

test('Polaris stays put at the height of our latitude', () => {
  const polaris = STARS.find((s) => s[3] === 'Polaris');
  for (const h of [0, 6, 12, 18]) near(starAt(polaris[0], polaris[1], Date.UTC(2026, 11, 23, h), HERE).height, 34.75, 1, 'height');
});

test('twilight falls in order around sunrise and sunset', () => {
  const day = (height) => sunTimes(2027, 6, 21, HERE.lat, HERE.lon, height);
  const order = [day(-18).rise, day(-12).rise, day(-6).rise, day().rise, day().set, day(-6).set, day(-12).set, day(-18).set];
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  near(day(-6).rise, Date.parse('2027-06-21T05:27-05:00'), 2 * MINUTE, 'civil twilight'); // Naval Observatory
});

test('meteor showers peak when the International Meteor Organization says', () => {
  const list = nextShowers(Date.parse('2027-01-01T00:00Z'));
  const at = (name) => list.find((s) => s.name === name).at;
  assert.equal(list[0].name, 'Quadrantid');
  near(at('Lyrid'), Date.parse('2027-04-23T01:40Z'), 90 * MINUTE, 'Lyrid');
  near(at('Geminid'), Date.parse('2027-12-14T20:00Z'), 90 * MINUTE, 'Geminid');
  near(at('Ursid'), Date.parse('2027-12-23T04:00Z'), 90 * MINUTE, 'Ursid');
});

test('every listed eclipse has the Moon or Sun in the sky here, at the right phase', () => {
  const times = ECLIPSES.map((e) => Date.parse(e.at));
  assert.deepEqual([...times].sort((a, b) => a - b), times);
  for (const e of ECLIPSES) {
    const at = Date.parse(e.at);
    assert.ok(e.kind === 'lunar' ? Math.abs(moonPhase(at).angle - 180) < 2 : Math.min(moonPhase(at).angle, 360 - moonPhase(at).angle) < 2, `${e.at} phase`);
    // The Moon can rise up to two hours after the deepest point and still be in eclipse.
    assert.ok(moonAt(at, HERE).height > 0 || moonAt(at + 60 * MINUTE, HERE).height > 0, `${e.at} is below the horizon`);
  }
});
