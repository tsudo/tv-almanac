import test from 'node:test';
import assert from 'node:assert/strict';
import { adviceFor } from '../src/lib/advice.js';
import { nightLook } from '../src/lib/night.js';
import { difference } from '../src/lib/zones.js';
import { WORDS } from '../src/config/words.js';
import { readHistory, turnOf, wordOn } from '../src/lib/daily.js';
import { isLink, readSettings, SETTINGS, writeSettings } from '../src/lib/settings.js';

test('settings survive a trip through a link', () => {
  const values = { ...readSettings(''), time: '12', advice: 'off', night: 'dim' };
  const link = writeSettings(values);
  assert.equal(link, 's=1&time=12&night=dim&advice=off');
  assert.deepEqual(readSettings(link), values);
  assert.equal(isLink(link), true);
});

test('bad or missing settings become the defaults', () => {
  const defaults = Object.fromEntries(SETTINGS.map((s) => [s.id, s.choices[0][0]]));
  assert.deepEqual(readSettings(null), defaults);
  assert.deepEqual(readSettings('s=1&time=99&advice=<b>&alerts=off'), defaults);
  assert.equal(isLink('?utm=1'), false);
});

test('time differences follow each place\'s own daylight saving dates', () => {
  const home = 'America/Chicago';
  const winter = Date.parse('2026-12-23T06:00:00Z');
  assert.equal(difference('America/Los_Angeles', home, winter), '2 h behind');
  assert.equal(difference('Europe/London', home, winter), '6 h ahead');
  assert.equal(difference('Australia/Sydney', home, winter), '17 h ahead');
  assert.equal(difference('Australia/Sydney', home, Date.parse('2026-07-01T06:00:00Z')), '15 h ahead');
  assert.equal(difference('Asia/Kolkata', home, winter), '11.5 h ahead');
  assert.equal(difference(home, home, winter), 'same time');
});

test('a saved Zen setting from before the full-screen clock becomes the clock', () => {
  assert.equal(readSettings('s=1&zen=on').zen, 'clock');
  assert.equal(readSettings('s=1&zen=off').zen, 'off');
  assert.equal(readSettings('s=1&zen=scene').zen, 'scene');
});

test('history leaves out grim events and picture notes', () => {
  const event = (year, text) => ({ year, text });
  const list = readHistory({ selected: [
    event(2015, 'A suicide attack killed 33 people.'),
    event(1968, 'The first games of the Special Olympics (athletes pictured), for athletes, were held.'),
    event(1892, 'The first Diesel engine was described by an executive.'),
    event(-44, 'Cicero gave a speech.'),
  ] });
  assert.deepEqual(list, [
    { year: '1968', text: 'The first games of the Special Olympics, for athletes, were held.' },
    { year: '1892', text: 'The first Diesel engine was described by an executive.' },
    { year: '44 BC', text: 'Cicero gave a speech.' },
  ]);
  assert.throws(() => readHistory({}), TypeError);
  assert.deepEqual(turnOf(['a', 'b', 'c'], 2, 2), ['c', 'a']);
  assert.deepEqual(turnOf(['a'], 0, 4), ['a']);
});

test('each day has one word, and the list goes around', () => {
  assert.equal(wordOn(['a', 'b', 'c'], 0), 'a');
  assert.equal(wordOn(['a', 'b', 'c'], 4), 'b');
  assert.equal(wordOn(['a', 'b', 'c'], -1), 'c');
});

test('every word is complete, listed once, and short enough for the card', () => {
  assert.equal(new Set(WORDS.map((w) => w[0])).size, WORDS.length);
  for (const [word, kind, meaning, example, extra] of WORDS) {
    assert.ok(['noun', 'verb', 'adjective'].includes(kind), word);
    assert.ok(meaning.length <= 110 && example.length <= 90 && extra === undefined, word);
  }
});

// Times are UTC here, with matching tools, so the test does not depend on the computer's time zone.
const tools = { hourOf: (t) => new Date(t).getUTCHours(), dayOf: (t) => new Date(t).toISOString().slice(0, 10), clock: (t) => new Date(t).toISOString().slice(11, 16) };
const START = Date.parse('2026-12-22T00:00:00Z');
const HOUR = 3600_000;
const forecast = (at) => ({ properties: { periods: Array.from({ length: 48 }, (_, i) => ({
  startTime: new Date(START + i * HOUR).toISOString(), endTime: new Date(START + (i + 1) * HOUR).toISOString(),
  temperature: 70, probabilityOfPrecipitation: { value: 0 }, shortForecast: 'Sunny', windSpeed: '5 mph', ...at(i),
})) } });
const say = (at, hour = 7) => adviceFor(forecast(at), START + hour * HOUR, tools);
const rain = (value, shortForecast = 'Rain') => ({ probabilityOfPrecipitation: { value }, shortForecast });

test('advice names the hours that need an umbrella', () => {
  assert.equal(say(() => ({})), 'No coat or umbrella needed');
  assert.equal(say((i) => (i >= 15 && i < 24 ? rain(60) : {})), 'Umbrella after 15:00');
  assert.equal(say((i) => (i < 9 ? rain(60) : {})), 'Umbrella until 09:00');
  assert.equal(say((i) => (i === 12 ? rain(80, 'Thunderstorms') : {})), 'Umbrella 12:00 to 13:00, storms possible');
  assert.equal(say(() => rain(40)), 'No coat or umbrella needed');
});

test('advice covers cold, ice, heat and wind', () => {
  assert.equal(say(() => ({ temperature: 55 })), 'Light jacket');
  assert.equal(say(() => ({ temperature: 28, windSpeed: '15 to 25 mph' })), 'Heavy coat, windy');
  assert.equal(say((i) => ({ temperature: i < 16 ? 58 : 45 })), 'Coat after 16:00');
  assert.equal(say(() => ({ temperature: 30, ...rain(30, 'Light Snow') })), 'Snow or ice possible all day, heavy coat');
  assert.equal(say(() => ({ temperature: 97 })), 'Hot, up to 97°');
});

test('from 20:00 the advice is about tomorrow, and rain after bedtime is left out', () => {
  assert.equal(say((i) => (i >= 24 ? { temperature: 45 } : {}), 20), 'Tomorrow: coat');
  assert.equal(say((i) => (i === 23 ? rain(90) : {})), 'No coat or umbrella needed');
  assert.equal(adviceFor(null, START, tools), '');
});

test('the overnight clock waits for a quiet spell and leaves Zen alone', () => {
  const at = (more) => nightLook({ choice: 'clock', hour: 23, from: 22, to: 6, idle: 20, wait: 15, zen: false, ...more });
  assert.equal(at({}), 'clock');
  assert.equal(at({ idle: 5 }), 'dim');
  assert.equal(at({ zen: true }), 'dim');
  assert.equal(at({ choice: 'dim' }), 'dim');
  assert.equal(at({ choice: 'off' }), 'off');
  assert.equal(at({ hour: 6 }), 'off');
  assert.equal(at({ hour: 5 }), 'clock');
});
