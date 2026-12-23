// Where the space station is, and when it can be seen. Calculated from its published orbit, no feed needed after that.
// A plain ellipse plus the slow drift from Earth's bulge. Good to about 0.2 degrees a day after the orbit was measured.

const RAD = Math.PI / 180;
const DAY = 86_400_000;
const J2000 = Date.UTC(2000, 0, 1, 12);
const MU = 398600.4418; // km^3/s^2
const EARTH = 6378.137; // km, at the equator
const FLATTENING = 1 / 298.257;
const J2 = 1.08262668e-3;
const DARK = -6; // the sun this many degrees below the horizon
const RISE = 10; // passes are timed from this height, as most pass lists do

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const wrap = (deg) => ((deg % 360) + 540) % 360 - 180;

/** Reads one orbit record from CelesTrak. Throws if a field is missing. */
export function readOrbit(record) {
  const field = (name) => {
    const n = Number(record?.[name] ?? NaN);
    if (!Number.isFinite(n)) throw new TypeError(`orbit has no ${name}`);
    return n;
  };
  const epoch = Date.parse(`${record?.EPOCH}Z`);
  if (Number.isNaN(epoch)) throw new TypeError('orbit has no date');
  const motion = (field('MEAN_MOTION') * 2 * Math.PI) / 86400; // radians a second
  const tilt = field('INCLINATION') * RAD;
  const round = field('ECCENTRICITY');
  const size = (MU / motion ** 2) ** (1 / 3);
  const drift = 1.5 * J2 * (EARTH / size) ** 2 * motion;
  return {
    epoch, motion, tilt, round, size,
    speedUp: 2 * Math.PI * field('MEAN_MOTION_DOT'), // radians a day squared
    start: field('MEAN_ANOMALY') * RAD,
    low: field('ARG_OF_PERICENTER') * RAD, lowDrift: drift * (2 - 2.5 * Math.sin(tilt) ** 2),
    node: field('RA_OF_ASC_NODE') * RAD, nodeDrift: -drift * Math.cos(tilt),
  };
}

/** Position in km on axes fixed to the stars. */
function position(o, now) {
  const s = (now - o.epoch) / 1000;
  const mean = o.start + o.motion * s + o.speedUp * (s / 86400) ** 2;
  const angle = mean + 2 * o.round * Math.sin(mean) + o.low + o.lowDrift * s;
  const node = o.node + o.nodeDrift * s;
  const r = o.size * (1 - o.round * Math.cos(mean));
  const [cu, su, cn, sn, ct, st] = [Math.cos(angle), Math.sin(angle), Math.cos(node), Math.sin(node), Math.cos(o.tilt), Math.sin(o.tilt)];
  return [r * (cn * cu - sn * su * ct), r * (sn * cu + cn * su * ct), r * su * st];
}

/** Earth's rotation, in degrees. */
export const earthTurn = (now) => (280.46061837 + 360.98564736629 * ((now - J2000) / DAY)) % 360;

/** Direction of the sun, on the same axes as `position`. */
function sunDirection(now) {
  const d = (now - J2000) / DAY;
  const m = (357.529 + 0.98560028 * d) * RAD;
  const long = (280.459 + 0.98564736 * d + 1.915 * Math.sin(m) + 0.02 * Math.sin(2 * m)) * RAD;
  const tilt = 23.439 * RAD;
  return [Math.cos(long), Math.cos(tilt) * Math.sin(long), Math.sin(tilt) * Math.sin(long)];
}

/** The point on Earth right under the station. */
export function groundPoint(orbit, now) {
  const [x, y, z] = position(orbit, now);
  return { lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: wrap(Math.atan2(y, x) / RAD - earthTurn(now)), miles: (Math.hypot(x, y, z) - 6371) * 0.621371 };
}

/** The point on Earth where the sun is straight overhead. */
export function sunPoint(now) {
  const [x, y, z] = sunDirection(now);
  return { lat: Math.asin(z) / RAD, lon: wrap(Math.atan2(y, x) / RAD - earthTurn(now)) };
}

