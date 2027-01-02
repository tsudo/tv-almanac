import test from 'node:test';
import assert from 'node:assert/strict';
import { inside, nextMap, nextStep, readDiscussions, readOutlook, readWatches, riskAt, shareColored, tileAt, isNearby, turnTakers } from '../src/lib/views.js';

const NOW = Date.parse('2026-12-23T03:00:00Z');
const LITTLE_ROCK = [-92.29, 34.75];
const HOME = { west: -94.6, east: -89.7, south: 33, north: 36.5 };
const box = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const area = (LABEL, DN, coordinates, extra = {}) => ({
  geometry: { type: 'Polygon', coordinates },
  properties: { LABEL, DN, LABEL2: '', fill: '#fff', VALID_ISO: '2026-12-23T01:00:00Z', EXPIRE_ISO: '2026-12-23T12:00:00Z', ...extra },
});

test('a point in a hole is outside the shape', () => {
  const ring = { type: 'Polygon', coordinates: [box(-95, 33, -90, 37), box(-93, 34, -92, 35)] };
  assert.equal(inside(LITTLE_ROCK, ring), false);
  assert.equal(inside([-94, 36], ring), true);
  assert.equal(inside(LITTLE_ROCK, { type: 'GeometryCollection', geometries: [] }), false);
});

test('the area around a place is matched by large, small and distant shapes correctly', () => {
  assert.equal(isNearby({ type: 'Polygon', coordinates: [box(-110, 25, -80, 45)] }, HOME), true);
  assert.equal(isNearby({ type: 'Polygon', coordinates: [box(-92.35, 34.6, -92.3, 34.65)] }, HOME), true);
  assert.equal(isNearby({ type: 'Polygon', coordinates: [box(-85, 30, -80, 33)] }, HOME), false);
});

test('the highest risk over a point wins, and plain thunderstorms are not a severe risk', () => {
  const storms = area('TSTM', 2, [box(-100, 30, -85, 40)]);
  const quiet = readOutlook({ features: [storms] }, NOW, HOME);
  assert.equal(quiet.near, false);
  assert.equal(riskAt(LITTLE_ROCK, quiet.areas).severe, false);
  const { areas, near } = readOutlook({ features: [area('SLGT', 4, [box(-94, 33, -91, 36)]), storms] }, NOW, HOME);
  assert.equal(near, true);
  assert.equal(riskAt(LITTLE_ROCK, areas).label, 'Slight, 2 of 5');
});

test('chances read as percentages, and an intensity area never replaces the chance', () => {
  const { areas } = readOutlook({ features: [area('0.05', 5, [box(-94, 33, -91, 36)]), area('CIG1', 2, [box(-94, 33, -91, 36)])] }, NOW);
  assert.equal(riskAt(LITTLE_ROCK, areas).label, '5%');
  assert.equal(areas[0].outline, true);
});

test('a quiet outlook is empty, an expired one is dropped and a bad reply throws', () => {
  const empty = { ...area('', 0, []), geometry: { type: 'GeometryCollection', geometries: [] } };
  assert.deepEqual(readOutlook({ features: [empty] }, NOW).areas, []);
  assert.equal(readOutlook({ features: [empty] }, Date.parse('2026-12-24T00:00:00Z')), null);
  assert.throws(() => readOutlook({}, NOW), TypeError);
});

test('expired watches drop off, and a bad list throws', () => {
  const geometry = { type: 'MultiPolygon', coordinates: [[box(-94, 33, -91, 36)]] };
  const watches = readWatches({ features: [{ geometry, properties: { type: 'TOR', number: 734, expire: '2026-12-23T08:00:00Z' } }, { geometry, properties: { type: 'SVR', number: 1, expire: '2026-12-23T02:00:00Z' } }] }, NOW);
  const discussions = readDiscussions({ features: [{ geometry, properties: { concerning: 'SEVERE POTENTIAL...WATCH POSSIBLE', expire: '2026-12-23T04:00:00Z' } }] }, NOW);
  assert.deepEqual([...discussions, ...watches].map((w) => w.label), ['Severe potential', 'Tornado watch 734']);
  for (const read of [readWatches, readDiscussions]) {
    assert.deepEqual(read({ features: [] }, NOW), []);
    assert.throws(() => read({}, NOW), TypeError); // nothing readable is not the same as none
  }
});

test('a run of pictures finishes before radar comes back', () => {
  const all = { radar: true, maps: true, pictures: true };
  assert.equal(nextStep('picture', all, true), 'picture');
  assert.equal(nextStep('picture', all, false), 'radar');
  assert.equal(nextStep('picture', { ...all, pictures: false }, true), 'radar');
  assert.equal(nextStep('radar', all, true), 'map');
});

test('radar comes back between the other maps and the pictures', () => {
  const all = { radar: true, maps: true, pictures: true };
  const walk = (can, n) => Array.from({ length: n }, ((step) => () => (step = nextStep(step, can)))('radar'));
  assert.deepEqual(walk(all, 5), ['map', 'picture', 'radar', 'map', 'picture']);
  assert.deepEqual(walk({ ...all, pictures: false }, 3), ['map', 'radar', 'map']);
  assert.deepEqual(walk({ ...all, maps: false }, 3), ['picture', 'radar', 'picture']);
  assert.deepEqual(walk({ radar: false, maps: false, pictures: true }, 2), ['picture', 'picture']);
  assert.deepEqual(walk({ radar: true, maps: false, pictures: false }, 2), ['radar', 'radar']);
});

test('the other maps take turns', () => {
  assert.equal(nextMap(null, ['outlook', 'satellite']), 'outlook');
  assert.equal(nextMap('outlook', ['outlook', 'satellite']), 'satellite');
  assert.equal(nextMap('satellite', ['outlook', 'satellite']), 'outlook');
  assert.equal(nextMap('gone', ['outlook']), 'outlook');
});

test('the rain check reads the right part of the tile', () => {
  const { x, y, px, py } = tileAt({ lat: 34.75, lon: -92.29 }, 6);
  assert.deepEqual([x, y], [15, 25]);
  const data = new Uint8ClampedArray(256 * 256 * 4);
  assert.equal(shareColored(data, px, py, 55), 0);
  data[(py * 256 + px) * 4 + 3] = 255;
  assert.ok(shareColored(data, px, py, 55) > 0);
  data.fill(255);
  assert.equal(shareColored(data, px, py, 55), 1);
});

test('storm maps wait for Arkansas, and rain nearby keeps other maps off', () => {
  const ready = [
    { id: 'radar', storm: false, near: false },
    { id: 'national', storm: false, near: false },
    { id: 'outlook', storm: true, near: false },
    { id: 'tornado', storm: true, near: false },
    { id: 'watches', storm: true, near: true },
    { id: 'satellite', storm: false, near: false },
  ];
  assert.deepEqual(turnTakers(ready, false), ['national', 'outlook', 'watches', 'satellite']);
  assert.deepEqual(turnTakers(ready, true), ['national', 'watches']);
  const failed = [{ id: 'national', storm: false, near: false }, { id: 'watches', storm: true, near: false, failed: true }];
  assert.deepEqual(turnTakers(failed, false), ['national', 'watches']);
  assert.deepEqual(turnTakers(failed, true), ['national']);
});
