import test from 'node:test';
import assert from 'node:assert/strict';
import { adviceFor, dayFact } from '../src/lib/advice.js';
import { nightLook } from '../src/lib/night.js';
import { difference } from '../src/lib/zones.js';
import { CHRISTMAS } from '../src/config/christmas.js';
import { WORDS } from '../src/config/words.js';
import { readHistory, turnOf, wordOn } from '../src/lib/daily.js';
import { SPORTS, STOCKS } from '../src/config/site.js';
import { GROUPS, isLink, readSettings, SETTINGS, writeSettings } from '../src/lib/settings.js';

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

test('stocks and teams have a switch only where the page shows them', () => {
  const asked = readSettings('s=1&stocks=on&sports=on');
  assert.equal(asked.stocks, STOCKS.length ? 'on' : undefined, 'an old link must not bring the ticker back');
  assert.equal(asked.sports, SPORTS.length ? 'on' : undefined, 'an old link must not bring the games back');
  const words = GROUPS.map((g) => [g.name, ...g.settings.map((s) => `${s.label} ${s.note ?? ''}`)]).flat().join('\n');
  assert.equal(/ticker/i.test(words), STOCKS.length > 0);
  assert.equal(/game/i.test(words), SPORTS.length > 0);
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

test('every Christmas item is labeled, listed once, and short enough for the card', () => {
  assert.equal(new Set(CHRISTMAS.map(([, name]) => name)).size, CHRISTMAS.length);
  for (const [kind, name, text, extra] of CHRISTMAS) {
    assert.ok(['fact', 'lore'].includes(kind), name);
    assert.ok(name.length <= 26 && text.length <= 150 && extra === undefined, `${name}: ${text.length}`);
    if (kind === 'lore') assert.match(text, /\b(said|says|tale|legend)\b/, name); // a story never reads as fact
  }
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

test('the day line names the wet hours', () => {
  assert.equal(say(() => ({})), 'Mild, dry');
  assert.equal(say((i) => (i >= 15 && i < 24 ? rain(60) : {})), 'Rain likely after 15:00');
  assert.equal(say((i) => (i < 9 ? rain(60) : {})), 'Rain likely until 09:00');
  assert.equal(say((i) => (i === 12 ? rain(80, 'Thunderstorms') : {})), 'Rain and storms 12:00 to 13:00');
  assert.equal(say(() => rain(40)), 'Mild, chance of rain');
  assert.equal(say(() => ({ temperature: 55, ...rain(25, 'Chance Snow') })), 'Cool, chance of snow or ice');
});

test('the day line covers cold, ice, heat and wind, and stays short', () => {
  assert.equal(say(() => ({ temperature: 55 })), 'Cool, dry');
  assert.equal(say(() => ({ temperature: 28, windSpeed: '15 to 25 mph' })), 'Below freezing all day, windy');
  assert.equal(say((i) => ({ temperature: i < 16 ? 58 : 45 })), 'Cold after 16:00, dry');
  assert.equal(say(() => ({ temperature: 30, ...rain(30, 'Light Snow') })), 'Snow or ice possible all day');
  assert.equal(say(() => ({ temperature: 97 })), 'Hot, up to 97°, dry');
  assert.equal(say((i) => ({ temperature: i > 10 && i < 16 ? 60 : 40 })), 'Cold early and late, dry');
  assert.equal(say((i) => ({ temperature: i > 12 ? 84 : 58 })), 'Cool, then warm, dry');
});

test('from 20:00 the line is about tomorrow, and rain after bedtime is left out', () => {
  assert.equal(say((i) => (i >= 24 ? { temperature: 45 } : {}), 20), 'Tomorrow: cold all day, dry');
  assert.equal(say((i) => (i === 23 ? rain(90) : {})), 'Mild, dry');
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

test('the day line splits into a label and a value', () => {
  assert.deepEqual(dayFact('Cold until 10:00, dry'), ['Today', 'Cold until 10:00, dry']);
  assert.deepEqual(dayFact('Tomorrow: cold all day, dry'), ['Tomorrow', 'Cold all day, dry']);
  assert.equal(dayFact(''), null);
});
