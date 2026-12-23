import { Map as GLMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { VIEWS } from '../lib/place.js';
import { boundsOf } from '../lib/logic.js';
import { $, clock, every, getJson, show } from './util.js';
import { currentView, startViews } from './views.js';

const FRAMES = ['m50m', 'm40m', 'm30m', 'm20m', 'm10m', 'now'];
const LAST = FRAMES.length - 1;
const FRAME_MS = 700;
const HOLD_FRAMES = 3; // pause on the newest frame
const RADAR_MS = 5 * 60_000;
const RADAR_LATE_MS = 15 * 60_000;
const EMPTY = { type: 'FeatureCollection', features: [] };

let map;
let ready = false;
let stormShape = null;
let stormHolds = false; // a warning on screen holds the map. A dismissed one only keeps its outline.
let paused = false; // true while anything covers the map
const covers = new Set();
let missedRadar = false; // a radar update was skipped while the map was covered
let updateRadar = () => {};

// A picture is brief and radar follows it, so only the long covers stop the downloads.
const away = () => covers.has('zen') || covers.has('night');

const isWide = () => currentView().wide;

/* ---------- Views ---------- */

function applyView() {
  if (!ready) return;
  const wide = isWide();
  const view = currentView();
  $('radar-status').hidden = !view.radar;
  map.getSource('storm').setData(stormShape ? { type: 'Feature', properties: {}, geometry: stormShape } : EMPTY);
  // The wide view shows the newest frame only: a full loop is too many tiles for a TV.
  for (const frame of FRAMES) {
    map.setLayoutProperty(`radar-${frame}`, 'visibility', !view.radar || (wide && frame !== 'now') ? 'none' : 'visible');
  }
  const bounds = stormHolds && boundsOf(stormShape);
  if (bounds) map.fitBounds(bounds, { padding: 60, maxZoom: 9, animate: false });
  else map.jumpTo(wide ? VIEWS.national : view.region ? VIEWS.region : VIEWS.metro);
}

/** Outline a warned area if it has a shape, and move to it while the warning holds the screen. */
export function showStorm(geometry, holds) {
  if (holds === stormHolds && JSON.stringify(geometry) === JSON.stringify(stormShape)) return;
  stormShape = geometry;
  stormHolds = holds;
  applyView();
}

/** Stop the radar loop while the map is out of sight, and its downloads under Zen or the overnight clock. */
export function pauseMap(value, why) {
  if (value) covers.add(why);
  else covers.delete(why);
  paused = covers.size > 0;
  if (missedRadar && !away()) {
    missedRadar = false;
    updateRadar();
  }
}

export const mapReady = () => ready;

/* ---------- Radar ---------- */

const radarTiles = (frame) => {
  const layer = frame === 'now' ? 'nexrad-n0q-900913' : `nexrad-n0q-900913-${frame}`;
  return [`https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/${layer}/{z}/{x}/{y}.png?t=${Math.floor(Date.now() / RADAR_MS)}`];
};

function startRadar(firstLabel) {
  for (const frame of FRAMES) {
    map.addSource(`radar-${frame}`, { type: 'raster', tiles: radarTiles(frame), tileSize: 256, maxzoom: 9 });
    map.addLayer({
      id: `radar-${frame}`,
      type: 'raster',
      source: `radar-${frame}`,
      paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0 },
    }, firstLabel);
  }

  let step = LAST;
  const draw = (n, opacity) => map.setPaintProperty(`radar-${FRAMES[n]}`, 'raster-opacity', opacity);
  draw(LAST, 0.75);
  setInterval(() => {
    if (paused || !currentView().radar) return;
    const before = Math.min(step, LAST);
    step = isWide() ? LAST : (step + 1) % (LAST + HOLD_FRAMES);
    const after = Math.min(step, LAST);
    if (before === after) return;
    draw(before, 0);
    draw(after, 0.75);
  }, FRAME_MS);

  let first = true;
  updateRadar = every(RADAR_MS, async () => {
    if (away()) {
      missedRadar = true;
      return;
    }
    if (!first) for (const frame of FRAMES) map.getSource(`radar-${frame}`).setTiles(radarTiles(frame));
    first = false;
    try {
      const info = await getJson('https://mesonet.agron.iastate.edu/data/gis/images/4326/USCOMP/n0q_0.json');
      const at = Date.parse(info?.meta?.valid);
      if (Number.isNaN(at)) throw new TypeError('radar time missing');
      const late = Date.now() - at > RADAR_LATE_MS;
      show('radar-status', `${late ? 'Radar delayed' : 'Radar'} ${clock(at)}`, late);
    } catch (err) {
      console.warn('radar time failed', err.message);
      show('radar-status', 'Radar time unknown', true);
    }
  });
}

/* ---------- Start ---------- */

function mapFailed(message) {
  show('radar-status', message, true);
  $('layer').hidden = true;
}

export function startMap() {
  try {
    setWorkerUrl(workerUrl);
    map = new GLMap({
      container: 'map',
      style: 'https://tiles.openfreemap.org/styles/dark',
      ...VIEWS.metro,
      interactive: false,
      pixelRatio: 1,
      fadeDuration: 0,
      refreshExpiredTiles: false, // startRadar does the updates, and stops them while the map is covered
      attributionControl: { compact: false },
    });
  } catch (err) {
    // MapLibre throws here when the browser has no WebGL2. The rest of the page still works.
    console.error('map failed', err);
    mapFailed('This browser cannot draw the map');
    return;
  }
  map.on('error', (e) => {
    // A missing radar tile is normal: the loop skips it.
    console.warn('map error', e.sourceId ?? '', e.error?.message);
    if (!ready) mapFailed('Map unavailable');
  });
  map.on('webglcontextlost', () => {
    $('radar-status').hidden = false;
    show('radar-status', 'Map stopped, restarting', true);
  });
  map.on('webglcontextrestored', () => show('radar-status', 'Map restarted'));
  map.on('load', () => {
    $('layer').hidden = false;
    const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    startRadar(firstLabel);
    map.addSource('storm', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'storm', type: 'line', source: 'storm', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.5, 7, 5] } });
    ready = true;
    startViews(map, firstLabel, { changed: applyView });
  });
}
