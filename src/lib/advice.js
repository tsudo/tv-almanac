// One line on what the day will be like, from the hourly forecast. It says what the weather does and when, not what to wear.
const DAY_STARTS = 6; // the hours people are out, Central time
const DAY_ENDS = 22;
const EVENING = 20; // from this hour on, the line is about tomorrow
const RAIN = 50; // percent chance
const ICE = 30;
const SLIGHT = 20; // less than this is a dry day
const FROZEN = /snow|sleet|freezing|\bice\b/i;
const COLD = 50; // degrees
const FREEZING = 32;
const COOL = 62;
const WARM = 80;
const HOT = 95;
const WINDY = 25; // mph
const LINE = 32; // characters that fit on two lines beside the temperature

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
  const icy = stretch(span, (h) => h.rain >= ICE && FROZEN.test(h.text));
  const wet = stretch(span, (h) => h.rain >= RAIN);
  if (icy) tips.push(`snow or ice possible ${timing(icy, clock)}`);
  else if (wet) tips.push(`${span.some((h) => h.rain >= RAIN && /thunder/i.test(h.text)) ? 'rain and storms' : 'rain likely'} ${timing(wet, clock)}`);

  const temps = span.map((h) => h.temp);
  const [low, high] = [Math.min(...temps), Math.max(...temps)];
  const cold = stretch(span, (h) => h.temp < COLD);
  const windy = Math.max(...span.map((h) => h.wind)) >= WINDY;
  if (cold) {
    const word = high <= FREEZING ? 'below freezing' : 'cold';
    const bothEnds = cold.fromStart && cold.toEnd && high >= COLD;
    tips.push(bothEnds ? 'cold early and late' : `${word} ${timing(cold, clock)}`);
  } else if (high >= HOT) tips.push(`hot, up to ${high}°`);
  else if (low < COOL) tips.push(high >= WARM ? 'cool, then warm' : 'cool');
  else if (!tips.length) tips.push(high >= WARM ? 'warm' : 'mild');
  const slight = span.filter((h) => h.rain >= SLIGHT);
  if (!icy && !wet && slight.length) tips.push(slight.some((h) => FROZEN.test(h.text)) ? 'chance of snow or ice' : 'chance of rain');
  if (windy) tips.push('windy');
  if (!slight.length) tips.push('dry');

  // The most important comes first. What would not fit on the line is left out.
  let line = tomorrow ? `Tomorrow: ${tips[0]}` : tips[0][0].toUpperCase() + tips[0].slice(1);
  for (const tip of tips.slice(1)) if (line.length + tip.length + 2 <= LINE) line += `, ${tip}`;
  return line;
}

/** The same line as a [label, value] pair for the turns beside the temperature, or null without a forecast. */
export function dayFact(line) {
  if (!line) return null;
  const [, tomorrow, text] = /^(Tomorrow: )?(.*)$/.exec(line);
  return [tomorrow ? 'Tomorrow' : 'Today', text[0].toUpperCase() + text.slice(1)];
}
