// Weather maps that take turns with the radar. Only one is loaded at a time, to stay smooth on a TV.
import { IEM, iemFile } from '../lib/iem.js';
import { CENTER, PLACE, VIEWS as POSITIONS } from '../lib/place.js';
import { patience } from '../lib/patience.js';
import { readDiscussions, readOutlook, readWatches, riskAt, shareColored, tileAt, tilesAround, turnTakers } from '../lib/views.js';
import { sunTimes } from '../lib/sky.js';
import { $, clock, dateParts, every, getJson, make, show, weekday } from './util.js';

const SPC = 'https://www.spc.noaa.gov/products/outlook';
const NDFD = 'https://mapservices.weather.noaa.gov/raster/rest/services/NDFD/NDFD_temp/MapServer';
const RAINFALL = 'https://mapservices.weather.noaa.gov/raster/rest/services/obs/rfc_qpe/MapServer';
const FEEDS_MS = 10 * 60_000;
const SATELLITE_LATE_MS = 45 * 60_000;
const HOUR = 3600_000;
const HERE = [CENTER.lon, CENTER.lat];
const EMPTY = { type: 'FeatureCollection', features: [] };
const NO_WATCHES = 'Storm watches unavailable';

/** The one picture that is on the map in the radar's place. map.js follows its tiles. */
export const PICTURE = { id: 'extra', tiles: { tileSize: 256, maxzoom: 8 } };

const iemTiles = (layer) => [`${IEM}/cache/tile.py/1.0.0/${layer}/{z}/{x}/{y}.png?t=${Math.floor(Date.now() / FEEDS_MS)}`];

let map;
let hooks;
let firstLabel;
let current = 'radar';
let drawn = 0; // counts draws, so a slow reply for an earlier map is dropped

const outlooks = {}; // by product id: { starts, areas, near }
let outlookFailed = false;
let watches = [];
let discussions = [];
const failed = { watches: false, discussions: false }; // the last load of each
let satelliteTime = null; // what to say once the satellite picture is there, as [text, bad]
let rainNow = false;
let rainToday = false;

/* ---------- What each map shows ---------- */

const here = (id) => riskAt(HERE, outlooks[id]?.areas ?? []);

const outlook = (id, title, describe) => ({
  title: () => (outlooks[id] ? `${title}, ${weekday(outlooks[id].starts)}` : title),
  ready: () => Boolean(outlooks[id]),
  near: () => Boolean(outlooks[id]?.near),
  region: true,
  draw: () => {
    const areas = outlooks[id]?.areas ?? [];
    drawAreas(areas.map((a) => ({ ...a, text: '' })));
    show('layer-note', `${PLACE.name}: ${describe(here(id))}`);
    drawKey(areas.map((a) => [a.color, a.label, a.outline]));
  },
});

const riskText = (area) => (!area ? 'no storms expected' : area.severe ? area.label.replace(',', ' risk,') : 'thunderstorms, severe not expected');
const chanceText = (area) => (area ? `${area.label} chance within 25 miles` : 'very low chance');

const today = outlook('day1otlk_cat', 'Storm outlook', riskText);

const radar = {
  ready: () => true,
  radar: true,
  draw: () => {
    drawKey([['#10c416', 'Light'], ['#ffbb00', 'Moderate'], ['#bf0000', 'Heavy']]);
  },
};

/** A NOAA map of rain over a longer time, updated once a day. `layer` is its number in the RAINFALL service. */
const rainfall = (layer, title, key, describe) => ({
  title: () => title,
  ready: () => true,
  region: true,
  draw: async (stale) => {
    drawRaster([`${RAINFALL}/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png32&transparent=true&f=image&layers=show:${layer}&t=${Math.floor(Date.now() / (6 * HOUR))}`], 512, 0.5);
    drawKey(key);
    show('layer-note', '');
    try {
      const { lon, lat } = CENTER;
      const reply = await getJson(`${RAINFALL}/identify?geometry=${lon},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all:${layer}&tolerance=1&mapExtent=${lon - 1},${lat - 1},${lon + 1},${lat + 1}&imageDisplay=400,400,96&returnGeometry=false&f=json`);
      const value = Number.parseFloat(reply.results?.[0]?.attributes?.['Service Pixel Value']);
      if (!(value >= 0)) throw new TypeError('no rainfall for this place');
      if (!stale()) show('layer-note', `${PLACE.name}: ${describe(value)}`);
    } catch (err) {
      console.warn('rainfall detail failed', err.message);
      if (!stale()) show('layer-note', `${PLACE.name}: amount unavailable`, true);
    }
  },
});

