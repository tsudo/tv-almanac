import mapUrl from 'maplibre-gl/dist/maplibre-gl.mjs?url';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { CLEAR_DRY_RADAR } from '../config/site.js';
import { IEM, iemFile } from '../lib/iem.js';
import { patience } from '../lib/patience.js';
import { VIEWS } from '../lib/place.js';
import { boundsOf } from '../lib/logic.js';
import { $, clock, every, getJson, screenScale, show } from './util.js';
import { PICTURE, currentView, emptyRadar, reportSatellite, startViews } from './views.js';

const FRAMES = ['m50m', 'm40m', 'm30m', 'm20m', 'm10m', 'now'];
const LAST = FRAMES.length - 1;
const FRAME_MS = 700;
const HOLD_FRAMES = 3; // pause on the newest frame
const RADAR_MS = 5 * 60_000;
const RADAR_LATE_MS = 15 * 60_000;
const RADAR_TILES = { tileSize: 256, maxzoom: 9 };
const TILES_WAIT_MS = 30_000; // a radar picture that is not there by now counts as failed, and during a warning it is asked for again
const WATCH_MS = 10_000;
const ANSWER_MS = 75_000; // how long the map supplier gets to answer before it is asked again
const EMPTY_MAX_AGE_MS = 12 * 60_000; // the cleaned radar has to have been found empty this recently
const EMPTY = { type: 'FeatureCollection', features: [] };

let library = null; // MapLibre, once it has arrived
let asks = 0;
let askedAt = 0;
let asking = false;
let map;
let ready = false;
let madeAt = 0;
let unanswered = []; // parts of the map whose supplier has not said where their tiles are
let stormShape = null;
let stormHolds = false; // a warning on screen holds the map. A dismissed one only keeps its outline.
let paused = false; // true while anything covers the map
const covers = new Set();
let missedRadar = false; // a radar update was skipped while the map was covered
let updateRadar = () => {};
let wanted = []; // radar frames to ask for. See askForTiles
let triedAt = 0; // when radar frames were last asked for
let dry = false; // every weather source agrees. See isDry in lib/logic.js
let emptyAt = 0; // when the cleaned radar was last found empty over the whole map

// A picture is brief and radar follows it, so only the long covers stop the downloads.
const away = () => covers.has('zen') || covers.has('night');

const isWide = () => currentView().wide;

/* ---------- Views ---------- */

/** True while the colors on the radar can only be specks: birds, insects and echoes from the ground. Those are left out. */
const onlySpecks = () => CLEAR_DRY_RADAR && dry && Date.now() - emptyAt < EMPTY_MAX_AGE_MS && currentView().id === 'radar';

let clear = false;

function drawSpecks() {
  if (onlySpecks() !== clear) applyView();
}

/** The weather's side of it, sent every few seconds. */
export function setDry(value) {
  dry = value;
  drawSpecks();
}

function applyView() {
  if (!ready || !map.style || !map.getSource('storm')) return; // while the graphics restart, the map has no layers
  const wide = isWide();
  const view = currentView();
  clear = onlySpecks();
  if (view.radar) show('layer-note', clear ? 'Radar shows nothing nearby' : '');
  $('radar-status').hidden = !view.radar;
  map.getSource('storm').setData(stormShape ? { type: 'Feature', properties: {}, geometry: stormShape } : EMPTY);
  // The wide view shows the newest frame only: a full loop is too many tiles for a TV.
  for (const frame of FRAMES) {
    map.setLayoutProperty(`radar-${frame}`, 'visibility', !view.radar || clear || (wide && frame !== 'now') ? 'none' : 'visible');
  }
  const bounds = stormHolds && boundsOf(stormShape);
  if (bounds) map.fitBounds(bounds, { padding: 60, maxZoom: 9, animate: false });
  else map.jumpTo(wide ? VIEWS.national : view.region ? VIEWS.region : VIEWS.metro);
  reportRadar();
}

/** Outline a warned area if it has a shape, and move to it while the warning holds the screen. */
export function showStorm(geometry, holds) {
  if (holds === stormHolds && JSON.stringify(geometry) === JSON.stringify(stormShape)) return;
  stormShape = geometry;
  stormHolds = holds;
  triedAt = 0; // a warning is worth a try at once
  applyView();
}