/** Whether the station is out of Earth's shadow. */
export function inSunlight(orbit, now) {
  const there = position(orbit, now);
  const along = dot(there, sunDirection(now));
  return along > 0 || Math.sqrt(dot(there, there) - along ** 2) > EARTH;
}

function lookFrom(place) {
  const lat = place.lat * RAD;
  const c = 1 / Math.sqrt(1 - (2 * FLATTENING - FLATTENING ** 2) * Math.sin(lat) ** 2);
  return (orbit, now) => {
    const turn = (earthTurn(now) + place.lon) * RAD;
    const up = [Math.cos(lat) * Math.cos(turn), Math.cos(lat) * Math.sin(turn), Math.sin(lat)];
    const here = [EARTH * c * up[0], EARTH * c * up[1], EARTH * c * (1 - FLATTENING) ** 2 * up[2]];
    const there = position(orbit, now);
    const line = there.map((v, i) => v - here[i]);
    const east = [-Math.sin(turn), Math.cos(turn), 0];
    const north = [-Math.sin(lat) * Math.cos(turn), -Math.sin(lat) * Math.sin(turn), Math.cos(lat)];
    const sun = sunDirection(now);
    return {
      height: Math.asin(dot(line, up) / Math.hypot(...line)) / RAD,
      bearing: (Math.atan2(dot(line, east), dot(line, north)) / RAD + 360) % 360,
      dark: Math.asin(dot(sun, up)) / RAD < DARK,
      lit: inSunlight(orbit, now),
    };
  };
}

/** The next time the station can be seen: dark sky, station in sunlight, and at least `minHeight` degrees up at its best. */
export function nextPass(orbit, place, now, { minHeight = 20, days = 7 } = {}) {
  const look = lookFrom(place);
  const end = now + days * DAY;
  let pass = null;
  for (let t = now; t < end; t += pass ? 5000 : 30_000) {
    const seen = look(orbit, t);
    if (seen.height > RISE && seen.dark && seen.lit) {
      if (!pass) {
        // Step back to the moment it comes into view.
        let from = t;
        for (let back = t - 5000; back > t - 30_000 && back >= now; back -= 5000) {
          const v = look(orbit, back);
          if (v.height > RISE && v.dark && v.lit) from = back;
        }
        pass = { start: from, from: look(orbit, from).bearing, height: 0 };
      }
      pass.height = Math.max(pass.height, seen.height);
      pass.end = t;
      pass.to = seen.bearing;
    } else if (pass) {
      if (pass.height >= minHeight) return pass;
      pass = null;
    }
  }
  return null;
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compass = (bearing) => COMPASS[Math.round(bearing / 45) % 8];

/** The ground track as lines that stop at the edges of the map, each a list of [lon, lat]. */
export function groundTrack(orbit, from, to, step = 60_000) {
  const lines = [[]];
  for (let t = from; t <= to; t += step) {
    const { lon, lat } = groundPoint(orbit, t);
    const line = lines[lines.length - 1];
    const last = line[line.length - 1];
    if (last && Math.abs(last[0] - lon) > 180) lines.push([[lon, lat]]);
    else line.push([lon, lat]);
  }
  return lines.filter((l) => l.length > 1);
}

/** The night half of a flat world map, as a ring of [lon, lat]. */
export function nightRing(now) {
  const sun = sunPoint(now);
  const slope = Math.tan((Math.abs(sun.lat) < 0.1 ? 0.1 : sun.lat) * RAD);
  const ring = [];
  for (let lon = -180; lon <= 180; lon += 4) ring.push([lon, Math.atan(-Math.cos((lon - sun.lon) * RAD) / slope) / RAD]);
  const pole = sun.lat > 0 ? -90 : 90;
  return [...ring, [180, pole], [-180, pole]];
}
