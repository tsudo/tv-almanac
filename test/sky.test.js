import test from 'node:test';
import assert from 'node:assert/strict';
import { moonPath, moonPhase, sunTimes } from '../src/lib/sky.js';

// Expected values: US Naval Observatory, aa.usno.navy.mil, for 34.75,-92.29.
const near = (ms, iso) => assert.ok(Math.abs(ms - Date.parse(iso)) <= 2 * 60_000, `${new Date(ms).toISOString()} vs ${iso}`);

test('sunrise and sunset match the Naval Observatory within two minutes', () => {
  for (const [date, rise, set] of [
    [[2026, 12, 22], '2026-12-22T07:13-06:00', '2026-12-22T17:03-06:00'],
    [[2027, 3, 20], '2027-03-20T07:13-05:00', '2027-03-20T19:21-05:00'],
    [[2027, 6, 21], '2027-06-21T05:56-05:00', '2027-06-21T20:26-05:00'],
    [[2027, 10, 1], '2027-10-01T07:04-05:00', '2027-10-01T18:53-05:00'],
  ]) {
    const sun = sunTimes(...date, 34.75, -92.29);
    near(sun.rise, rise);
    near(sun.set, set);
  }
});

test('moon phases match published full and new moons', () => {
  assert.equal(moonPhase(Date.parse('2026-12-23T19:28-06:00')).name, 'Full moon');
  assert.equal(moonPhase(Date.parse('2027-09-29T21:36-05:00')).name, 'New moon');
  const tonight = moonPhase(Date.parse('2026-12-22T12:00-06:00'));
  assert.deepEqual([tonight.name, tonight.lit], ['Waxing gibbous', 97]);
});

test('the lit side is right when waxing and left when waning', () => {
  assert.equal(moonPath(45, 10), 'M0 -10A10 10 0 0 1 0 10A7.07 10 0 0 0 0 -10Z');
  assert.equal(moonPath(135, 10), 'M0 -10A10 10 0 0 1 0 10A7.07 10 0 0 1 0 -10Z');
  assert.equal(moonPath(225, 10), 'M0 -10A10 10 0 0 0 0 10A7.07 10 0 0 0 0 -10Z');
  assert.equal(moonPath(315, 10), 'M0 -10A10 10 0 0 0 0 10A7.07 10 0 0 1 0 -10Z');
});
