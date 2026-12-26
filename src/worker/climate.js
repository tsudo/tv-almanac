// Normals and records for today's date, from NOAA's Regional Climate Centers (ACIS).
import { PLACE, TIME_ZONE } from '../lib/place.js';
import { ask as fromServer } from './ask.js';

const URL_BASE = 'https://data.rcc-acis.org/StnData';

const today = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(now); // YYYY-MM-DD

async function ask(station, params, fetcher) {
  const res = await fetcher(`${URL_BASE}?params=${encodeURIComponent(JSON.stringify({ sid: station, ...params }))}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const number = (value) => {
  const n = Number.parseFloat(value);
  if (Number.isNaN(n)) throw new TypeError('climate value is not a number');
  return n;
};

const amount = (value) => (value === 'T' ? 0 : Number.isFinite(Number.parseFloat(value)) ? Number.parseFloat(value) : null); // T is a trace, M is missing

/**
 * Rain in inches through yesterday: the last 12 months, each { month, total, normal }, and the year so far. The month in
 * progress has a normal to date. Null when it fails, because the temperatures are worth showing without it.
 */
export async function loadRain(fetcher, now, station) {
  try {
    const through = today(now - 24 * 3600_000);
    const [year, month] = through.split('-').map(Number);
    const first = new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 7);
    const pair = (elem) => [{ name: 'pcpn', reduce: 'sum', ...elem }, { name: 'pcpn', reduce: 'sum', normal: '1', ...elem }];
    const [months, toDate] = await Promise.all([
      ask(station, { sdate: first, edate: through.slice(0, 7), elems: pair({ interval: 'mly', duration: 'mly', maxmissing: 3 }) }, fetcher),
      ask(station, { sdate: through, edate: through, elems: [...pair({ duration: 'mtd', maxmissing: 3 }), ...pair({ duration: 'ytd', maxmissing: 10 })] }, fetcher),
    ]);
    const [, monthTotal, monthNormal, yearTotal, yearNormal] = toDate.data[0];
    const list = months.data.map(([name, total, normal]) => (name === through.slice(0, 7)
      ? { month: name, total: amount(monthTotal), normal: amount(monthNormal) }
      : { month: name, total: amount(total), normal: amount(normal) }));
    if (list.filter((m) => m.total !== null && m.normal !== null).length < 6) throw new Error('too few months');
    return { through, months: list, year: { total: amount(yearTotal), normal: amount(yearNormal) } };
  } catch (err) {
    console.warn(JSON.stringify({ event: 'rain_totals_failed', error: `${err.name}: ${err.message}`.slice(0, 200) }));
    return null;
  }
}

export async function loadClimate(fetcher = fromServer, now = Date.now(), station = PLACE.climate) {
  const date = today(now);
  const day = date.slice(5);
  const record = (name, reduce) => ({
    name, interval: 'dly', duration: 'dly', smry: { reduce, add: 'date' }, smry_only: 1, groupby: ['year', day, day],
  });
  try {
    if (!station) throw new Error('no climate station for this place');
    const [normals, records, rain] = await Promise.all([
      ask(station, { sdate: date, edate: date, elems: [{ name: 'maxt', normal: '1' }, { name: 'mint', normal: '1' }] }, fetcher),
      ask(station, { sdate: 'por', edate: 'por', elems: [record('maxt', 'max'), record('mint', 'min')] }, fetcher),
      loadRain(fetcher, now, station),
    ]);
    const [, high, low] = normals.data[0];
    const [recordHigh, recordLow] = records.smry.map(([[value, on]]) => ({ temp: number(value), year: number(on) }));
    return { ok: true, date, high: number(high), low: number(low), recordHigh, recordLow, rain };
  } catch (err) {
    // Covers TimeoutError, network TypeError, bad JSON, a non-2xx status and a reply without the expected fields.
    console.warn(JSON.stringify({ event: 'climate_failed', error: `${err.name}: ${err.message}`.slice(0, 200) }));
    return { ok: false };
  }
}
