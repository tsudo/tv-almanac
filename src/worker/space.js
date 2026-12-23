// The space station's orbit from CelesTrak.
import { readOrbit } from '../lib/orbit.js';
import { ask as fromServer } from './ask.js';

const ORBIT = 'https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=JSON';
const FIELDS = ['EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'MEAN_MOTION_DOT'];

async function ask(url, fetcher) {
  const res = await fetcher(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function failed(source, err) {
  // Covers TimeoutError, network TypeError, bad JSON, a non-2xx status and a reply without the expected fields.
  console.warn(JSON.stringify({ event: 'space_source_failed', source, error: `${err.name}: ${err.message}`.slice(0, 200) }));
  return null;
}

export async function loadStation(fetcher = fromServer) {
  try {
    const [record] = await ask(ORBIT, fetcher);
    readOrbit(record); // throws unless every field is usable
    return Object.fromEntries(FIELDS.map((f) => [f, record[f]]));
  } catch (err) {
    return failed('celestrak', err);
  }
}
