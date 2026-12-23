// Sun and moon, calculated from the date and the city-level map center. No feed needed.

const RAD = Math.PI / 180;
const DAY = 86_400_000;
const J2000 = Date.UTC(2000, 0, 1, 12);
const sin = (deg) => Math.sin(deg * RAD);
const cos = (deg) => Math.cos(deg * RAD);

/**
 * Sunrise and sunset in ms for a calendar date, from the standard sunrise equation.
 * Good to about two minutes away from the poles. `height` is the sun's height in degrees: -0.833 is sunrise and sunset,
 * -6, -12 and -18 end the three kinds of twilight.
 */
export function sunTimes(year, month, day, lat, lon, height = -0.833) {
  const n = Math.round((Date.UTC(year, month - 1, day, 12) - J2000) / DAY);
  const noon = n - lon / 360;
  const m = 357.5291 + 0.98560028 * noon;
  const long = m + 1.9148 * sin(m) + 0.02 * sin(2 * m) + 0.0003 * sin(3 * m) + 180 + 102.9372;
  const transit = noon + 0.0053 * sin(m) - 0.0069 * sin(2 * long);
  const sinDec = sin(long) * sin(23.4397);
  const cosHour = (sin(height) - sin(lat) * sinDec) / (cos(lat) * Math.cos(Math.asin(sinDec)));
  const half = Math.acos(cosHour) / RAD / 360;
  return { rise: J2000 + (transit - half) * DAY, set: J2000 + (transit + half) * DAY };
}

/** The sun's apparent longitude in degrees: 0 at the spring equinox, 90 at the summer solstice. Good to 0.01 degrees. */
export function sunLongitude(now) {
  const t = (now - J2000) / DAY / 36525;
  const m = 357.52911 + 35999.05029 * t;
  const center = (1.914602 - 0.004817 * t) * sin(m) + 0.019993 * sin(2 * m) + 0.000289 * sin(3 * m);
  const long = 280.46646 + 36000.76983 * t + center - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * t);
  return ((long % 360) + 360) % 360;
}

const PHASES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];

/** Moon phase from the angle between sun and moon: 0 is new, 180 is full. */
export function moonPhase(now) {
  const t = (now - J2000) / DAY / 36525;
  const d = 297.8502 + 445267.1114 * t;
  const m = 357.5291 + 35999.0503 * t;
  const mm = 134.9634 + 477198.8675 * t;
  const f = 93.2721 + 483202.0175 * t;
  const moon = 6.289 * sin(mm) + 1.274 * sin(2 * d - mm) + 0.658 * sin(2 * d) + 0.214 * sin(2 * mm) - 0.186 * sin(m) - 0.114 * sin(2 * f);
  const sun = 1.915 * sin(m) + 0.02 * sin(2 * m);
  const angle = (((d + moon - sun) % 360) + 360) % 360;
  // The four named moments last about a day; everything between is a crescent or gibbous.
  const quarter = Math.round(angle / 90);
  const index = Math.abs(angle - quarter * 90) < 6.1 ? (quarter * 2) % 8 : Math.floor(angle / 90) * 2 + 1;
  return { angle, lit: Math.round(((1 - cos(angle)) / 2) * 100), name: PHASES[index] };
}

/**
 * The next `count` new, quarter and full moons after a time, as { name, at }. From chapter 49 of Meeus,
 * Astronomical Algorithms, leaving out its smallest terms. Good to about two minutes.
 */
export function moonPhases(from, count) {
  const list = [];
  const start = Math.floor(((from - J2000) / DAY - 5.6) / 29.530588861 * 4) - 1;
  for (let i = start; list.length < count; i += 1) {
    const at = phaseTime(i / 4);
    if (at > from) list.push({ name: PHASES[(((i % 4) + 4) % 4) * 2], at });
  }
  return list;
}

function phaseTime(k) {
  const t = k / 1236.85;
  const m = 2.5534 + 29.1053567 * k; // sun
  const mm = 201.5643 + 385.81693528 * k + 0.0107582 * t * t; // moon
  const f = 160.7108 + 390.67050284 * k - 0.0016118 * t * t;
  const e = 1 - 0.002516 * t;
  const node = sin(124.7746 - 1.56375588 * k);
  const quarter = ((k * 4) % 4 + 4) % 4;
  let more;
  if (quarter % 2) {
    const w = 0.00306 - 0.00038 * e * cos(m) + 0.00026 * cos(mm);
    more = -0.62801 * sin(mm) + 0.17172 * e * sin(m) - 0.01183 * e * sin(mm + m) + 0.00862 * sin(2 * mm) + 0.00804 * sin(2 * f)
      + 0.00454 * e * sin(mm - m) + 0.00204 * e * e * sin(2 * m) - 0.0018 * sin(mm - 2 * f) - 0.0007 * sin(mm + 2 * f) - 0.0004 * sin(3 * mm)
      - 0.00034 * e * sin(2 * mm - m) + 0.00032 * e * (sin(m + 2 * f) + sin(m - 2 * f)) + (quarter === 1 ? w : -w);
  } else {
    const full = quarter === 2;
    more = (full ? -0.40614 : -0.4072) * sin(mm) + (full ? 0.17302 : 0.17241) * e * sin(m) + (full ? 0.01614 : 0.01608) * sin(2 * mm)
      + (full ? 0.01043 : 0.01039) * sin(2 * f) + (full ? 0.00734 : 0.00739) * e * sin(mm - m) - 0.00515 * e * sin(mm + m)
      + 0.00209 * e * e * sin(2 * m) - 0.00111 * sin(mm - 2 * f) - 0.00057 * sin(mm + 2 * f) + 0.00056 * e * sin(2 * mm + m)
      - 0.00042 * sin(3 * mm) + 0.00042 * e * sin(m + 2 * f) + 0.00038 * e * sin(m - 2 * f) - 0.00024 * e * sin(2 * mm - m);
  }
  const days = 5.09766 + 29.530588861 * k + 0.00015437 * t * t + more - 0.00017 * node; // from noon on January 1, 2000
  return J2000 + (days - 0.0008) * DAY; // astronomers' time runs about 70 seconds ahead of clocks
}

/** SVG path for the lit part of a moon of radius r centered on 0,0, as seen from the northern hemisphere. */
export function moonPath(angle, r) {
  const side = angle < 180 ? 1 : -1;
  const x = side * Math.abs(cos(angle)) * r;
  const outer = side > 0 ? 1 : 0;
  const inner = cos(angle) > 0 ? 1 - outer : outer;
  return `M0 ${-r}A${r} ${r} 0 0 ${outer} 0 ${r}A${Math.abs(x).toFixed(2)} ${r} 0 0 ${inner} 0 ${-r}Z`;
}
