// This screen's settings, from the link it was opened with or from the last time.
import { EDITIONS } from '../config/site.js';
import { linkZip, zipQuery } from '../lib/place.js';
import { editionAt } from '../lib/turns.js';
import { saved } from '../lib/storage.js';
import { isLink, readSettings, writeSettings } from '../lib/settings.js';

export { saved };

function load() {
  if (!isLink(location.search)) return readSettings(saved.get('settings'));
  const values = readSettings(location.search);
  // Once saved, the address goes back to plain, so later changes on this screen are not undone by a reload.
  // A ZIP code in the same link stays, for main.js.
  const zip = linkZip(location.search);
  if (saved.set('settings', writeSettings(values))) history.replaceState(null, '', `${location.pathname}${zip && zipQuery(zip)}`);
  return values;
}

export const settings = load();
/** What the time of day favors now: { slides, cards }. */
export const favored = (hour) => (settings.editions === 'on' && editionAt(EDITIONS, hour)) || { slides: [], cards: [] };
/** Applies the brightness, background and accent settings. The black layer is in main.css and page.css, the colors in config/colors.js. */
export function applyLook() {
  document.body.style.setProperty('--dark', String(1 - Number(settings.brightness) / 100));
  document.documentElement.dataset.background = settings.background;
  document.documentElement.dataset.accent = settings.accent;
}
export const isOn = (id) => settings[id] === 'on';
