// Headlines, scores, climate records and the station's orbit. With a server (SERVER in config/site.js) they come from /api/.
// Without one, as on GitHub Pages, the page asks the sources itself. Headlines are the exception: news sites do not allow
// that, so a job on GitHub saves them to data/news.json every hour.
import { SERVER } from '../config/site.js';
import { BASE, saved } from '../lib/storage.js';
import { loadClimate } from '../worker/climate.js';
import { loadGames } from '../worker/games.js';
import { loadStation } from '../worker/space.js';
import { getJson } from './util.js';

const STATION_MS = 3 * 3600_000; // CelesTrak asks for no more than one call every two hours

/** The loaders expect a fetch reply. getJson has the time limit, in a form that older TV browsers know. */
const ask = async (url) => {
  const body = await getJson(url);
  return { ok: true, status: 200, headers: new Headers(), json: async () => body };
};

const DIRECT = {
  news: () => getJson(`${BASE}data/news.json`),
  games: async () => {
    const { ok, ...rest } = await loadGames(ask);
    if (!ok) throw new Error('no schedule loaded');
    return { at: Date.now(), ...rest };
  },
  climate: async () => {
    const { ok, ...rest } = await loadClimate(ask);
    if (!ok) throw new Error('no climate records');
    return rest;
  },
  station: async () => {
    const { at, record } = JSON.parse(saved.get('station') || '{}');
    if (Date.now() - at < STATION_MS) return record;
    const fresh = await loadStation(ask);
    if (!fresh) throw new Error('no orbit');
    saved.set('station', JSON.stringify({ at: Date.now(), record: fresh }));
    return fresh;
  },
};

export const api = SERVER ? (name) => getJson(`/api/${name}`) : (name) => DIRECT[name]();

/** A small address on this site that is never kept offline. Any answer means the internet works. */
export const PING = SERVER ? '/api/climate' : `${BASE}data/news.json`;
