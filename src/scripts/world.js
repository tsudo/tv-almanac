// A flat world map with the night side shaded, plus whatever a view wants to draw on it.
import { nightRing } from '../lib/orbit.js';
import { BASE } from '../lib/storage.js';

const SVG = 'http://www.w3.org/2000/svg';
const points = (list) => list.map(([lon, lat]) => `${lon.toFixed(1)},${(-lat).toFixed(1)}`).join(' ');

export function shape(tag, className, attributes) {
  const el = document.createElementNS(SVG, tag);
  el.setAttribute('class', className);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  return el;
}

export const line = (className, list) => shape('polyline', className, { points: points(list) });
export const spot = (className, { lon, lat }, r) => shape('circle', className, { cx: lon.toFixed(2), cy: (-lat).toFixed(2), r });

/** Returns the map element and a function that redraws it. */
export function makeWorld(label) {
  const el = document.createElement('div');
  el.className = 'world';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  const img = document.createElement('img');
  img.src = `${BASE}pictures/world.jpg`;
  img.alt = '';
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-180 -90 360 180');
  el.append(img, svg);
  const draw = (...shapes) => svg.replaceChildren(shape('polygon', 'night-side', { points: points(nightRing(Date.now())) }), ...shapes);
  return { el, draw };
}
