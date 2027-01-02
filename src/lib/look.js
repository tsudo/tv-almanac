// Turns config/colors.js into CSS, and lists the web addresses the page may use. Both run when the site is built.
import { ACCENTS, BACKGROUNDS, COLORS } from '../config/colors.js';
import { IEM } from './iem.js';

const variables = (colors) => Object.entries(colors).filter(([name]) => !['id', 'label'].includes(name)).map(([name, value]) => `--${name}:${value}`).join(';');

/** The color variables for the default background, then one rule for each choice. Accents come last, so a chosen one wins over the background's. */
export const colorCss = () => [
  `:root{${variables({ ...COLORS, ...BACKGROUNDS[0] })}}`,
  ...BACKGROUNDS.slice(1).map((b) => `:root[data-background='${b.id}']{${variables(b)}}`),
  ...ACCENTS.slice(1).map((a) => `:root[data-accent='${a.id}']{${variables(a)}}`),
].join('');

const hosts = (list) => [...new Set(list.map((s) => new URL(s.url).origin))].join(' ');

/**
 * The browser blocks every address that is not listed here. Audio hosts come from STATIONS, so a new station needs no other edit.
 * `server` is true when the page has its own server for headlines, scores and records.
 * TradingView and ESPN are listed only while config/site.js names stocks or teams, so a page without them cannot reach either.
 */
export function policy({ stations, server, stocks = [], sports = [] }) {
  const direct = server ? '' : ` https://data.rcc-acis.org https://celestrak.org${sports.length ? ' https://site.api.espn.com' : ''}`;
  return [
    "default-src 'none'",
    "script-src 'self'",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "manifest-src 'self'",
    `img-src 'self' data: blob: ${IEM} https://tiles.openfreemap.org https://cdn.star.nesdis.noaa.gov https://mapservices.weather.noaa.gov https://sdo.gsfc.nasa.gov https://wvs.earthdata.nasa.gov`,
    `connect-src 'self' https://en.wikipedia.org https://cdn.star.nesdis.noaa.gov https://services.swpc.noaa.gov https://ll.thespacedevs.com https://earthquake.usgs.gov https://eonet.gsfc.nasa.gov https://api.weather.gov https://www.spc.noaa.gov https://mapservices.weather.noaa.gov ${IEM} https://tiles.openfreemap.org${direct}`,
    `media-src ${hosts(stations) || "'none'"}`,
    `frame-src https://www.youtube-nocookie.com${stocks.length ? ' https://www.tradingview-widget.com https://widgets.tradingview-widget.com' : ''}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}
