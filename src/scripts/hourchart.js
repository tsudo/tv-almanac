// The next 24 hours as a slide: a temperature line, and the chance of rain as bars under it when there is any.
import { CENTER } from '../lib/place.js';
import { hoursAhead } from '../lib/moments.js';
import { sunTimes } from '../lib/sky.js';
import { clock, dateParts, hourOf } from './util.js';
import { drawing, words } from './skycharts.js';
import { shape } from './world.js';

const HOUR = 3600_000;
const COUNT = 24;
const RAIN_WORTH_SHOWING = 15; // percent
const FREEZING = 32;
const [WIDE, LEFT, RIGHT, TOP] = [1000, 70, 975, 40];

/** The slide, or null without enough forecast. */
export function hoursSlide(hourly, now) {
  const hours = hoursAhead(hourly, now).slice(0, COUNT);
  if (hours.length < COUNT) return null;
  const rainy = hours.some((h) => h.rain >= RAIN_WORTH_SHOWING);
  const bottom = rainy ? 300 : 440;
  const temps = hours.map((h) => h.temp);
  const [high, low] = [hours[temps.indexOf(Math.max(...temps))], hours[temps.indexOf(Math.min(...temps))]];
  // Whole tens around the readings, and at least 20 degrees, so a flat day looks flat.
  const from = Math.floor((low.temp - 3) / 10) * 10;
  const to = Math.max(Math.ceil((high.temp + 3) / 10) * 10, from + 20);
  const start = hours[0].at;
  const x = (at) => LEFT + ((at - start) / ((COUNT - 1) * HOUR)) * (RIGHT - LEFT);
  const y = (temp) => bottom - ((temp - from) / (to - from)) * (bottom - TOP);
  const end = hours[COUNT - 1].at;
  const step = to - from > 40 ? 20 : 10;
  const marks = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

  const { frame, svg } = drawing('hour-chart', `0 0 ${WIDE} 480`, 'Chart of the temperature and chance of rain for the next 24 hours');
  const days = [start, start + 24 * HOUR].map((t) => sunTimes(...dateParts(t), CENTER.lat, CENTER.lon));
  const point = (h, dy) => {
    const side = x(h.at) < LEFT + 60 ? 'start' : x(h.at) > RIGHT - 60 ? 'end' : 'middle';
    return [shape('circle', 'dot', { cx: x(h.at), cy: y(h.temp), r: 8 }), words('value', x(h.at), y(h.temp) + dy, `${h.temp}°`, side)];
  };
  // The name goes at the end where the line is farther from it.
  const gap = (list) => Math.min(...list.map((h) => Math.abs(h.temp - FREEZING)));
  const freezingSpot = gap(hours.slice(0, 4)) >= gap(hours.slice(-4)) ? [LEFT + 8, y(FREEZING) - 8, 'Freezing', 'start'] : [RIGHT - 8, y(FREEZING) - 8, 'Freezing', 'end'];
  svg.append(
    shape('rect', 'night', { x: LEFT, y: TOP, width: RIGHT - LEFT, height: bottom - TOP }),
    ...days.map((d) => ({ a: Math.max(d.rise, start), b: Math.min(d.set, end) })).filter((d) => d.b > d.a)
      .map((d) => shape('rect', 'daytime', { x: x(d.a), y: TOP, width: x(d.b) - x(d.a), height: bottom - TOP })),
    ...marks.flatMap((t) => [shape('line', t === from ? 'base' : 'rule', { x1: LEFT, x2: RIGHT, y1: y(t), y2: y(t) }), words('scale', LEFT - 10, y(t) + 8, `${t}°`, 'end')]),
    ...(from < FREEZING && to > FREEZING && low.temp <= FREEZING ? [shape('line', 'freezing', { x1: LEFT, x2: RIGHT, y1: y(FREEZING), y2: y(FREEZING) }), words('scale', ...freezingSpot)] : []),
    shape('polyline', 'temp-line', { points: hours.map((h) => `${x(h.at).toFixed(1)},${y(h.temp).toFixed(1)}`).join(' ') }),
    ...point(high, -18), ...(low.temp < high.temp ? point(low, 36) : []),
    ...hours.filter((h) => hourOf(h.at) % 3 === 0 && x(h.at) > LEFT + 25 && x(h.at) < RIGHT - 20).map((h) => words('scale', x(h.at), 472, clock(h.at))),
  );
  if (rainy) {
    const [floor, tall] = [440, 80]; // 100% is this tall
    const peak = hours.reduce((a, b) => (b.rain > a.rain ? b : a));
    const wide = (RIGHT - LEFT) / (COUNT - 1) - 6;
    svg.append(
      words('scale', LEFT, floor - tall - 14, `Chance of rain, up to ${peak.rain}%`, 'start'),
      shape('line', 'base', { x1: LEFT, x2: RIGHT, y1: floor, y2: floor }),
      ...hours.filter((h) => h.rain > 0).map((h) => {
        const left = Math.max(LEFT, x(h.at) - wide / 2);
        return shape('rect', 'rain-bar', { x: left, y: floor - (h.rain / 100) * tall, width: Math.min(RIGHT, x(h.at) + wide / 2) - left, height: (h.rain / 100) * tall, rx: 3 });
      }),
    );
  }
  return {
    id: 'hours', title: 'The next 24 hours', text: `High ${high.temp}° around ${clock(high.at)}, low ${low.temp}° around ${clock(low.at)}. The lighter part is daylight.`, credit: 'National Weather Service', element: frame,
  };
}
