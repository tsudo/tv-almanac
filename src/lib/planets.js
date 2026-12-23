// Which planets are up, from NASA JPL's approximate orbits (valid 1800 to 2050). Good to a small part of a degree.
import { earthTurn } from './orbit.js';

const RAD = Math.PI / 180;
const DAY = 86_400_000;
const J2000 = Date.UTC(2000, 0, 1, 12);
const TILT = 23.43928 * RAD;

// Each pair is the value in 2000 and its change per century:
// size, eccentricity, tilt, mean longitude, longitude of perihelion, longitude of the ascending node.
const EARTH = [[1.00000261, 0.00000562], [0.01671123, -0.00004392], [-0.00001531, -0.01294668], [100.46457166, 35999.37244981], [102.93768193, 0.32327364], [0, 0]];
const PLANETS = {
  Venus: [[0.72333566, 0.0000039], [0.00677672, -0.00004107], [3.39467605, -0.0007889], [181.9790995, 58517.81538729], [131.60246718, 0.00268329], [76.67984255, -0.27769418]],
  Mars: [[1.52371034, 0.00001847], [0.0933941, 0.00007882], [1.84969142, -0.00813131], [-4.55343205, 19140.30268499], [-23.94362959, 0.44441088], [49.55953891, -0.29257343]],
  Jupiter: [[5.202887, -0.00011607], [0.04838624, -0.00013253], [1.30439695, -0.00183714], [34.39644051, 3034.74612775], [14.72847983, 0.21252668], [100.47390909, 0.20469106]],
  Saturn: [[9.53667594, -0.0012506], [0.05386179, -0.00050991], [2.48599187, 0.00193609], [49.95424423, 1222.49362201], [92.59887831, -0.41897216], [113.66242448, -0.28867794]],
};

/** Position around the sun. */
function place(elements, now) {
  const century = (now - J2000) / DAY / 36525;
  const [a, e, tilt, long, low, node] = elements.map(([start, rate]) => start + rate * century);
  const mean = (((long - low) % 360) * RAD);
  let E = mean;
  for (let i = 0; i < 8; i += 1) E = mean + e * Math.sin(E);
  const x = a * (Math.cos(E) - e);
  const y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const [w, n, i] = [(low - node) * RAD, node * RAD, tilt * RAD];
  const u = x * Math.cos(w) - y * Math.sin(w);
  const v = x * Math.sin(w) + y * Math.cos(w);
  return [u * Math.cos(n) - v * Math.sin(n) * Math.cos(i), u * Math.sin(n) + v * Math.cos(n) * Math.cos(i), v * Math.sin(i)];
}

/** Height above the horizon and compass bearing, in degrees, of a point in the sky at `across` (right ascension) and `up` (declination). */
export function horizontal(across, up, now, { lat, lon }) {
  const [d, here] = [up * RAD, lat * RAD];
  const hour = (earthTurn(now) + lon - across) * RAD;
  const height = Math.asin(Math.sin(here) * Math.sin(d) + Math.cos(here) * Math.cos(d) * Math.cos(hour));
  const bearing = Math.atan2(-Math.cos(d) * Math.sin(hour), Math.sin(d) * Math.cos(here) - Math.cos(d) * Math.sin(here) * Math.cos(hour));
  return { height: height / RAD, bearing: (bearing / RAD + 360) % 360 };
}

/** A star's place, from its year 2000 position. The slow wobble of Earth's axis has moved it a little since. */
export function starAt(across, up, now, place) {
  const years = (now - J2000) / DAY / 365.25;
  const [a, d] = [across * RAD, Math.max(-88, Math.min(88, up)) * RAD];
  return horizontal(across + years * (0.012812 + 0.005567 * Math.sin(a) * Math.tan(d)), up + years * 0.005567 * Math.cos(a), now, place);
}

/** The Moon's place, good to about half a degree. */
export function moonAt(now, place) {
  const t = (now - J2000) / DAY / 36525;
  const [d, m, mm, f] = [297.8502 + 445267.1114 * t, 357.5291 + 35999.0503 * t, 134.9634 + 477198.8675 * t, 93.2721 + 483202.0175 * t].map((x) => (x % 360) * RAD);
  const long = (218.3164 + 481267.8812 * t + 6.289 * Math.sin(mm) + 1.274 * Math.sin(2 * d - mm) + 0.658 * Math.sin(2 * d) + 0.214 * Math.sin(2 * mm) - 0.186 * Math.sin(m) - 0.114 * Math.sin(2 * f)) * RAD;
  const wide = (5.128 * Math.sin(f) + 0.281 * Math.sin(mm + f) + 0.278 * Math.sin(mm - f) + 0.173 * Math.sin(2 * d - f)) * RAD;
  const across = Math.atan2(Math.sin(long) * Math.cos(TILT) - Math.tan(wide) * Math.sin(TILT), Math.cos(long));
  const up = Math.asin(Math.sin(wide) * Math.cos(TILT) + Math.cos(wide) * Math.sin(TILT) * Math.sin(long));
  const seen = horizontal(across / RAD, up / RAD, now, place);
  return { ...seen, height: seen.height - 0.95 * Math.cos(seen.height * RAD) }; // it is close enough that standing on the surface lowers it
}

/** Height above the horizon and compass bearing of each planet, in degrees. */
export function planetsAt(now, here) {
  const earth = place(EARTH, now);
  // The tables use the year 2000 sky. Turning by the slow wobble since then lines them up with today's horizon.
  const wobble = 1.3969713 * ((now - J2000) / DAY / 36525) * RAD;
  return Object.entries(PLANETS).map(([name, elements]) => {
    const [x, y, z] = place(elements, now).map((v, i) => v - earth[i]);
    const long = Math.atan2(y, x) + wobble;
    const flat = Math.hypot(x, y);
    const [ex, ey, ez] = [flat * Math.cos(long), flat * Math.sin(long), z];
    const across = Math.atan2(ey * Math.cos(TILT) - ez * Math.sin(TILT), ex);
    const up = Math.asin((ey * Math.sin(TILT) + ez * Math.cos(TILT)) / Math.hypot(ex, ey, ez));
    return { name, ...horizontal(across / RAD, up / RAD, now, here) };
  });
}
