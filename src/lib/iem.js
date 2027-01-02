/**
 * Where the Iowa Environmental Mesonet answers. Its main address sends map tiles on to this one, and a browser does not
 * follow that for a picture from another site. Used for every request and, in look.js, for the list of allowed addresses.
 */
export const IEM = 'https://iem.weather.im';

const FRESH_MS = 5 * 60_000;

/** The address of a file there. It hands out copies that can be over an hour old, unless the address is new, so this one changes every 5 minutes. */
export const iemFile = (path, now = Date.now()) => `${IEM}${path}?t=${Math.floor(now / FRESH_MS)}`;
