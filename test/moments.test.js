import test from 'node:test';
import assert from 'node:assert/strict';
import { hoursAhead, momentsAt } from '../src/lib/moments.js';
import { alternate, editionAt, remember, takeTurns } from '../src/lib/turns.js';

const MIN = 60_000;
const at = Date.parse('2026-12-23T17:00:00-06:00');
const hourly = (text, temp = 50) => ({ properties: { periods: Array.from({ length: 24 }, (_, i) => ({
  startTime: new Date(at + (i - 2) * 60 * MIN).toISOString(), endTime: new Date(at + (i - 1) * 60 * MIN).toISOString(), temperature: temp - i, shortForecast: text, probabilityOfPrecipitation: { value: 0 },
})) } });
const none = { pass: null, games: [], launches: [], sunset: at + 600 * MIN, hourly: hourly('Clear') };
const tools = {
  clock: (ms) => new Date(ms - 6 * 60 * MIN).toISOString().slice(11, 16),
  minuteOfDay: (ms) => { const d = new Date(ms - 6 * 60 * MIN); return d.getUTCHours() * 60 + d.getUTCMinutes(); },
  team: 'Hawks',
  sport: () => 'Baseball',
};
const titles = (now, facts) => momentsAt(now, { ...none, ...facts }, tools).map((m) => m.title);

test('nothing close means no moment, and missing data is not an error', () => {
  assert.deepEqual(titles(at, {}), []);
  assert.deepEqual(titles(at + 70 * MIN, { hourly: null }), []);
});

test('a station pass shows 20 minutes ahead until it ends, unless clouds are likely', () => {
  const pass = { start: at + 20 * MIN, end: at + 25 * MIN, from: 315, to: 135, height: 60 };
  assert.deepEqual(titles(at - 1, { pass }), []);
  assert.deepEqual(titles(at, { pass }), ['Space station in 20 min']);
  assert.deepEqual(titles(at + 22 * MIN, { pass }), ['Space station overhead now']);
  assert.deepEqual(titles(at + 25 * MIN, { pass }), []);
  assert.deepEqual(titles(at, { pass, hourly: hourly('Mostly Cloudy') }), []);
  assert.equal(momentsAt(at, { ...none, pass }, tools)[0].detail, 'Look northwest, high overhead');
});

test('games need a known time and drop off after they start', () => {
  const game = { sport: 'base', state: 'pre', timeKnown: true, start: at + 30 * MIN, place: 'vs', opponent: 'Butler', tv: 'SECN+' };
  assert.deepEqual(titles(at, { games: [game] }), ['Hawks vs Butler in 30 min']);
  assert.deepEqual(titles(at + 35 * MIN, { games: [game] }), ['Hawks vs Butler now']);
  assert.deepEqual(titles(at + 40 * MIN, { games: [game] }), []);
  assert.deepEqual(titles(at, { games: [{ ...game, timeKnown: false }, { ...game, state: 'post' }] }), []);
});

test('launches and sunset stop at their time', () => {
  const launches = [{ at: at + 10 * MIN, rocket: 'Falcon 9', place: 'Florida' }];
  assert.deepEqual(titles(at, { launches, sunset: at + 5 * MIN }), ['Falcon 9 launch in 10 min', 'Sunset in 5 min']);
  assert.deepEqual(titles(at + 10 * MIN, { launches, sunset: at + 5 * MIN }), []);
});

test('a freeze shows twice in the evening with the low and its hour', () => {
  const cold = { hourly: hourly('Clear', 45) };
  assert.deepEqual(titles(at + 60 * MIN, cold), ['Freezing tonight']);
  assert.deepEqual(titles(at + 95 * MIN, cold), []);
  assert.deepEqual(titles(at + 215 * MIN, cold), ['Freezing tonight']);
  assert.equal(momentsAt(at + 60 * MIN, { ...none, ...cold }, tools)[0].detail, 'Down to 29° around 07:00');
  assert.deepEqual(titles(at + 60 * MIN, { hourly: hourly('Clear', 80) }), []);
  assert.equal(hoursAhead(cold.hourly, at)[0].at, at);
});

test('without favorites, everything takes its turn in order', () => {
  let past = [];
  const seen = Array.from({ length: 6 }, () => {
    const [id] = takeTurns(['a', 'b', 'c'], [], past);
    past = remember(past, id);
    return id;
  });
  assert.deepEqual(seen, ['a', 'b', 'c', 'a', 'b', 'c']);
  assert.equal(past.length, 3);
});

test('favorites get every other turn, and nothing is left out', () => {
  let past = [];
  const seen = Array.from({ length: 8 }, () => {
    const [id] = takeTurns(['a', 'b', 'c', 'd', 'e', 'f'], ['b', 'e'], past);
    past = remember(past, id);
    return id;
  });
  assert.deepEqual(seen, ['b', 'a', 'e', 'c', 'b', 'd', 'e', 'f']);
  assert.deepEqual(takeTurns(['b'], ['b'], ['b']), ['b']);
});

test('editions cover their own hours only', () => {
  const EDITIONS = [{ from: 5, to: 10, slides: [], cards: ['history'] }, { from: 17, to: 24, slides: ['stars'], cards: [] }];
  assert.ok(editionAt(EDITIONS, 7).cards.includes('history'));
  assert.ok(editionAt(EDITIONS, 20).slides.includes('stars'));
  assert.equal(editionAt(EDITIONS, 13), null);
  assert.equal(editionAt(EDITIONS, 2), null);
});

test('charts and photos alternate, and one kind alone still shows', () => {
  const slides = [{ id: 'hours' }, { id: 'week' }, { id: 'moons' }, { id: 'disk', src: 'x' }, { id: 'sun', src: 'x' }];
  const walk = (list, n) => {
    let past = [];
    return Array.from({ length: n }, () => {
      const [id] = alternate(list, ['week'], past);
      past = remember(past, id);
      return id;
    });
  };
  assert.deepEqual(walk(slides, 6), ['week', 'disk', 'hours', 'sun', 'week', 'disk']);
  assert.deepEqual(walk(slides.slice(0, 3), 4), ['week', 'hours', 'week', 'moons']);
  assert.equal(alternate(slides, [], ['hours', 'gone']).length, 5);
});
