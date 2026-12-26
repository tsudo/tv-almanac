// Forecast charts for the main frame: the week ahead, and today against the normals and records for the date.
import { PLACE } from '../lib/place.js';
import { daysBetween } from '../lib/almanac.js';
import { dailyForecast, forecastPeriods } from '../lib/logic.js';
import { drawing, words } from './skycharts.js';
import { dateParts, weekday } from './util.js';
import { shape } from './world.js';

const FREEZING = 32;
const RAIN_WORTH_SHOWING = 15; // percent
const WIDE = 1000;
const DAYS = 7;

const periodsOf = (body, now) => (body ? forecastPeriods(body, now) : []);
const away = (now, at) => daysBetween(dateParts(now), dateParts(at));

/** One column a day: the sky, the chance of rain, and a bar from the low to the high. Null without enough forecast. */
export function weekSlide(body, now) {
  const days = dailyForecast(periodsOf(body, now)).slice(0, DAYS);
  if (days.length < 4) return null;
  const [top, bottom] = [200, 425];
  const low = Math.min(...days.map((d) => d.low));
  const high = Math.max(...days.map((d) => d.high), low + 20); // so a flat week looks flat
  const y = (temp) => bottom - ((temp - low) / (high - low)) * (bottom - top);
  const x = (i) => ((i + 0.5) / days.length) * WIDE;
  const name = (d) => (away(now, d.start) === 0 ? 'Today' : weekday(d.start));

  const { frame, svg } = drawing('week-chart', `0 0 ${WIDE} 480`, 'Chart of the high and low temperature for each day of the week ahead');
  const crossing = low < FREEZING && high > FREEZING;
  if (crossing) {
    svg.append(shape('line', 'freezing', { x1: 0, x2: WIDE, y1: y(FREEZING), y2: y(FREEZING) }));
  }
  svg.append(...days.flatMap((d, i) => [
    words('day', x(i), 30, name(d)),
    shape('use', '', { href: `#wx-${d.icon}`, x: x(i) - 36, y: 42, width: 72, height: 72 }),
    ...(d.rain >= RAIN_WORTH_SHOWING ? [words('chance', x(i), 142, `${d.rain}%`)] : []),
    shape('rect', 'span', { x: x(i) - 13, y: y(d.high), width: 26, height: Math.max(26, y(d.low) - y(d.high)), rx: 13 }),
    words('value', x(i), y(d.high) - 14, `${d.high}°`),
    words('value low', x(i), Math.max(y(d.high) + 26, y(d.low)) + 34, `${d.low}°`),
  ]));
  const warm = days.reduce((a, b) => (b.high > a.high ? b : a));
  const cold = days.reduce((a, b) => (b.low < a.low ? b : a));
  const when = (d) => (away(now, d.start) === 0 ? 'today' : weekday(d.start));
  const key = [crossing && 'The dashed line is freezing.', days.some((d) => d.rain >= RAIN_WORTH_SHOWING) && 'Blue is the chance of rain or snow.'];
  return {
    id: 'week', title: 'The week ahead', text: [`Warmest ${when(warm)} at ${warm.high}°, coldest ${away(now, cold.start) === 0 ? 'tonight' : `${weekday(cold.start)} night`} at ${cold.low}°.`, ...key].filter(Boolean).join(' '),
    credit: 'National Weather Service', element: frame,
  };
}

