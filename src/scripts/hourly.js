// One copy each of the hourly and the seven-day forecast, shared by the sidebar and the charts.
import { PLACE } from '../lib/place.js';
import { getJson } from './util.js';

function shared(address) {
  let copy = null; // { body, at }
  let loading = null;
  /** The copy on hand if it is younger than maxAge, otherwise a new one. Rejects if the load fails. */
  return (maxAge) => {
    if (copy && Date.now() - copy.at < maxAge) return Promise.resolve(copy);
    loading ??= getJson(address())
      .then((body) => {
        copy = { body, at: Date.now() };
        return copy;
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  };
}

export const hourlyForecast = shared(() => `${PLACE.forecast}/hourly`);
export const weekForecast = shared(() => PLACE.forecast);
