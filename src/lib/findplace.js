// Turns a ZIP code into everything the page needs to know about a place. Used once, then kept on the device.
// The ZIP code never leaves the site: its position comes from a Census list in public/zips, rounded to about half a mile.

const NWS = 'https://api.weather.gov';
const AIRPORT = /^K[A-Z]{3}$/; // these report every hour, unlike many smaller stations
const STATIONS_TRIED = 8;

const STATES = {
  AL: 'Alabama', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'Washington, D.C.', FL: 'Florida', GA: 'Georgia',
  ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

const last = (url) => String(url ?? '').split('/').pop();

/** The first item, in order, whose test passes. All run at once. A test that fails counts as no. */
async function firstThat(list, test) {
  const answers = await Promise.all(list.map((item) => test(item).catch((err) => {
    console.warn('station skipped', item, err.message);
    return false;
  })));
  return list.find((_, i) => answers[i]);
}

/** Some small airports skip hours or leave out the sky, so the last three reports need temperatures and two need the sky. */
const isReporting = (load) => async (id) => {
  const body = await load(`${NWS}/stations/${id}/observations?limit=3`);
  const recent = body.features.map((f) => f.properties);
  return recent.length > 1 && recent.every((p) => Number.isFinite(p.temperature?.value)) && recent.filter((p) => p.textDescription).length > 1;
};

const hasNormals = (load, date) => async (id) => {
  const params = { sid: id, sdate: date, edate: date, elems: [{ name: 'maxt', normal: '1' }] };
  const body = await load(`https://data.rcc-acis.org/StnData?params=${encodeURIComponent(JSON.stringify(params))}`);
  return Number.isFinite(Number.parseFloat(body.data?.[0]?.[1]));
};

/**
 * @param {string} zip five digits
 * @param {(url: string) => Promise<object>} load fetches JSON, and throws when it cannot
 * @param {string} base where the site lives
 * @returns {Promise<object>} the place, in the same form as HOME in config/site.js. Throws an Error with a message fit to show.
 */
export async function findPlace(zip, load, base = '/', now = Date.now()) {
  if (!/^\d{5}$/.test(zip)) throw new Error('A ZIP code has five digits.');
  let spots;
  try {
    spots = await load(`${base}zips/${zip.slice(0, 2)}.json`);
  } catch (err) {
    console.warn('ZIP list failed', err.message);
    if (err.message !== 'HTTP 404') throw new Error('Could not load the ZIP code list. Check the internet connection and try again.');
    spots = {}; // no ZIP code in the lower 48 starts with these two digits
  }
  const spot = spots[zip];
  if (!spot) throw new Error(`${zip} is not on the list. It covers the lower 48 states, and leaves out ZIP codes with only PO boxes. Try one next to it.`);
  const [lat, lon] = spot;
  try {
    const { properties: p } = await load(`${NWS}/points/${lat},${lon}`);
    const list = await load(p.observationStations);
    const stations = list.features.map((f) => f.properties.stationIdentifier).filter((id) => AIRPORT.test(id)).slice(0, STATIONS_TRIED);
    const [station, climate] = await Promise.all([firstThat(stations, isReporting(load)), firstThat(stations, hasNormals(load, new Date(now).toISOString().slice(0, 10)))]);
    if (!station) throw new Error('no station is reporting');
    const { city, state } = p.relativeLocation.properties;
    return {
      zip, name: city, area: STATES[state] ?? state, lat, lon, zone: p.timeZone, forecast: p.forecast, station,
      alertZones: [...new Set([last(p.county), last(p.forecastZone)].filter(Boolean))], alertArea: 'your county', climate: climate ?? '',
    };
  } catch (err) {
    console.warn('place lookup failed', err.message);
    throw new Error('The National Weather Service did not answer. Try again in a minute.');
  }
}
