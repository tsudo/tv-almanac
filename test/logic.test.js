import test from 'node:test';
import assert from 'node:assert/strict';
import { boundsOf, currentConditions, currentFacts, dailyForecast, dismissal, factTurns, forecastPeriods, hourSteps, lasting, skyIcon, sortAlerts, undismissed } from '../src/lib/logic.js';

const NOW = Date.parse('2026-04-01T20:00:00Z');
const alert = (event, extra = {}) => ({
  geometry: null,
  properties: { id: event, event, status: 'Actual', messageType: 'Alert', severity: 'Severe', areaDesc: 'Pulaski, AR', expires: '2026-04-01T20:30:00Z', ...extra },
});

test('only the three warnings take over the screen, tornado first', () => {
  const { storm, other } = sortAlerts({ features: [alert('Flash Flood Warning'), alert('Tornado Watch'), alert('Severe Thunderstorm Warning'), alert('Tornado Warning'), alert('Flood Warning')] }, NOW);
  assert.deepEqual(storm.map((a) => a.event), ['Tornado Warning', 'Severe Thunderstorm Warning', 'Flash Flood Warning']);
  assert.deepEqual(other.map((a) => a.event), ['Tornado Watch', 'Flood Warning']);
});

test('expired, canceled, test and replaced alerts are dropped', () => {
  const { storm } = sortAlerts({ features: [
    alert('Tornado Warning', { id: 'expired', expires: '2026-04-01T19:59:00Z' }),
    alert('Tornado Warning', { id: 'was-active' }),
    alert('Tornado Warning', { id: 'canceled', messageType: 'Cancel', references: [{ identifier: 'was-active' }] }),
    alert('Tornado Warning', { id: 'drill', status: 'Test' }),
    alert('Tornado Warning', { id: 'old' }),
    alert('Tornado Warning', { id: 'new', messageType: 'Update', references: [{ identifier: 'old' }] }),
  ] }, NOW);
  assert.deepEqual(storm.map((a) => a.id), ['new']);
});

test('the event end wins over the message expiry, and an unreadable time keeps the alert', () => {
  const { storm } = sortAlerts({ features: [
    alert('Tornado Warning', { id: 'a', ends: '2026-04-01T21:00:00Z', expires: '2026-04-01T19:00:00Z' }),
    alert('Tornado Warning', { id: 'b', ends: 'soon' }),
  ] }, NOW);
  assert.deepEqual(storm.map((a) => a.id).sort(), ['a', 'b']);
});

test('a bad alert reply throws and never reads as no alerts', () => {
  for (const bad of [null, {}, { features: 'x' }]) assert.throws(() => sortAlerts(bad, NOW), TypeError);
  assert.deepEqual(sortAlerts({ features: [] }, NOW), { storm: [], other: [] });
});

test('the red line names the worst kind of warning, and the one that lasts longest', () => {
  const w = (id, event, ends) => ({ id, event, ends });
  assert.equal(lasting([w('a', 'Severe', 10), w('b', 'Severe', 45)]).id, 'b');
  assert.equal(lasting([w('a', 'Tornado', 10), w('b', 'Severe', 45)]).id, 'a');
  assert.equal(lasting([w('a', 'Severe', 45), w('b', 'Severe', NaN)]).id, 'b');
  assert.equal(lasting([]), undefined);
});

test('a dismissed warning stays away through its updates, and comes back if the threat changes', () => {
  const read = (...features) => sortAlerts({ features }, NOW).storm;
  const warning = (id, action, number, extra = {}) => alert('Severe Thunderstorm Warning', { id, parameters: { VTEC: [`/O.${action}.KLZK.SV.W.${number}.260401T1900Z-260401T2030Z/`], tornadoDetection: ['POSSIBLE'], ...extra } });
  const first = read(warning('a', 'NEW', '0376'));
  assert.equal(undismissed(first, null, NOW).length, 1);
  const gone = dismissal(first, NOW);
  assert.deepEqual(undismissed(first, gone, NOW), []);
  assert.deepEqual(undismissed(read(warning('b', 'CON', '0376')), gone, NOW), []);
  assert.equal(undismissed(read(warning('b', 'CON', '0376', { thunderstormDamageThreat: ['DESTRUCTIVE'] })), gone, NOW).length, 1);
  assert.deepEqual(undismissed(read(warning('b', 'CON', '0376'), warning('c', 'NEW', '0377')), gone, NOW).map((a) => a.id), ['c']);
  assert.equal(undismissed(first, gone, NOW + 25 * 3600_000).length, 1);
  // Without a warning number, the message id is all there is.
  const plain = read(alert('Tornado Warning', { id: 'x' }));
  assert.deepEqual(undismissed(plain, dismissal(plain, NOW), NOW), []);
});

test('bounds cover Polygon and MultiPolygon', () => {
  const ring = [[-92.5, 34.5], [-92, 35], [-92.5, 34.5]];
  const want = [[-92.5, 34.5], [-92, 35]];
  assert.deepEqual(boundsOf({ type: 'Polygon', coordinates: [ring] }), want);
  assert.deepEqual(boundsOf({ type: 'MultiPolygon', coordinates: [[ring]] }), want);
  assert.equal(boundsOf(null), null);
});