const VIEWS = {
  radar: { ...radar, title: () => 'Radar' },
  national: { ...radar, title: () => 'National radar', wide: true },
  outlook: {
    ...today,
    // Always takes its turn, so a failed feed is seen rather than skipped.
    ready: () => outlookFailed || today.ready(),
    draw: () => {
      if (today.ready()) return today.draw();
      drawKey([]);
      show('layer-note', 'Storm outlook unavailable', true);
    },
  },
  tornado: outlook('day1otlk_torn', 'Tornado chance', chanceText),
  wind: outlook('day1otlk_wind', 'Damaging wind chance', chanceText),
  hail: outlook('day1otlk_hail', 'Large hail chance', chanceText),
  watches: {
    title: () => 'Watches and discussions',
    // A failed list takes its turn too, like the outlook. While it rains nearby the radar stays, and the line below it says so.
    ready: () => failed.watches || liveWatches().length > 0,
    near: () => liveWatches().some((w) => w.near),
    failed: () => failed.watches,
    region: true,
    draw: () => {
      const live = liveWatches();
      drawAreas(live.map((w) => ({ ...w, text: `${w.label}\nuntil ${clock(w.ends)}` })));
      const mine = live.filter((w) => w.kind !== 'discussion' && riskAt(HERE, [w])).pop();
      if (mine) show('layer-note', `${PLACE.name}: ${mine.label.toLowerCase()} until ${clock(mine.ends)}`);
      else show('layer-note', failed.watches ? NO_WATCHES : `${PLACE.name}: not in a watch`, failed.watches);
      const kinds = new Set(live.map((w) => w.kind));
      drawKey([['#ff6b6b', 'Tornado watch', 'tornado'], ['#6bb8ff', 'Severe thunderstorm watch', 'severe'], ['#ffb454', 'Forecaster discussion', 'discussion']]
        .filter(([, , kind]) => kinds.has(kind)).map(([color, label]) => [color, label]));
    },
  },
  tomorrow: outlook('day2otlk_cat', 'Storm outlook', riskText),
  day3: outlook('day3otlk_cat', 'Storm outlook', riskText),
  satellite: {
    title: () => 'Satellite',
    ready: () => true,
    draw: async (stale) => {
      const now = Date.now();
      const sun = sunTimes(...dateParts(now), CENTER.lat, CENTER.lon);
      const day = now > sun.rise + HOUR && now < sun.set - HOUR;
      const channel = day ? '02' : '13';
      drawRaster(iemTiles(`goes_east_conus_ch${channel}`), 256, day ? 0.8 : 0.6);
      drawKey(day ? [['#dfe5e8', 'Cloud']] : [['#8a8a8a', 'Clear or low cloud'], ['#00c83c', 'High, cold cloud']]);
      satelliteTime = null;
      reportSatellite();
      try {
        const info = await getJson(iemFile(`/data/gis/images/GOES/conus/channel${channel}/GOES-19_C${channel}.json`));
        const at = Date.parse(info?.meta?.valid);
        if (Number.isNaN(at)) throw new TypeError('satellite time missing');
        const late = Date.now() - at > SATELLITE_LATE_MS;
        if (!stale()) satelliteTime = [late ? `Delayed, from ${clock(at)}` : clock(at), late];
      } catch (err) {
        console.warn('satellite time failed', err.message);
        if (!stale()) satelliteTime = ['Time unknown', true];
      }
      reportSatellite();
    },
  },
  rain: {
    title: () => 'Rain, past 24 hours',
    ready: () => rainToday,
    draw: () => {
      drawRaster(iemTiles('q2-p24h-900913'), 256, 0.65);
      show('layer-note', 'Inches');
      drawKey([['#003cff', '0.1'], ['#00fe9c', '0.5'], ['#60fe00', '1'], ['#fed200', '2'], ['#fe0000', '4']]);
    },
  },
  rainMonth: rainfall(68, 'Rain, past 30 days', [['#00a110', '1 in'], ['#fafa00', '2'], ['#fa9600', '4'], ['#b00000', '6'], ['#fa00fa', '10']], (n) => `${n.toFixed(1)} inches`),
  rainYear: rainfall(247, 'Rain, past year against normal', [['#fa9600', '25%'], ['#ffd966', '50%'], ['#fafa00', '75%'], ['#dcdcdc', 'Normal'], ['#00fa14', '110%'], ['#14c8fa', '150%']], (n) => `${Math.round(n)}% of normal`),
  temperature: {
    title: () => 'Temperature forecast',
    ready: () => true,
    region: true,
    draw: async (stale) => {
      drawRaster([`${NDFD}/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png32&transparent=true&f=image&t=${Math.floor(Date.now() / FEEDS_MS)}`], 512, 0.5);
      drawKey([['#3b86ff', '20°'], ['#30ff87', '40°'], ['#a1ff00', '60°'], ['#ffbb00', '80°'], ['#b84000', '100°']]);
      show('layer-note', '');
      try {
        const { lon, lat } = CENTER;
        const reply = await getJson(`${NDFD}/identify?geometry=${lon},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=visible&tolerance=1&mapExtent=${lon - 1},${lat - 1},${lon + 1},${lat + 1}&imageDisplay=400,400,96&returnGeometry=false&f=json`);
        const found = reply.results?.map((r) => r.attributes).find((a) => a?.idp_validtime && Number.isFinite(Number(a['Service Pixel Value'])));
        const at = Date.parse(`${found?.idp_validtime} UTC`);
        if (Number.isNaN(at)) throw new TypeError('no temperature for this place');
        if (!stale()) show('layer-note', `${PLACE.name}: ${Math.round(Number(found['Service Pixel Value']))}° at ${clock(at)}`);
      } catch (err) {
        console.warn('temperature detail failed', err.message);
        if (!stale()) show('layer-note', 'Time unknown', true);
      }
    },
  },
};
const ORDER = Object.keys(VIEWS);

