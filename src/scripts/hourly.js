// One copy of the hourly forecast, shared by the advice line and the picture cards.
import { PLACE } from '../lib/place.js';
import { getJson } from './util.js';

let copy = null; // { body, at }
let loading = null;

/** The copy on hand if it is younger than maxAge, otherwise a new one. Rejects if the load fails. */
export function hourlyForecast(maxAge) {
  if (copy && Date.now() - copy.at < maxAge) return Promise.resolve(copy);
  loading ??= getJson(`${PLACE.forecast}/hourly`)
    .then((body) => {
      copy = { body, at: Date.now() };
      return copy;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}
