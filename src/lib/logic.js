// Pure logic with no page or network access, so every rule here has a test.

/** Warnings that take over the screen, most urgent first. */
export const STORM_EVENTS = ['Tornado Warning', 'Severe Thunderstorm Warning', 'Flash Flood Warning'];

const SEVERITY = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];

const endOf = (p) => Date.parse(p.ends ?? p.expires);

// Tags that say a warning has become more dangerous.
const THREATS = ['tornadoDetection', 'tornadoDamageThreat', 'thunderstormDamageThreat', 'flashFloodDamageThreat'];

/** One name for a warning through all its updates: each update has a new id, but the same office, type and number. */
function warningKey(p) {
  const [, , office, type, level, number] = (p.parameters?.VTEC?.[0] ?? '').split('.');
  return number ? [office, type, level, number].join('.') : p.id;
}

/**
 * Split active NWS alerts into the warnings that take over the screen and the rest.
 * Throws TypeError on a reply without an alert list, so a bad reply never reads as "no alerts".
 */
export function sortAlerts(body, now) {
  if (!Array.isArray(body?.features)) throw new TypeError('alert feed has no list');
  const actual = body.features.filter((f) => f?.properties?.event && f.properties.status === 'Actual');
  // Updates and cancellations both name the messages they replace.
  const replaced = new Set(actual.flatMap((f) => (f.properties.references ?? []).map((r) => r.identifier)));
  const alerts = actual
    .filter(({ properties: p }) => p.messageType !== 'Cancel' && !(endOf(p) <= now) && !replaced.has(p.id))
    .map((f) => ({
      id: f.properties.id,
      key: warningKey(f.properties),
      threats: THREATS.flatMap((t) => (f.properties.parameters?.[t] ?? []).map((v) => `${t}: ${v}`)),
      event: f.properties.event,
      area: f.properties.areaDesc ?? '',
      instruction: f.properties.instruction ?? '',
      severity: f.properties.severity ?? 'Unknown',
      ends: endOf(f.properties),
      geometry: f.geometry ?? null,
    }));
  const storm = alerts
    .filter((a) => STORM_EVENTS.includes(a.event))
    .sort((a, b) => STORM_EVENTS.indexOf(a.event) - STORM_EVENTS.indexOf(b.event) || a.ends - b.ends);
  const other = alerts
    .filter((a) => !STORM_EVENTS.includes(a.event))
    .sort((a, b) => SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity));
  return { storm, other };
}

const DISMISSED_FOR_MS = 24 * 3600_000; // warning numbers start over each year

/** What to remember when the warnings on screen are dismissed. */
export const dismissal = (storm, now) => ({ at: now, seen: Object.fromEntries(storm.map((a) => [a.key, a.threats])) });

/** The one dismissed warning named on the red line: the worst kind, and of those the one that lasts longest. */
export function lasting(storm) {
  const end = (a) => (Number.isNaN(a.ends) ? Infinity : a.ends); // an unknown end cannot be called over
  return storm.filter((a) => a.event === storm[0]?.event).reduce((best, a) => (end(a) > end(best) ? a : best), storm[0]);
}

/** Warnings that still take over the screen: new ones, and dismissed ones whose threat has since changed. */
export function undismissed(storm, dismissed, now) {
  if (!dismissed || !(now - dismissed.at < DISMISSED_FOR_MS)) return storm;
  return storm.filter(({ key, threats }) => !dismissed.seen[key] || threats.some((t) => !dismissed.seen[key].includes(t)));
}