/** Stop the radar loop while the map is out of sight, and its downloads under Zen or the overnight clock. */
export function pauseMap(value, why) {
  if (value) covers.add(why);
  else covers.delete(why);
  paused = covers.size > 0;
  reportRadar();
  if (missedRadar && !away()) {
    missedRadar = false;
    updateRadar();
  }
}

export const mapReady = () => ready;

/* ---------- Radar ---------- */

const radarTiles = (frame) => {
  const layer = frame === 'now' ? 'nexrad-n0q-900913' : `nexrad-n0q-900913-${frame}`;
  return [`${IEM}/cache/tile.py/1.0.0/${layer}/{z}/{x}/{y}.png?t=${Math.floor(Date.now() / RADAR_MS)}`];
};

const tiles = new Map(); // the last tile the map made for each source and place, as `source key`
const askedFor = new WeakMap(); // when each of them was last asked for
let answered = new WeakSet(); // tiles that arrived or failed since the radar was last asked for
let radarAt; // the time of the newest radar: 0 when its source does not say, undefined until it was asked
let pictureAt = 0; // the time of the radar on the map
let waitingSince = 0;
const refusals = patience(); // by tile address, without the time at its end

const withoutTime = (url) => url.split('?')[0];

/**
 * The map asks for a failed tile again each time its view comes back, about once a minute. A source that refuses because it
 * has too much to do (429) would never get a rest, so a tile that keeps failing is asked for less and less often. The browser
 * does not tell a refusal from another failure here, so every failure counts. A warning does not wait.
 */
function holdBack(url) {
  if (!stormHolds && url.startsWith(IEM) && refusals.waiting(withoutTime(url), Date.now())) throw new Error('not asked for again yet');
}

/** A tile of the radar, or of the other picture on the map, was asked for, arrived or failed. */
function noteTile({ sourceId, tile }, done) {
  if (!tile || !(sourceId?.startsWith('radar-') || sourceId === PICTURE.id)) return;
  tiles.set(`${sourceId} ${tile.tileID.key}`, tile);
  if (done) {
    answered.add(tile);
    const { z, x, y } = tile.tileID.canonical;
    const address = map.style && map.getSource(sourceId)?.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y);
    if (tile.state === 'errored' && address) refusals.failed(withoutTime(address), Date.now());
    else if (tile.state === 'loaded' && address) refusals.worked(withoutTime(address));
  } else askedFor.set(tile, Date.now());
  if (sourceId === 'radar-now') reportRadar();
  if (sourceId === PICTURE.id) reportSatellite();
}

/** The tiles that a source needs to fill the map. Undefined for one that was never asked for. */
const tilesOf = (source, size = RADAR_TILES) => map.coveringTiles({ ...size, roundZoom: true }).map(({ key }) => tiles.get(`${source} ${key}`));

/** The map waits forever for a tile, and asks for 16 at most at once. So a source that hangs would stop every later update. */
function giveUpOnTiles() {
  for (const tile of tiles.values()) {
    if (Date.now() - askedFor.get(tile) > TILES_WAIT_MS) tile.abortController?.abort(); // it then counts as failed. Only an open request has one
  }
}

const isDrawn = (tile) => Boolean(tile?.hasData());

/**
 * Asks for the wanted radar frames, and during a warning every 30 seconds for the newest one until all of it is there. Never while
 * a radar tile is still on its way: the map does not stop that first request, so a source that hangs would keep its place for good.
 */
function askForTiles() {
  if (away() || !map.style || !map.getSource('radar-now')) return;
  if (stormHolds && !wanted.length && Date.now() - triedAt > TILES_WAIT_MS && currentView().radar && !clear && !tilesOf('radar-now').every(isDrawn)) wanted = ['now'];
  const radar = [...tiles].filter(([name]) => name.startsWith('radar-')).map(([, tile]) => tile);
  if (!wanted.length || radar.some(({ abortController }) => abortController && !abortController.signal.aborted)) return;
  triedAt = Date.now();
  for (const tile of radar) askedFor.set(tile, triedAt);
  for (const frame of wanted) map.getSource(`radar-${frame}`).setTiles(radarTiles(frame));
  wanted = [];
}

