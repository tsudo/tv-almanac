// Fixed upstreams only, listed in the site config. Nothing from the visitor's request reaches them.
import { NEWS } from '../config/site.js';
import { ask as fromServer } from './ask.js';

const MAX_BYTES = 2_000_000;
const MAX_ITEMS = 10;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const decode = (s) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, dec, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

const field = (xml, tag) => {
  const raw = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))?.[1] ?? '';
  const cdata = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return (cdata ? cdata[1] : decode(raw)).replace(/\s+/g, ' ').trim();
};

const clean = (items, skip) => {
  const good = items
    .filter((i) => i.title && !skip?.test(i.title) && URL.canParse(i.url) && new URL(i.url).protocol === 'https:')
    .slice(0, MAX_ITEMS)
    .map((i) => ({ title: i.title.slice(0, 240), url: i.url }));
  if (!good.length) throw new TypeError('news feed has no usable headlines');
  return good;
};

/** Titles and links only. The page inserts them as text, never as HTML. */
export const parseRss = (xml, skip) =>
  clean([...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map(([item]) => ({ title: field(item, 'title'), url: field(item, 'link') })), skip);

export function parseHn(text) {
  const hits = JSON.parse(text)?.hits;
  if (!Array.isArray(hits)) throw new TypeError('Hacker News reply has no list');
  return clean(hits.map((h) => ({ title: h.title ?? '', url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}` })));
}

async function loadSource(source, fetcher) {
  try {
    const res = await fetcher(source.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get('Content-Length')) > MAX_BYTES) throw new RangeError('reply too large');
    const text = await res.text();
    return { id: source.id, name: source.name, items: source.kind === 'hn' ? parseHn(text) : parseRss(text, source.skip) };
  } catch (err) {
    // Covers TimeoutError, network TypeError, bad JSON or RSS, and a non-2xx status.
    console.warn(JSON.stringify({ event: 'news_source_failed', source: source.id, error: `${err.name}: ${err.message}`.slice(0, 200) }));
    return { id: source.id, name: source.name, items: null };
  }
}

/** Every source is reported, with items: null for one that failed. */
export async function loadNews(fetcher = fromServer, list = NEWS) {
  const sources = await Promise.all(list.map((s) => loadSource(s, fetcher)));
  const failed = sources.filter((s) => !s.items).length;
  return { sources, ok: failed < sources.length };
}