// Discussions first, so watches draw on top.
const liveWatches = () => [...discussions, ...watches].filter((w) => w.ends > Date.now());

/** The satellite's time shows only when all of its picture is there: an empty map must not pass for a clear sky. */
export function reportSatellite() {
  if (current !== 'satellite') return;
  const shown = hooks.pictureShown();
  if (shown === 'none') show('layer-note', 'Satellite unavailable', true);
  else if (shown === 'some') show('layer-note', 'Satellite incomplete', true);
  else if (shown === 'waiting' || !satelliteTime) show('layer-note', 'Satellite loading');
  else show('layer-note', ...satelliteTime);
}

/** Traits map.js needs to place the camera. */
export const currentView = () => ({ id: current, region: Boolean(VIEWS[current].region), radar: Boolean(VIEWS[current].radar), wide: Boolean(VIEWS[current].wide) });

/* ---------- Drawing ---------- */

function drawRaster(tiles, tileSize, opacity) {
  map.addSource(PICTURE.id, { type: 'raster', tiles, ...PICTURE.tiles, tileSize });
  map.addLayer({ id: PICTURE.id, type: 'raster', source: PICTURE.id, paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0 } }, firstLabel);
}

function drawAreas(areas) {
  map.getSource('areas').setData({
    type: 'FeatureCollection',
    features: areas.map(({ geometry, color, outline, text }, i) => ({ type: 'Feature', geometry, properties: { color, outline: Boolean(outline), text, order: -i } })),
  });
}

let base = []; // the map style's own roads, state lines and city names
let dressed = '';

/** The style's black roads and dim names suit dark radar. Over a colored map, names and state lines turn light. */
function dress(id) {
  const { region } = VIEWS[id];
  const look = VIEWS[id].radar ? 'dark' : region ? 'region' : 'color';
  if (look === dressed) return;
  dressed = look;
  for (const { id: layer, kind, color, halo, width } of base) {
    if (kind === 'road') map.setLayoutProperty(layer, 'visibility', region ? 'none' : 'visible');
    if (kind === 'state') map.setPaintProperty(layer, 'line-color', look === 'dark' ? color : '#dfe5e8');
    if (kind === 'city') {
      map.setPaintProperty(layer, 'text-color', look === 'dark' ? color : '#ffffff');
      map.setPaintProperty(layer, 'text-halo-color', look === 'dark' ? halo : '#0c1013');
      map.setPaintProperty(layer, 'text-halo-width', look === 'dark' ? width : 1.5);
    }
  }
  for (const layer of ['here-dot', 'here-name']) map.setLayoutProperty(layer, 'visibility', region ? 'visible' : 'none');
}

