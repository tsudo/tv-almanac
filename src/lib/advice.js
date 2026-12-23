// One line of advice for the day from the hourly forecast: what to wear or carry, and when.
const DAY_STARTS = 6; // the hours people are out, Central time
const DAY_ENDS = 22;
const EVENING = 20; // from this hour on, the line is about tomorrow
const RAIN = 50; // percent chance
const ICE = 30;
const COAT = 50; // degrees
const HEAVY = 32;
const JACKET = 62;
const HOT = 95;
const WINDY = 25; // mph

const topSpeed = (text) => Math.max(0, ...(String(text ?? '').match(/\d+/g) ?? []).map(Number));

/** The hours that match, as one stretch from the first to the last, or null. */
function stretch(span, test) {
  const hits = span.filter(test);
  if (!hits.length) return null;
  const [first, last] = [hits[0], hits[hits.length - 1]];
  return { first, last, fromStart: first === span[0], toEnd: last === span[span.length - 1] };
}

function timing({ first, last, fromStart, toEnd }, clock) {
  if (fromStart && toEnd) return 'all day';
  if (fromStart) return `until ${clock(last.end)}`;
  if (toEnd) return `after ${clock(first.at)}`;
  return `${clock(first.at)} to ${clock(last.end)}`;
}

/** `tools` holds hourOf, dayOf and clock, so this file needs no time zone of its own. Returns '' without a forecast. */
export function adviceFor(body, now, { hourOf, dayOf, clock }) {
  const hours = (body?.properties?.periods ?? [])
    .map((p) => ({ at: Date.parse(p.startTime), end: Date.parse(p.endTime), temp: p.temperature, rain: p.probabilityOfPrecipitation?.value ?? 0, text: p.shortForecast ?? '', wind: topSpeed(p.windSpeed) }))
    .filter((h) => h.end > now && Number.isFinite(h.temp));
  const today = dayOf(now);
  const tomorrow = hourOf(now) >= EVENING;
  const day = tomorrow ? hours.map((h) => dayOf(h.at)).find((d) => d !== today) : today;
  const span = hours.filter((h) => dayOf(h.at) === day && hourOf(h.at) >= DAY_STARTS && hourOf(h.at) < DAY_ENDS);
  if (!span.length) return '';

  const tips = [];
  const icy = stretch(span, (h) => h.rain >= ICE && /snow|sleet|freezing|\bice\b/i.test(h.text));
  const wet = stretch(span, (h) => h.rain >= RAIN);
  if (icy) tips.push(`snow or ice possible ${timing(icy, clock)}`);
  else if (wet) tips.push(`umbrella ${timing(wet, clock)}${span.some((h) => h.rain >= RAIN && /thunder/i.test(h.text)) ? ', storms possible' : ''}`);

  const temps = span.map((h) => h.temp);
  const cold = stretch(span, (h) => h.temp < COAT);
  if (cold) {
    const coat = Math.min(...temps) <= HEAVY ? 'heavy coat' : 'coat';
    // A dip in the middle of the day, or cold at both ends, just means a coat.
    tips.push(cold.fromStart === cold.toEnd ? coat : `${coat} ${timing(cold, clock)}`);
  } else if (Math.min(...temps) < JACKET) tips.push('light jacket');
  if (Math.max(...temps) >= HOT) tips.push(`hot, up to ${Math.max(...temps)}°`);
  if (Math.max(...span.map((h) => h.wind)) >= WINDY) tips.push('windy');

  const line = tips.join(', ') || 'no coat or umbrella needed';
  return tomorrow ? `Tomorrow: ${line}` : line[0].toUpperCase() + line.slice(1);
}