/** How much of the picture that takes turns with the radar is on the map: 'all', 'some' or 'none' of it, or 'waiting' while it may still come. */
function pictureShown() {
  const needed = tilesOf(PICTURE.id, PICTURE.tiles);
  // A tile that was given up while it still waited in line has no error, only the stop signal.
  const failed = needed.filter((tile) => tile?.state === 'errored' || (!isDrawn(tile) && tile?.abortController?.signal.aborted)).length;
  if (failed) return failed === needed.length ? 'none' : 'some';
  return needed.every(isDrawn) ? 'all' : 'waiting';
}

/** The next picture uses the same source name, so what is known about the last one has to go. */
function forgetPicture() {
  for (const name of tiles.keys()) if (name.startsWith(`${PICTURE.id} `)) tiles.delete(name);
}

/** Says how old the radar on the map is, but only when all of it is there: an empty map must not pass for a dry one. */
function reportRadar() {
  if (!ready || !map.style || !map.getSource('radar-now') || !currentView().radar) return;
  const needed = clear ? [] : tilesOf('radar-now'); // left out as specks, so there is nothing to wait for
  const failed = needed.filter((tile) => tile?.state === 'errored').length;
  const whole = needed.every(isDrawn);
  if (whole || failed) waitingSince = 0;
  else waitingSince ||= Date.now();

  if (failed) show('radar-status', failed === needed.length ? 'Radar unavailable' : 'Radar incomplete', true);
  else if (!whole && Date.now() - waitingSince > TILES_WAIT_MS) show('radar-status', 'Radar unavailable', true);
  else if (!whole || radarAt === undefined) show('radar-status', 'Radar loading');
  else {
    if (needed.every((tile) => answered.has(tile))) pictureAt = radarAt; // until then the map still has the one before
    const late = Date.now() - pictureAt > RADAR_LATE_MS;
    show('radar-status', pictureAt ? `${late ? 'Radar delayed' : 'Radar'} ${clock(pictureAt)}` : 'Radar time unknown', late);
  }
}

function startRadar(firstLabel) {
  for (const frame of FRAMES) {
    map.addSource(`radar-${frame}`, { type: 'raster', tiles: radarTiles(frame), ...RADAR_TILES });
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
    giveUpOnTiles();
    askForTiles();
    if (paused || !currentView().radar) return;
    reportRadar();
    const before = Math.min(step, LAST);
    step = isWide() ? LAST : (step + 1) % (LAST + HOLD_FRAMES);
    while (step < LAST && !tilesOf(`radar-${FRAMES[step]}`).every(isDrawn)) step += 1; // a frame with a hole would show rain that comes and goes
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
    if (!first) {
      answered = new WeakSet();
      wanted = FRAMES;
    }
    first = false;
    let fresh = false;
    try {
      const info = await getJson(iemFile('/data/gis/images/4326/USCOMP/n0q_0.json'));
      const at = Date.parse(info?.meta?.valid);
      if (Number.isNaN(at)) throw new TypeError('radar time missing');
      radarAt = at;
      fresh = Date.now() - at <= RADAR_LATE_MS;
    } catch (err) {
      console.warn('radar time failed', err.message);
      radarAt = 0;
    }
    reportRadar();
    if (CLEAR_DRY_RADAR && fresh) return checkEmpty();
    emptyAt = 0; // a radar that is late or has no time cannot be called clear
    drawSpecks();
  });
}

async function checkEmpty() {
  const size = `${window.innerWidth} ${window.innerHeight}`;
  try {
    const empty = await emptyRadar();
    emptyAt = empty && size === `${window.innerWidth} ${window.innerHeight}` ? Date.now() : 0; // or it was for a smaller map
  } catch (err) {
    console.warn('cleaned radar failed', err.message);
    emptyAt = 0;
  }
  drawSpecks();
}

/* ---------- Start ---------- */

function mapFailed(message) {
  show('radar-status', message, true);
  $('layer').hidden = true;
}