function readBase() {
  base = map.getStyle().layers.flatMap((l) => {
    if (l['source-layer'] === 'transportation') return [{ id: l.id, kind: 'road' }];
    if (l.id === 'boundary_state') return [{ id: l.id, kind: 'state', color: l.paint['line-color'] }];
    if (!/^place_(town|city|state)/.test(l.id)) return [];
    return [{ id: l.id, kind: 'city', color: l.paint?.['text-color'], halo: l.paint?.['text-halo-color'], width: l.paint?.['text-halo-width'] }];
  });
}

function drawKey(entries) {
  $('layer-key').replaceChildren(...entries.map(([color, label, outline]) => {
    const item = make('li', '', label);
    const swatch = document.createElement('i');
    swatch.style.border = `0.15rem solid ${color}`;
    if (!outline) swatch.style.background = color;
    item.prepend(swatch);
    return item;
  }));
}

function go(id) {
  current = id;
  const turn = ++drawn;
  if (map.getLayer(PICTURE.id)) map.removeLayer(PICTURE.id);
  if (map.getSource(PICTURE.id)) map.removeSource(PICTURE.id);
  hooks.forgetPicture();
  drawAreas([]);
  $('layer-title').textContent = VIEWS[id].title();
  dress(id);
  hooks.changed(); // moves the map first, so tiles load only for the final position
  VIEWS[id].draw(() => turn !== drawn);
}

/* ---------- Taking turns ---------- */

const available = () => ORDER.filter((id) => VIEWS[id].ready());

/** The maps, other than radar, that can take a turn now. rotation.js decides when. */
export const mapTurns = () => (map ? turnTakers(available().map((id) => ({ id, storm: Boolean(VIEWS[id].near), near: Boolean(VIEWS[id].near?.()), failed: Boolean(VIEWS[id].failed?.()) })), rainNow) : []);

export const mapEnded = () => !VIEWS[current].ready();

export function showMap(id) {
  if (map && id !== current) go(id);
}

/* ---------- Feeds ---------- */

const PRODUCTS = ['day1otlk_cat', 'day1otlk_torn', 'day1otlk_wind', 'day1otlk_hail', 'day2otlk_cat', 'day3otlk_cat'];

async function loadOutlook(id) {
  try {
    const next = readOutlook(await getJson(`${SPC}/${id}.nolyr.geojson`), Date.now());
    if (!next) throw new Error('outlook expired');
    outlooks[id] = { ...next, ends: Date.now() + 2 * HOUR };
  } catch (err) {
    console.warn(`${id} failed`, err.message);
    // A recent copy is still good for a while.
    if (outlooks[id] && outlooks[id].ends < Date.now()) delete outlooks[id];
  }
}

const lists = patience();

/** One of the two lists, or the copy from before when it fails. Each entry still drops off at its own end time. */
async function loadList(name, path, read, before) {
  if (lists.waiting(name, Date.now())) return before;
  try {
    const list = read(await getJson(iemFile(path)), Date.now());
    failed[name] = false;
    lists.worked(name);
    return list;
  } catch (err) {
    console.warn(`${name} failed`, err.message);
    failed[name] = true;
    lists.failed(name, Date.now());
    return before;
  }
}

/** False when a list failed, so it is tried again sooner. It says so on every view, as a map has its turn only now and then. */
async function loadWatches() {
  [watches, discussions] = await Promise.all([
    loadList('watches', '/json/spcwatch.py', readWatches, watches),
    loadList('discussions', '/api/1/nws/spc_mcd.geojson', readDiscussions, discussions),
  ]);
  show('watch-status', failed.watches ? NO_WATCHES : failed.discussions ? 'Storm discussions unavailable' : '', failed.watches || failed.discussions);
  if (current === 'watches' && VIEWS.watches.ready()) VIEWS.watches.draw(); // it may be on screen
  return !failed.watches && !failed.discussions;
}

const RAIN_ZOOM = 6;
const RAIN_RADIUS = 55; // pixels, about 60 nautical miles at this zoom
const RAIN_SHARE = 0.03;

