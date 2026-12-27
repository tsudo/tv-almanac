// When the radar's colors may be left out. Each source alone can stop it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentConditions, isDry } from '../src/lib/logic.js';
import { tilesAround } from '../src/lib/views.js';

const NOW = Date.parse('2026-12-27T10:30:00Z');
const MINUTE = 60_000;
const hour = (n, change = {}) => ({ startTime: new Date(NOW + (n - 0.5) * 60 * MINUTE).toISOString(), endTime: new Date(NOW + (n + 0.5) * 60 * MINUTE).toISOString(), shortForecast: 'Mostly Clear', probabilityOfPrecipitation: { value: 0 }, ...change });
const forecast = (...periods) => ({ body: { properties: { periods } }, at: NOW - MINUTE });
const quiet = { report: { skies: ['Clear'], seesRain: true, at: NOW - 20 * MINUTE }, hourly: forecast(hour(0), hour(1), hour(2, { shortForecast: 'Snow' })), alerts: { features: [] }, alertsFailed: false };

test('dry when the airport, the next hour and the alert list agree', () => {
  assert.equal(isDry(quiet, NOW), true);
  for (const text of ['Mostly Cloudy', 'Overcast', 'Fair and Breezy']) assert.equal(isDry({ ...quiet, report: { ...quiet.report, skies: [text] } }, NOW), true, text);
});

test('any one source is enough to keep the radar as it is', () => {
  const stops = {
    'light snow at the airport': { report: { ...quiet.report, skies: ['Light Snow'] } },
    'a report that is mostly dry words': { report: { ...quiet.report, skies: ['Cloudy with Light Snow'] } },
    'fog, which can hide drizzle': { report: { ...quiet.report, skies: ['Fog'] } },
    'an empty report': { report: { ...quiet.report, skies: [''] } },
    'snow in a newer report': { report: { ...quiet.report, skies: ['Light Snow', 'Clear'] } },
    'an airport that cannot tell': { report: { ...quiet.report, seesRain: false } },
    'an old report': { report: { ...quiet.report, at: NOW - 80 * MINUTE } },
    'no report': { report: null },
    'rain this hour': { hourly: forecast(hour(0, { shortForecast: 'Slight Chance Rain' }), hour(1)) },
    'a chance next hour': { hourly: forecast(hour(0), hour(1, { probabilityOfPrecipitation: { value: 20 } })) },
    'an unknown chance': { hourly: forecast(hour(0), hour(1, { probabilityOfPrecipitation: { value: null } })) },
    'a forecast that starts later': { hourly: forecast(hour(1), hour(2)) },
    'a forecast that ends too soon': { hourly: forecast(hour(0)) },
    'an old forecast': { hourly: { ...quiet.hourly, at: NOW - 60 * MINUTE } },
    'no forecast': { hourly: { body: null, at: 0 } },
    'any alert': { alerts: { features: [{ properties: { event: 'Wind Advisory' } }] } },
    'a failed alert check': { alertsFailed: true },
    'no alert check yet': { alerts: null },
  };
  for (const [name, change] of Object.entries(stops)) assert.equal(isDry({ ...quiet, ...change }, NOW), false, name);
});

test('a report without a temperature still counts for the sky', () => {
  const report = (minutes, value, textDescription, rawMessage = '') => ({ properties: { timestamp: new Date(NOW - minutes * MINUTE).toISOString(), temperature: { value }, textDescription, rawMessage } });
  const read = (...features) => currentConditions({ features }, NOW);
  const dry = (now) => isDry({ ...quiet, report: now }, NOW);
  assert.equal(dry(read(report(5, 1, 'Cloudy'), report(60, 1, 'Light Snow'))), true); // it has stopped
  assert.equal(dry(read(report(5, null, 'Light Snow'), report(60, 1, 'Cloudy'))), false);
  assert.equal(dry(read(report(5, null, 'Clear'), report(60, 1, 'Light Snow'))), false);
  assert.equal(dry(read(report(5, null, null), report(60, 1, 'Cloudy'))), false);
  for (const raw of ['KXXX 271053Z AUTO 10SM CLR RMK AO1', 'KXXX 271053Z AUTO 10SM CLR RMK AO2 PWINO']) assert.equal(dry(read(report(5, 1, 'Clear'), report(9, 1, 'Clear', raw))), false, raw);
  assert.equal(dry(read(report(5, 1, 'Clear', 'KXXX 271053Z AUTO 10SM CLR RMK AO2'))), true);
});

test('every tile the map can show is read', () => {
  const denver = { lat: 39.75, lon: -105 };
  assert.deepEqual(tilesAround(denver, 7, 100, 6), [{ x: 13, y: 24 }]);
  assert.deepEqual(tilesAround(denver, 7, 1040, 6), [{ x: 12, y: 23 }, { x: 12, y: 24 }, { x: 13, y: 23 }, { x: 13, y: 24 }]);
});