/** Outer bounds of a Polygon or MultiPolygon as [[west, south], [east, north]], or null. */
export function boundsOf(geometry) {
  const points = geometry?.coordinates?.flat(geometry.type === 'MultiPolygon' ? 2 : 1) ?? [];
  if (!points.length) return null;
  const lon = points.map((p) => p[0]);
  const lat = points.map((p) => p[1]);
  return [[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]];
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Newest observation under two hours old that has a temperature, or null. */
export function currentConditions(body, now) {
  if (!Array.isArray(body?.features)) throw new TypeError('observation feed has no list');
  const reports = body.features.map((f) => f.properties); // newest first
  const p = reports.find((o) => typeof o?.temperature?.value === 'number' && now - Date.parse(o.timestamp) < 2 * 3600_000);
  if (!p) return null;
  const read = (field, convert) => (typeof p[field]?.value === 'number' ? Math.round(convert(p[field].value)) : null);
  const toF = (c) => (c * 9) / 5 + 32;
  const toMph = (kmh) => kmh * 0.621371;
  const mph = read('windSpeed', toMph);
  const from = typeof p.windDirection?.value === 'number' ? `${COMPASS[Math.round(p.windDirection.value / 45) % 8]} ` : '';
  return {
    temp: read('temperature', toF),
    feels: read('windChill', toF) ?? read('heatIndex', toF), // the station sends one, or neither in mild weather
    gust: read('windGust', toMph),
    humidity: read('relativeHumidity', (n) => n),
    text: p.textDescription ?? '',
    skies: reports.slice(0, reports.indexOf(p) + 1).map((o) => o?.textDescription ?? ''), // this report's sky, and any newer one
    seesRain: !reports.some((o) => /\b(AO1|PWINO)\b/.test(o?.rawMessage ?? '')), // stations say so when they cannot tell
    wind: mph === null ? '' : mph === 0 ? 'Calm' : `${from}${mph} mph`,
    at: Date.parse(p.timestamp),
  };
}

/**
 * What takes turns beside the temperature, as [label, value]. A reading the station left out, or one that adds nothing, gets no turn.
 * `range` is today's { high, low } from the forecast, with no high after sunset, or null. `asOf` is the time of an old reading, or ''.
 */
export function currentFacts(now, range, asOf) {
  const label = (name) => (asOf ? `${name} at ${asOf}` : name);
  const degrees = (n) => (Number.isFinite(n) ? `${n}°` : '?');
  return [
    now.text && [asOf ? `At ${asOf}` : 'Now', now.text],
    now.feels !== null && now.feels !== now.temp && [label('Feels like'), degrees(now.feels)],
    now.wind && [label('Wind'), now.wind],
    now.gust && [label('Gusts'), `${now.gust} mph`],
    range && (range.high === undefined ? ['Tonight’s low', degrees(range.low)] : ['High and low', `${degrees(range.high)} / ${degrees(range.low)}`]),
    now.humidity !== null && [label('Humidity'), `${now.humidity}%`],
  ].filter(Boolean);
}

/** Pick a weather symbol from the wording NWS uses in forecasts and observations. */
export function skyIcon(text, isDay) {
  const words = text.toLowerCase();
  if (/thunder|tornado|hurricane|tropical/.test(words)) return 'storm';
  if (/snow|sleet|ice|freezing|flurr|blizzard|wintry/.test(words)) return 'snow';
  if (/rain|shower|drizzle/.test(words)) return 'rain';
  if (/fog|mist|haze|smoke|dust/.test(words)) return 'fog';
  if (/partly|mostly (sunny|clear)|a few clouds/.test(words)) return isDay ? 'partly-day' : 'partly-night';
  if (/cloud|overcast/.test(words)) return 'cloud';
  return isDay ? 'sun' : 'moon';
}

/** The 12-hour forecast periods that have not ended. */
export function forecastPeriods(body, now) {
  const list = body?.properties?.periods;
  if (!Array.isArray(list)) throw new TypeError('forecast has no periods');
  return list
    .filter((p) => !(Date.parse(p.endTime) <= now))
    .map((p) => ({
      start: Date.parse(p.startTime),
      temp: p.temperature,
      day: p.isDaytime,
      text: p.shortForecast ?? '',
      icon: skyIcon(p.shortForecast ?? '', p.isDaytime),
      rain: p.probabilityOfPrecipitation?.value ?? 0,
    }));
}

const WET = 50; // percent. From here the picture is of the wetter half, so a sun never sits beside a high chance of rain

/** Pair each day with the night after it: high, low, and the wetter of the two rain chances. */
export function dailyForecast(periods) {
  return periods.flatMap((p, i) => {
    const night = periods[i + 1];
    if (!p.day || !night) return [];
    return [{ start: p.start, icon: night.rain > p.rain && night.rain >= WET ? night.icon : p.icon, text: p.text, high: p.temp, low: night.temp, rain: Math.max(p.rain, night.rain) }];
  });
}

/** The next hours in steps, from hourly periods. Each step has the highest chance of rain until the next one. */
export const hourSteps = (periods, { first = 1, every = 3, count = 3 } = {}) => Array.from({ length: count }, (_, i) => periods.slice(first + i * every, first + (i + 1) * every))
  .filter((part) => part.length)
  .map((part) => ({ ...part[0], rain: Math.max(...part.map((p) => p.rain)) }));

/**
 * What takes turns beside the temperature, in order. An active alert or a failed check (`urgent`) gets every other turn,
 * starting with the first. "No alerts" gets one turn a round. Zen shows only the alerts, or the day in a line.
 * @param {{ readings: string[][], day: string[] | null, alerts: string[][], urgent: boolean, zen: boolean }} parts [label, value, kind]
 */
export function factTurns({ readings, day, alerts, urgent, zen }) {
  if (zen) return urgent ? alerts : [day ?? readings[0]].filter(Boolean);
  const usual = [...readings.slice(0, 1), ...(day ? [day] : []), ...readings.slice(1)];
  if (!urgent) return [...usual, ...alerts];
  if (!usual.length) return alerts;
  return Array.from({ length: Math.max(usual.length, alerts.length) }, (_, i) => [alerts[i % alerts.length], usual[i % usual.length]]).flat();
}

const REPORT_MAX_AGE_MS = 75 * 60_000; // an airport reports about hourly
const FORECAST_COPY_MAX_AGE_MS = 40 * 60_000; // loaded every 15 minutes
const DRY_CHANCE = 10; // percent
// Only words known to mean dry count, so a report this page has never seen does not.
const DRY = /^((mostly |partly )?(clear|sunny|cloudy)|fair|overcast)( and (breezy|windy))?$/i;

/**
 * True when the airport's report, the forecast for the next hour and the alert list all say it is dry, and all are fresh.
 * A missing or late answer is never dry.
 * @param {{ report, hourly: { body, at }, alerts, alertsFailed: boolean }} sources
 */
export function isDry({ report, hourly, alerts, alertsFailed }, now) {
  if (alertsFailed || !Array.isArray(alerts?.features) || alerts.features.length) return false;
  if (!report?.seesRain || !(now - report.at < REPORT_MAX_AGE_MS) || !report.skies.every((sky) => DRY.test(sky))) return false;
  if (!hourly?.body || !(now - hourly.at < FORECAST_COPY_MAX_AGE_MS)) return false;
  const next = hourly.body.properties?.periods?.filter((p) => Date.parse(p.endTime) > now && Date.parse(p.startTime) < now + 3600_000) ?? [];
  if (!next.length || Date.parse(next[0].startTime) > now || Date.parse(next[next.length - 1].endTime) < now + 3600_000) return false;
  return next.every((p) => typeof p.probabilityOfPrecipitation?.value === 'number' && p.probabilityOfPrecipitation.value <= DRY_CHANCE && DRY.test(p.shortForecast ?? ''));
}