/** The pixels of one map tile, as RGBA. */
async function readTile(url) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), 15_000);
  try {
    const res = await fetch(url, { signal: control.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const image = await createImageBitmap(await res.blob());
    const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
    const c = canvas.getContext('2d');
    c.drawImage(image, 0, 0);
    return c.getImageData(0, 0, 256, 256).data;
  } finally {
    clearTimeout(timer);
  }
}

/** Read one map tile to see whether it has rain near this place. */
async function rainNear(layer) {
  const { x, y, px, py } = tileAt(CENTER, RAIN_ZOOM);
  const url = iemTiles(layer)[0].replace('{z}', RAIN_ZOOM).replace('{x}', x).replace('{y}', y);
  return shareColored(await readTile(url), px, py, RAIN_RADIUS) > RAIN_SHARE;
}

const CLEAN_LATE_MS = 15 * 60_000;

/**
 * True when NOAA's cleaned radar has no color anywhere on the radar map. It is asked for by its exact time, so an old
 * picture cannot pass for a new one: a time the source does not have is an error, not an empty tile.
 */
export async function emptyRadar() {
  const info = await getJson(iemFile('/data/gis/images/4326/mrms/lcref.json'));
  const at = Date.parse(info?.meta?.end_valid);
  if (Number.isNaN(at)) throw new TypeError('cleaned radar time missing');
  if (Math.abs(Date.now() - at) > CLEAN_LATE_MS) throw new Error('cleaned radar delayed');
  const layer = `mrms::lcref-${new Date(at).toISOString().replace(/\D/g, '').slice(0, 12)}`;
  const { clientWidth, clientHeight } = map.getContainer();
  const tiles = tilesAround(CENTER, POSITIONS.metro.zoom, Math.max(clientWidth, clientHeight), RAIN_ZOOM); // square, so a turned phone is covered too
  const pixels = await Promise.all(tiles.map(({ x, y }) => readTile(`${IEM}/cache/tile.py/1.0.0/${layer}/${RAIN_ZOOM}/${x}/${y}.png`)));
  return pixels.every((data) => data.every((value, i) => i % 4 !== 3 || value === 0));
}

async function loadRain() {
  try {
    [rainNow, rainToday] = await Promise.all([rainNear('q2-n1p-900913'), rainNear('q2-p24h-900913')]);
  } catch (err) {
    console.warn('rain check failed', err.message);
    rainNow = false;
    rainToday = false;
  }
}

/* ---------- Start ---------- */

/** @param {{ changed: () => void }} options */
export function startViews(theMap, label, options) {
  map = theMap;
  firstLabel = label;
  hooks = options;
  readBase();
  map.addSource('areas', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'areas-fill', type: 'fill', source: 'areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'outline'], 0, 0.35] } }, firstLabel);
  map.addLayer({ id: 'areas-line', type: 'line', source: 'areas', paint: { 'line-color': ['get', 'color'], 'line-width': 3 } }, firstLabel);
  map.addLayer({
    id: 'areas-text',
    type: 'symbol',
    source: 'areas',
    // Where names collide, the one drawn on top keeps its name.
    layout: { 'symbol-sort-key': ['get', 'order'], 'text-field': ['get', 'text'], 'text-font': ['Noto Sans Regular'], 'text-size': 19 },
    paint: { 'text-color': '#fff', 'text-halo-color': '#0c1013', 'text-halo-width': 2 },
  });

  map.addSource('here', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: HERE } } });
  map.addLayer({ id: 'here-dot', type: 'circle', source: 'here', paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-color': '#0c1013', 'circle-stroke-width': 2 } });
  map.addLayer({
    id: 'here-name',
    type: 'symbol',
    source: 'here',
    layout: { 'text-field': PLACE.name, 'text-font': ['Noto Sans Regular'], 'text-size': 17, 'text-anchor': 'left', 'text-offset': [0.6, 0], 'text-allow-overlap': true },
    paint: { 'text-color': '#fff', 'text-halo-color': '#0c1013', 'text-halo-width': 2 },
  });

  every(FEEDS_MS, async () => {
    await Promise.all([...PRODUCTS.map(loadOutlook), loadRain()]);
    outlookFailed = !today.ready();
  });
  every(FEEDS_MS, loadWatches);
  go('radar');
}
