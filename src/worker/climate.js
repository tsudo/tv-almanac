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

export async function loadClimate(fetcher = fromServer, now = Date.now(), station = PLACE.climate) {
  const date = today(now);
  const day = date.slice(5);
  const record = (name, reduce) => ({
    name, interval: 'dly', duration: 'dly', smry: { reduce, add: 'date' }, smry_only: 1, groupby: ['year', day, day],
  });
  try {
    if (!station) throw new Error('no climate station for this place');
    const [normals, records] = await Promise.all([
      ask(station, { sdate: date, edate: date, elems: [{ name: 'maxt', normal: '1' }, { name: 'mint', normal: '1' }] }, fetcher),
      ask(station, { sdate: 'por', edate: 'por', elems: [record('maxt', 'max'), record('mint', 'min')] }, fetcher),
    ]);
    const [, high, low] = normals.data[0];
    const [recordHigh, recordLow] = records.smry.map(([[value, on]]) => ({ temp: number(value), year: number(on) }));
    return { ok: true, date, high: number(high), low: number(low), recordHigh, recordLow };
  } catch (err) {
    // Covers TimeoutError, network TypeError, bad JSON, a non-2xx status and a reply without the expected fields.
    console.warn(JSON.stringify({ event: 'climate_failed', error: `${err.name}: ${err.message}`.slice(0, 200) }));
    return { ok: false };
  }
}
