// Where the page lives, and what it keeps on this device.

/** '/' on its own domain, or '/tv-almanac/' for a GitHub Pages project. Always ends in a slash. */
export const BASE = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');

// Every project under one github.io name shares its storage, so those pages put their path in front.
const name = (key) => (BASE === '/' ? key : `${BASE}${key}`);

/** Storage can be blocked or full on a TV browser. The page works without it. */
export const saved = {
  get(key) {
    if (typeof window === 'undefined') return null; // the build and the server have none
    try {
      return localStorage.getItem(name(key));
    } catch (err) {
      console.warn('storage unavailable', err.name);
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(name(key), value);
      return true;
    } catch (err) {
      console.warn('storage unavailable', err.name);
      return false;
    }
  },
};
