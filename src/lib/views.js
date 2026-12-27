// Rules for the rotating weather maps. No page or network code here, so all of it is tested.

import { NEARBY } from './place.js';

const GRID = 0.5; // degrees

const polygonsOf = (geometry) => {
  if (geometry?.type === 'Polygon') return [geometry.coordinates];
  return geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
};

function inRing([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

/** True when a [lon, lat] point is in the shape and not in one of its holes. */
export const inside = (point, geometry) =>
  polygonsOf(geometry).some(([outer, ...holes]) => inRing(point, outer) && !holes.some((hole) => inRing(point, hole)));

/** True when a shape reaches the area around the place. */
export function isNearby(geometry, { west, east, south, north } = NEARBY) {
  // A small shape can sit between grid points, so its own corners are checked too.
  if (polygonsOf(geometry).some((rings) => rings[0].some(([x, y]) => x >= west && x <= east && y >= south && y <= north))) return true;
  for (let x = west; x <= east; x += GRID) {
    for (let y = south; y <= north; y += GRID) if (inside([x, y], geometry)) return true;
  }
  return false;
}

const RISKS = {
  TSTM: 'Thunderstorms',
  MRGL: 'Marginal, 1 of 5',
  SLGT: 'Slight, 2 of 5',
  ENH: 'Enhanced, 3 of 5',
  MDT: 'Moderate, 4 of 5',
  HIGH: 'High, 5 of 5',
};

/**
 * One Storm Prediction Center outlook, ready to draw: when it starts, its areas from lowest to highest risk,
 * and whether a severe risk is near. Returns null when the outlook has expired.
 */
export function readOutlook(body, now, box = NEARBY) {
  if (!Array.isArray(body?.features)) throw new TypeError('outlook has no features');
  // A quiet day still has one empty feature that carries the times.
  const times = body.features[0]?.properties;
  if (!times || !(Date.parse(times.EXPIRE_ISO) > now)) return null;
  const areas = body.features
    .filter((f) => polygonsOf(f.geometry).length)
    .map(({ geometry, properties: p }) => {
      const chance = Number(p.LABEL);
      const intensity = p.LABEL.startsWith('CIG'); // marks where storms could be stronger than usual
      const label = RISKS[p.LABEL] ?? (intensity ? 'Stronger storms possible' : chance > 0 ? `${Math.round(chance * 100)}%` : p.LABEL2);
      return { geometry, label, color: intensity ? '#dfe5e8' : p.fill, outline: intensity, severe: p.LABEL !== 'TSTM', rank: intensity ? 0 : p.DN };
    })
    .sort((a, b) => a.rank - b.rank);
  return { starts: Date.parse(times.VALID_ISO), areas, near: areas.some((a) => a.severe && isNearby(a.geometry, box)) };
}

/** The highest area that covers a point, or null. */
export const riskAt = (point, areas) => areas.filter((a) => !a.outline && inside(point, a.geometry)).pop() ?? null;

const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

/** Active watches and mesoscale discussions, with discussions first so watches draw on top. */
export function readWatches(watches, discussions, now) {
  if (!Array.isArray(watches?.features) || !Array.isArray(discussions?.features)) throw new TypeError('watch list missing');
  const active = (f) => Date.parse(f.properties.expire) > now && polygonsOf(f.geometry).length;
  const list = [
    ...discussions.features.filter(active).map(({ geometry, properties: p }) => ({
      geometry, kind: 'discussion', color: '#ffb454', ends: Date.parse(p.expire),
      label: sentence((p.concerning ?? '').split('...')[0].trim() || 'Storm discussion'),
    })),
    ...watches.features.filter(active).map(({ geometry, properties: p }) => ({
      geometry, kind: p.type === 'TOR' ? 'tornado' : 'severe', color: p.type === 'TOR' ? '#ff6b6b' : '#6bb8ff', ends: Date.parse(p.expire),
      label: `${p.type === 'TOR' ? 'Tornado' : 'Severe thunderstorm'} watch ${p.number}`,
    })),
  ];
  return list.map((w) => ({ ...w, near: isNearby(w.geometry) }));
}

/**
 * What the main frame shows next: radar, another map, some pictures, then radar again. Each flag says that kind can show.
 * `more` is true while this run of pictures has some left.
 */
export function nextStep(step, { radar, maps, pictures }, more = false) {
  if (step === 'picture' && pictures && more) return 'picture';
  const order = { radar: ['map', 'picture'], map: ['picture', 'radar'], picture: ['radar', 'map', 'picture'] }[step];
  const can = { radar, map: maps, picture: pictures };
  return order.find((s) => can[s]) ?? 'radar';
}

/** The map after the last one shown, starting over at the end or when that one is gone. */
export const nextMap = (last, maps) => maps[(maps.indexOf(last) + 1) % maps.length];

/**
 * Maps that may take a turn by themselves. Storm maps wait until they are near, except today's outlook.
 * While it rains nearby, only the national radar and storm maps that are near interrupt the radar.
 * @param {{ id: string, storm: boolean, near: boolean }[]} ready maps with data
 */
export const turnTakers = (ready, raining) => ready
  .filter((v) => v.id !== 'radar' && (v.id === 'national' || (raining ? v.storm && v.near : !v.storm || v.near || v.id === 'outlook')))
  .map((v) => v.id);

/** Where a point falls on the 256 pixel map tile that holds it. */
export function tileAt({ lat, lon }, zoom) {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  return { x: Math.floor(x), y: Math.floor(y), px: Math.floor((x % 1) * 256), py: Math.floor((y % 1) * 256) };
}

/**
 * Every tile at `zoom` under a square map `size` pixels wide, centered on a point and drawn at `mapZoom`. It is worked out
 * from the settings, because the map itself may be showing another area, such as a warned county.
 */
export function tilesAround(point, mapZoom, size, zoom) {
  const center = tileAt(point, zoom);
  const reach = size / 2 / (512 * 2 ** (mapZoom - zoom)); // MapLibre's world is 512 pixels wide at zoom 0
  const range = (at) => {
    const from = Math.floor(at - reach);
    return Array.from({ length: Math.floor(at + reach) - from + 1 }, (_, i) => from + i);
  };
  const rows = range(center.y + center.py / 256);
  return range(center.x + center.px / 256).flatMap((x) => rows.map((y) => ({ x, y })));
}

/** Share of the pixels within `radius` of a point that have any color. `data` is RGBA, 256 pixels wide. */
export function shareColored(data, px, py, radius) {
  let seen = 0;
  let colored = 0;
  for (let y = Math.max(0, py - radius); y <= Math.min(255, py + radius); y++) {
    for (let x = Math.max(0, px - radius); x <= Math.min(255, px + radius); x++) {
      if ((x - px) ** 2 + (y - py) ** 2 > radius ** 2) continue;
      seen++;
      if (data[(y * 256 + x) * 4 + 3] > 0) colored++;
    }
  }
  return seen ? colored / seen : 0;
}