/** Today's forecast, the normal range and the records, on one scale. Null after the daytime forecast ends, or without the records. */
export function recordSlide(body, climate, now) {
  const [day, night] = periodsOf(body, now);
  if (!climate || !day?.day || !night || away(now, day.start) !== 0) return null;
  const rows = [
    { name: 'Records', kind: 'record', low: climate.recordLow.temp, high: climate.recordHigh.temp, lowNote: ` in ${climate.recordLow.year}`, highNote: ` in ${climate.recordHigh.year}` },
    { name: 'Normal', kind: 'normal', low: climate.low, high: climate.high },
    { name: 'Forecast', kind: 'today', low: night.temp, high: day.temp },
  ];
  const [from, to] = [Math.min(...rows.map((r) => r.low)), Math.max(...rows.map((r) => r.high))];
  const [left, right] = [160, 960];
  const x = (temp) => left + ((temp - from) / (to - from)) * (right - left);

  const { frame, svg } = drawing('record-chart', `0 0 ${WIDE} 400`, 'Chart comparing today’s forecast with the normal range and the records for the date');
  svg.append(...rows.flatMap((r, i) => {
    const y = 90 + i * 130;
    const [a, b] = [x(Math.min(r.low, r.high)), x(Math.max(r.low, r.high))];
    // Labels sit above the bar's ends, turned inward so they stay on the chart, or side by side on a short bar.
    const short = b - a < 260;
    return [
      words('name', 0, y + 10, r.name, 'start'),
      shape('line', 'rule', { x1: left, x2: right, y1: y, y2: y }),
      shape('rect', r.kind, { x: a, y: y - 14, width: Math.max(28, b - a), height: 28, rx: 14 }),
      words('value low', short ? a - 12 : a, short ? y + 10 : y - 26, `${r.low}°${r.lowNote ?? ''}`, short ? 'end' : 'start'),
      words('value', short ? b + 12 : b, short ? y + 10 : y - 26, `${r.high}°${r.highNote ?? ''}`, short ? 'start' : 'end'),
    ];
  }));
  const gap = day.temp - climate.high;
  return {
    id: 'record', title: `Today against the record for ${PLACE.name}`, text: `The high of ${day.temp}° is ${gap ? `${Math.abs(gap)}° ${gap > 0 ? 'above' : 'below'} normal` : 'normal'}. The low is tonight’s.`,
    credit: 'NWS forecast, NOAA normals and records', element: frame,
  };
}

const inches = (n) => (n < 0.05 ? '0' : n.toFixed(1));
const monthName = (month) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });

/** Twelve months of rain as bars, with a line across each at its normal. Null without the totals. */
export function rainSlide(climate) {
  const rain = climate?.rain;
  if (!rain) return null;
  const [top, bottom] = [60, 400];
  const most = Math.max(4, ...rain.months.flatMap((m) => [m.total ?? 0, m.normal ?? 0]));
  const y = (n) => bottom - (n / most) * (bottom - top);
  const step = WIDE / rain.months.length;
  const { frame, svg } = drawing('rain-chart', `0 0 ${WIDE} 450`, 'Chart of the rain in each of the last 12 months against normal');
  svg.append(shape('line', 'base', { x1: 0, x2: WIDE, y1: bottom, y2: bottom }), ...rain.months.flatMap((m, i) => {
    const middle = (i + 0.5) * step;
    const label = Math.min(y(m.total ?? 0), Math.abs(y(m.total ?? 0) - y(m.normal ?? 0)) < 44 ? y(m.normal ?? 0) : bottom) - 12;
    return [
      shape('rect', 'total', { x: middle - 24, y: y(m.total ?? 0), width: 48, height: bottom - y(m.total ?? 0) }),
      ...(m.normal === null ? [] : [shape('line', 'usual', { x1: middle - 34, x2: middle + 34, y1: y(m.normal), y2: y(m.normal) })]),
      words('value', middle, label, m.total === null ? '?' : inches(m.total)),
      words('month', middle, bottom + 36, monthName(m.month)),
    ];
  }));
  const { total, normal } = rain.year;
  const gap = total === null || normal === null ? null : total - normal;
  const year = gap === null ? '' : `${rain.through.slice(0, 4)} has had ${total.toFixed(1)} inches, ${Math.abs(gap) < 0.05 ? 'which is normal' : `${Math.abs(gap).toFixed(1)} ${gap > 0 ? 'above' : 'below'} normal`} so far.`;
  return { id: 'rain', title: `Rain by month for ${PLACE.name}`, text: `${year} Bars are inches of rain and melted snow. The line across each is normal.`.trim(), credit: 'NOAA Regional Climate Centers', element: frame };
}
