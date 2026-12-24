// The place the page is about: HOME in config/site.js, or the ZIP code saved on this device.
import { HOME, HOME_ZIP } from '../config/site.js';
import { saved } from './storage.js';

/** A saved place, or null when there is none, it is damaged, or HOME_ZIP has changed since. */
export function readPlace(text, homeZip = '') {
  let place;
  try {
    place = JSON.parse(text ?? 'null');
  } catch (err) {
    console.warn('saved place unreadable', err.name);
    return null;
  }
  const good = place && ['lat', 'lon'].every((k) => Number.isFinite(place[k])) && ['name', 'area', 'zone', 'forecast', 'station'].every((k) => typeof place[k] === 'string')
    && Array.isArray(place.alertZones) && place.alertZones.length > 0;
  if (!good || (place.home && place.zip !== homeZip)) return null;
  return place;
}

/** The ZIP code in a link such as ?zip=80202, or '' when there is none. A fixed HOME ignores it. */
export const linkZip = (query, home = HOME) => (home ? '' : (new URLSearchParams(query).get('zip') ?? '').trim());

/** The end of a link that opens this ZIP code. */
export const zipQuery = (zip) => `?${new URLSearchParams({ zip })}`;

const found = HOME ?? readPlace(saved.get('place'), HOME_ZIP);

/** False until there is a place to show. The page then asks for a ZIP code instead of starting. */
export const HAS_PLACE = Boolean(found);

// Stands in only while the page asks. Nothing is loaded for it.
const NOWHERE = { name: 'here', area: 'here', lat: 39.8, lon: -98.6, zone: 'America/Chicago', forecast: '', station: '', alertZones: [], alertArea: 'this area', climate: '' };

export const PLACE = found ?? NOWHERE;
export const TIME_ZONE = PLACE.zone;
export const CENTER = { lat: PLACE.lat, lon: PLACE.lon };

const at = ({ lat, lon }) => [lon, lat];
/** Map positions: close in for radar, wider for outlooks, and the whole country. */
export const VIEWS = {
  metro: { center: at(CENTER), zoom: 7 },
  region: { center: at(PLACE.region ?? CENTER), zoom: 5 },
  national: { center: [-96.5, 38.2], zoom: 3.6 },
};

/** "Near us", for deciding which storm maps matter: a set box, or about 120 miles each way. */
export const NEARBY = PLACE.box ?? { west: PLACE.lon - 2.2, east: PLACE.lon + 2.2, south: PLACE.lat - 1.75, north: PLACE.lat + 1.75 };