test('readings take turns with a label, and missing ones get no turn', () => {
  const now = { temp: 37, feels: 29, text: 'Cloudy', wind: 'NW 12 mph', gust: 32, humidity: 60 };
  assert.deepEqual(currentFacts(now, { high: 48, low: 31 }, ''), [['Now', 'Cloudy'], ['Feels like', '29°'], ['Wind', 'NW 12 mph'], ['Gusts', '32 mph'], ['High and low', '48° / 31°'], ['Humidity', '60%']]);
  assert.deepEqual(currentFacts({ ...now, feels: null, wind: '', gust: null, humidity: null }, { low: 31 }, '18:53'), [['At 18:53', 'Cloudy'], ['Tonight’s low', '31°']]);
  assert.deepEqual(currentFacts({ temp: 0, feels: 0, text: '', wind: '', gust: null, humidity: null }, null, ''), []);
});

test('conditions skip readings with no temperature and refuse old ones', () => {
  const obs = (min, c) => ({ properties: { timestamp: new Date(NOW - min * 60_000).toISOString(), temperature: { value: c }, windSpeed: { value: 16.1 }, windDirection: { value: 200 }, textDescription: 'Cloudy' } });
  const out = currentConditions({ features: [obs(5, null), obs(10, 15)] }, NOW);
  assert.equal(out.temp, 59);
  assert.equal(out.wind, 'S 10 mph');
  assert.deepEqual([out.feels, out.gust, out.humidity], [null, null, null]);
  assert.equal(currentConditions({ features: [obs(150, 15)] }, NOW), null);
  assert.throws(() => currentConditions({}, NOW), TypeError);
});

const period = (startTime, endTime, isDaytime, temperature, shortForecast, rain) => ({ startTime, endTime, isDaytime, temperature, shortForecast, probabilityOfPrecipitation: { value: rain } });

test('forecast drops finished periods, and days pair with the night after them', () => {
  const periods = forecastPeriods({ properties: { periods: [
    period('2026-04-01T06:00:00Z', '2026-04-01T19:00:00Z', true, 70, 'Sunny', null),
    period('2026-04-01T19:00:00Z', '2026-04-02T11:00:00Z', false, 50, 'Clear', null),
    period('2026-04-02T11:00:00Z', '2026-04-02T23:00:00Z', true, 72, 'Mostly Sunny', 10),
    period('2026-04-02T23:00:00Z', '2026-04-03T11:00:00Z', false, 48, 'Showers And Thunderstorms', 80),
    period('2026-04-03T11:00:00Z', '2026-04-03T23:00:00Z', true, 66, 'Sunny', 0),
  ] } }, NOW);
  assert.deepEqual(periods.map((p) => [p.temp, p.icon, p.rain]), [[50, 'moon', 0], [72, 'partly-day', 10], [48, 'storm', 80], [66, 'sun', 0]]);
  assert.deepEqual(dailyForecast(periods), [{ start: Date.parse('2026-04-02T11:00:00Z'), icon: 'storm', text: 'Mostly Sunny', high: 72, low: 48, rain: 80 }]);
  assert.throws(() => forecastPeriods({}, NOW), TypeError);
});

test('weather wording maps to a symbol, worst weather first', () => {
  for (const [text, day, want] of [
    ['Showers And Thunderstorms', false, 'storm'], ['Chance Rain And Snow', true, 'snow'], ['Light Rain and Fog/Mist', false, 'rain'],
    ['Patchy Fog then Sunny', true, 'fog'], ['Partly Cloudy', false, 'partly-night'], ['Mostly Cloudy', true, 'cloud'],
    ['Mostly Clear', false, 'partly-night'], ['Clear', false, 'moon'], ['Sunny', true, 'sun'],
  ]) assert.equal(skyIcon(text, day), want, text);
});

test('a wet night gives the day its picture, and hours go in steps with the highest chance of rain', () => {
  const half = (day, rain, icon) => ({ start: 0, day, rain, icon, text: '', temp: 50 });
  assert.equal(dailyForecast([half(true, 10, 'sun'), half(false, 87, 'storm')])[0].icon, 'storm');
  assert.equal(dailyForecast([half(true, 10, 'sun'), half(false, 40, 'rain')])[0].icon, 'sun');
  const hours = [0, 5, 60, 10, 0, 20, 0, 0].map((rain, start) => ({ start, rain }));
  assert.deepEqual(hourSteps(hours), [{ start: 1, rain: 60 }, { start: 4, rain: 20 }, { start: 7, rain: 0 }]);
  assert.deepEqual(hourSteps([]), []);
});

test('alerts and the day line take turns with the readings', () => {
  const readings = [['Now', 'Cloudy'], ['Wind', 'N 5 mph']];
  const day = ['Today', 'Cold all day'];
  const none = [['Alerts', 'None']];
  const two = [['Alert', 'Flood Watch', 'alert'], ['Alert', 'Wind Advisory', 'alert']];
  const values = (parts) => factTurns({ readings, day, alerts: none, urgent: false, zen: false, ...parts }).map((f) => f[1]);
  assert.deepEqual(values({}), ['Cloudy', 'Cold all day', 'N 5 mph', 'None']);
  assert.deepEqual(values({ alerts: two, urgent: true }), ['Flood Watch', 'Cloudy', 'Wind Advisory', 'Cold all day', 'Flood Watch', 'N 5 mph']);
  assert.deepEqual(values({ alerts: two, urgent: true, readings: [], day: null }), ['Flood Watch', 'Wind Advisory']);
  assert.deepEqual(values({ zen: true }), ['Cold all day']);
  assert.deepEqual(values({ zen: true, day: null }), ['Cloudy']);
  assert.deepEqual(values({ zen: true, alerts: two, urgent: true }), ['Flood Watch', 'Wind Advisory']);
  assert.deepEqual(values({ readings: [], day: null, alerts: [] }), []);
});
