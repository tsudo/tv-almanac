import test from 'node:test';
import assert from 'node:assert/strict';
import { compass, groundPoint, groundTrack, nextPass, nightRing, readOrbit, sunPoint } from '../src/lib/orbit.js';
import { planetsAt } from '../src/lib/planets.js';

const HERE = { lat: 34.75, lon: -92.29 };
// CelesTrak's record for the space station on 2026-12-22.
const RECORD = {
  EPOCH: '2026-12-22T16:08:05.106048', MEAN_MOTION: 15.49958205, ECCENTRICITY: 0.0006754, INCLINATION: 51.6323,
  RA_OF_ASC_NODE: 87.1955, ARG_OF_PERICENTER: 156.123, MEAN_ANOMALY: 204.0073, MEAN_MOTION_DOT: 6.196e-5,
};
const close = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} vs ${b}`);

test('passes match the list Heavens-Above published for Little Rock', () => {
  const orbit = readOrbit(RECORD);
  // Local start, highest point in degrees, end. Its list ends a pass at 10 degrees, as this does.
  const published = [
    ['2026-12-27T06:40:24-06:00', 22, '2026-12-27T06:45:44-06:00', 'northwest|north', 'east'],
    ['2026-12-29T06:39:49-06:00', 61, '2026-12-29T06:46:25-06:00', 'northwest', 'southeast|east'],
  ];
  let from = Date.parse('2026-12-22T22:00-06:00');
  for (const [start, height, end, came, went] of published) {
    const pass = nextPass(orbit, HERE, from);
    close(pass.start, Date.parse(start), 20_000, 'start');
    close(pass.end, Date.parse(end), 20_000, 'end');
    close(pass.height, height, 1.5, 'height');
    assert.match(compass(pass.from), new RegExp(came));
    assert.match(compass(pass.to), new RegExp(went));
    from = pass.end + 60_000;
  }
});

test('low passes are skipped unless asked for', () => {
  const pass = nextPass(readOrbit(RECORD), HERE, Date.parse('2026-12-22T22:00-06:00'), { minHeight: 10 });
  close(pass.start, Date.parse('2026-12-25T06:41:55-06:00'), 20_000, 'start');
});

test('the station stays inside its orbit and its height is right', () => {
  const orbit = readOrbit(RECORD);
  for (let t = orbit.epoch; t < orbit.epoch + 6 * 3600_000; t += 600_000) {
    const p = groundPoint(orbit, t);
    assert.ok(Math.abs(p.lat) <= 51.7 && Math.abs(p.lon) <= 180);
    assert.ok(p.miles > 250 && p.miles < 275, `${p.miles} miles`);
  }
});

test('the ground track breaks at the edge of the map', () => {
  const orbit = readOrbit(RECORD);
  const lines = groundTrack(orbit, orbit.epoch, orbit.epoch + 100 * 60_000);
  assert.ok(lines.length >= 2);
  for (const line of lines) for (let i = 1; i < line.length; i += 1) assert.ok(Math.abs(line[i][0] - line[i - 1][0]) < 180);
});

test('a bad orbit record is refused', () => {
  assert.throws(() => readOrbit({ ...RECORD, MEAN_MOTION: undefined }), TypeError);
  assert.throws(() => readOrbit({ ...RECORD, EPOCH: 'soon' }), TypeError);
  assert.throws(() => readOrbit(undefined), TypeError);
});

test('the sun is over the tropics where it should be, and night covers the far pole', () => {
  const solstice = sunPoint(Date.parse('2026-12-21T12:00Z'));
  close(solstice.lat, -23.44, 0.05, 'latitude');
  close(solstice.lon, -0.5, 1, 'longitude');
  assert.deepEqual(nightRing(Date.parse('2026-12-21T12:00Z')).slice(-2), [[180, 90], [-180, 90]]);
  assert.deepEqual(nightRing(Date.parse('2027-06-21T12:00Z')).slice(-2), [[180, -90], [-180, -90]]);
});

test('planets match JPL Horizons for Little Rock', () => {
  for (const [when, expected] of [
    ['2026-12-24T00:00Z', { Venus: [287.08, -45.02], Mars: [24.76, -40.77], Jupiter: [36.84, -33.62], Saturn: [165.56, 55.32] }],
    ['2027-06-27T03:00Z', { Venus: [325.4, -23.74], Mars: [253.5, 29.78], Jupiter: [276.71, 15.63], Saturn: [30.79, -42.35] }],
  ]) {
    for (const p of planetsAt(Date.parse(when), HERE)) {
      close(p.bearing, expected[p.name][0], 0.5, `${p.name} bearing`);
      close(p.height, expected[p.name][1], 0.5, `${p.name} height`);
    }
  }
});
