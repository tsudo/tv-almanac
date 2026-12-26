import test from 'node:test';
import assert from 'node:assert/strict';
import { STOPS } from '../src/config/santa.js';
import { between, route, santaAt, santaYear } from '../src/lib/santa.js';

const HOME = { name: 'Little Rock', lat: 34.75, lon: -92.29, zone: 'America/Chicago' };
const stops = route(2026, HOME);
const at = (time) => santaAt(stops, Date.parse(time));

test('Santa reaches each place in the first hour of Christmas there', () => {
  assert.equal(stops.length, STOPS.length + 1);
  for (const s of stops) {
    const { zone } = [...STOPS, HOME].find((x) => x.name === s.name);
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: zone, dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(s.at);
    assert.match(local, /^2026-12-25, 00:/, s.name);
  }
  assert.ok(stops.every((s, i) => !i || s.at > stops[i - 1].at));
  assert.deepEqual([stops[0].name, stops[1].name, stops[stops.length - 1].name], ['Kiritimati, Kiribati', 'Apia, Samoa', 'Honolulu, Hawaii']);
});

test('he waits, flies and goes home', () => {
  assert.equal(at('2026-12-23T18:00:00Z').phase, 'waiting');
  const start = at('2026-12-24T09:30:00Z');
  assert.deepEqual([start.phase, start.done, start.to.name], ['flying', 0, 'Kiritimati, Kiribati']);
  const evening = at('2026-12-25T00:10:00Z'); // 18:10 in Arkansas
  assert.equal(evening.phase, 'flying');
  assert.ok(evening.where.lon > -40 && evening.where.lon < 15, String(evening.where.lon));
  const end = at('2026-12-25T10:30:00Z');
  assert.deepEqual([end.phase, end.done, end.to.name], ['flying', stops.length, 'the North Pole']);
  assert.equal(at('2026-12-25T12:00:00Z').phase, 'home');
});

test('a page set to one of his stops lists it once', () => {
  assert.equal(route(2026, { name: 'Chicago', lat: 41.88, lon: -87.63, zone: 'America/Chicago' }).filter((s) => s.name === 'Chicago').length, 1);
});

test('halfway across the date line stays near it', () => {
  const p = between({ lat: 0, lon: 170 }, { lat: 0, lon: -170 }, 0.5);
  assert.ok(Math.abs(Math.abs(p.lon) - 180) < 0.01 && Math.abs(p.lat) < 0.01);
});

test('the tracker shows from December 23 to 25', () => {
  assert.deepEqual([22, 23, 25, 26].map((d) => santaYear([2026, 12, d])), [null, 2026, 2026, null]);
  assert.equal(santaYear([2027, 1, 24]), null);
});