/** Makes the map. False when the browser refused. */
function makeMap() {
  madeAt = Date.now();
  unanswered = [];
  let made;
  try {
    library.setWorkerUrl(workerUrl);
    made = new library.Map({
      container: 'map',
      style: 'https://tiles.openfreemap.org/styles/dark',
      ...VIEWS.metro,
      interactive: false,
      pixelRatio: screenScale(), // main.css makes the map this much smaller, then enlarges it, so names and lines grow with the screen
      fadeDuration: 0,
      transformRequest: holdBack,
      refreshExpiredTiles: false, // startRadar does the updates, and stops them while the map is covered
      attributionControl: { compact: false },
    });
  } catch (err) {
    console.error('map failed', err);
    map = null;
    return false;
  }
  map = made;
  map.on('error', (e) => {
    console.warn('map error', e.sourceId ?? '', e.error?.message);
    noteTile(e, true);
    if (!ready && map === made) mapFailed('Map unavailable');
  });
  map.on('sourcedataloading', (e) => noteTile(e, false));
  map.on('sourcedata', (e) => noteTile(e, true)); // also a tile that the source does not have
  map.on('webglcontextlost', () => {
    tiles.clear(); // the map makes new ones after
    $('radar-status').hidden = false;
    show('radar-status', 'Map stopped, restarting', true);
  });
  map.on('webglcontextrestored', () => show('radar-status', 'Map restarted'));
  map.on('style.load', applyView); // after a graphics restart, for a warning that came during it
  // The list of layers is enough to start on. 'load' would also wait for roads and names, so a slow supplier would hold up radar.
  map.once('style.load', () => {
    $('layer').hidden = false;
    const { layers, sources } = map.getStyle();
    unanswered = Object.keys(sources).filter((id) => sources[id].url).map((id) => ({ id, asked: Date.now() }));
    const firstLabel = layers.find((l) => l.type === 'symbol')?.id;
    startRadar(firstLabel);
    map.addSource('storm', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'storm', type: 'line', source: 'storm', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.5, 7, 5] } });
    ready = true;
    startViews(map, firstLabel, { changed: applyView, pictureShown, forgetPicture });
  });
  return true;
}

/**
 * MapLibre asks its supplier once. After an outage at the start the map, or its roads and names, would be missing until
 * the daily reload, so this asks again.
 */
function watchMap() {
  if (document.hidden) return;
  const now = Date.now();
  if (!library) {
    if (!asking || now - askedAt > ANSWER_MS) loadMap();
    return;
  }
  if (!ready && now - madeAt > ANSWER_MS) {
    mapFailed('Map unavailable');
    map?.remove();
    makeMap();
    return;
  }
  if (!map?.style) return; // gone while the graphics restart, and put back after
  unanswered = unanswered.filter(({ id }) => !map.getSource(id).tiles);
  for (const part of unanswered) {
    if (now - part.asked <= ANSWER_MS) continue;
    part.asked = now;
    const source = map.getSource(part.id);
    source.setUrl(source.url);
  }
}

let watching = 0;

/** Loads MapLibre, then makes the map. It is a large file of its own, so the clock, weather and alerts never wait for it. */
async function loadMap() {
  asks += 1;
  askedAt = Date.now();
  asking = true;
  const mine = asks;
  let loaded;
  try {
    // A browser can remember a failed address, so each new try has its own.
    loaded = await import(/* @vite-ignore */ mine === 1 ? mapUrl : `${mapUrl}?try=${mine}`);
  } catch (err) {
    console.warn('map software failed', err.message);
    if (mine !== asks || library) return;
    asking = false;
    mapFailed('Map unavailable');
    return;
  }
  if (library) return; // an earlier try arrived first
  library = loaded;
  // MapLibre throws when the browser has no WebGL2. The rest of the page still works.
  if (makeMap()) return;
  clearInterval(watching);
  mapFailed('This browser cannot draw the map');
}

export function startMap() {
  watching = setInterval(watchMap, WATCH_MS);
  window.addEventListener('resize', () => {
    map?.setPixelRatio(screenScale());
    emptyAt = 0; // a larger map shows places that were not checked
    drawSpecks();
  });
  loadMap();
}
