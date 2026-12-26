import test from 'node:test';
import assert from 'node:assert/strict';
import { monthGrid, pickGames, seasonAt, yearProgress } from '../src/lib/almanac.js';
import { loadClimate, loadRain } from '../src/worker/climate.js';
import { loadGames, parseSchedule } from '../src/worker/games.js';

const near = (actual, iso, minutes) => assert.ok(Math.abs(actual - Date.parse(iso)) < minutes * 60_000, `${new Date(actual).toISOString()} vs ${iso}`);

test('season boundaries match published equinox and solstice times', () => {
  const winter = seasonAt(Date.parse('2026-12-23T00:00:00Z'));
  assert.deepEqual([winter.name, winter.next.marker], ['Winter', 'Spring equinox']);
  near(winter.start, '2026-12-21T20:50:00Z', 20);
  near(winter.end, '2027-03-20T20:25:00Z', 20);
  const spring = seasonAt(Date.parse('2024-05-01T00:00:00Z'));
  near(spring.start, '2024-03-20T03:06:00Z', 20);
  near(spring.end, '2024-06-20T20:51:00Z', 20);
});

test('year progress and month grid handle leap years and year end', () => {
  assert.deepEqual(yearProgress(2026, 12, 22), { dayOfYear: 356, total: 365, left: 9, percent: 97 });
  assert.deepEqual(yearProgress(2028, 12, 31), { dayOfYear: 366, total: 366, left: 0, percent: 100 });
  assert.equal(monthGrid(2028, 2).filter(Boolean).length, 29);
  assert.equal(monthGrid(2026, 12).indexOf(1), 2); // a Tuesday
});

const NOW = Date.parse('2026-12-22T18:00:00Z');
const game = (sport, date, state = 'pre', result = null) => ({ sport, start: Date.parse(date), state, result });

test('the next game of every sport is kept, then the soonest of the rest', () => {
  const games = [
    game('mbb', '2026-12-19T23:30:00Z', 'post', { won: false, score: '70-80' }),
    ...['23', '27', '29', '30'].map((d) => game('mbb', `2026-12-${d}T01:00:00Z`)),
    game('base', '2027-02-19T21:00:00Z'), game('base', '2027-02-20T20:00:00Z'),
    game('wbb', '2026-12-22T01:00:00Z'), // over long ago, but never marked finished
  ];
  const { next, last } = pickGames(games, NOW, 4);
  assert.deepEqual(next.map((g) => new Date(g.start).toISOString().slice(0, 10)), ['2026-12-23', '2026-12-27', '2026-12-29', '2027-02-19']);
  assert.equal(last.result.score, '70-80');
});

const SPORT = { id: 'mbb', team: '8' };
const event = (extra = {}, us = {}) => ({ date: '2026-12-23T00:00Z', competitions: [{
  timeValid: true, neutralSite: false, status: { type: { state: 'pre' } }, broadcasts: [{ media: { shortName: 'SECN' } }],
  competitors: [{ id: '8', homeAway: 'home', ...us }, { id: '2117', homeAway: 'away', team: { shortDisplayName: 'C Michigan' }, score: us.score && { displayValue: '60' } }],
  ...extra,
}] });

test('a schedule is cut down to the fields the card shows', () => {
  assert.deepEqual(parseSchedule({ events: [event(), { date: 'x' }] }, SPORT), [{
    sport: 'mbb', start: Date.parse('2026-12-23T00:00Z'), timeKnown: true, opponent: 'C Michigan', place: 'vs', tv: 'SECN', state: 'pre', result: null,
  }]);
  const [done] = parseSchedule({ events: [event({ status: { type: { state: 'post', completed: true } } }, { homeAway: 'away', winner: true, score: { displayValue: '71' } })] }, SPORT);
  assert.deepEqual([done.place, done.result], ['at', { won: true, score: '71-60' }]);
  const [canceled] = parseSchedule({ events: [event({ status: { type: { state: 'post', completed: false } } })] }, SPORT);
  assert.equal(canceled.result, null);
  assert.throws(() => parseSchedule({}, SPORT), TypeError);
});

test('one failed sport is named and the others still load', async () => {
  console.warn = () => {};
  const sports = [{ id: 'mbb', path: 'basketball/x', team: '8' }, { id: 'base', path: 'baseball/x', team: '58' }];
  const result = await loadGames(async (url) => (url.includes('baseball') ? new Response('', { status: 500 }) : Response.json({ events: [] })), sports);
  assert.deepEqual([result.ok, result.failed], [true, ['base']]);
  assert.equal((await loadGames(async () => new Response('', { status: 500 }), sports)).ok, false);
});

test('climate uses the Central date and refuses an incomplete reply', async () => {
  console.warn = () => {};
  const reply = (url) => Response.json(decodeURIComponent(url).includes('por')
    ? { smry: [[['72', '1988-12-22']], [['2', '1989-12-22']]] }
    : { data: [['2026-12-22', '51', '32']] });
  assert.deepEqual(await loadClimate(async (u) => reply(u), Date.parse('2026-12-23T03:00:00Z'), 'LITthr'), {
    ok: true, date: '2026-12-22', high: 51, low: 32, recordHigh: { temp: 72, year: 1988 }, recordLow: { temp: 2, year: 1989 }, rain: null, // no totals in this reply, and the rest still counts
  });
  assert.equal((await loadClimate(async () => Response.json({ data: [['2026-12-22', 'M', 'M']], smry: [] }), undefined, 'LITthr')).ok, false);
});

test('rain totals run through yesterday, and the month in progress is compared to date', async () => {
  console.warn = () => {};
  const asked = [];
  const months = Array.from({ length: 12 }, (_, i) => [`2026-${String(i + 1).padStart(2, '0')}`, i === 11 ? 'M' : i === 8 ? 'T' : '2.50', '4.00']);
  const reply = async (url) => {
    const params = JSON.parse(decodeURIComponent(url.split('params=')[1]));
    asked.push(params.sdate);
    return Response.json({ data: params.elems.length === 2 ? months : [['2026-12-23', '8.23', '3.85', '36.56', '49.19']] });
  };
  const rain = await loadRain(reply, Date.parse('2026-12-24T18:00:00Z'), 'LITthr');
  assert.deepEqual(asked, ['2026-01', '2026-12-23']);
  assert.deepEqual([rain.months[11], rain.months[8].total, rain.year], [{ month: '2026-12', total: 8.23, normal: 3.85 }, 0, { total: 36.56, normal: 49.19 }]);
  assert.equal(await loadRain(async () => Response.json({ data: [] }), Date.now(), 'X'), null);
  assert.equal(await loadRain(async () => new Response('', { status: 500 }), Date.now(), 'X'), null);
});
