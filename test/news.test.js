import test from 'node:test';
import assert from 'node:assert/strict';
import { loadNews, parseHn, parseRss } from '../src/worker/news.js';

const rss = (...items) => `<rss><channel><title>Feed</title>${items.join('')}</channel></rss>`;
const item = (title, link) => `<item><title>${title}</title><link>${link}</link></item>`;

console.warn = () => {};

test('RSS titles are decoded once and CDATA is left as written', () => {
  const out = parseRss(rss(
    item('AT&amp;T &quot;plan&quot; isn&#8217;t &#x2014; done', 'https://a.test/1'),
    item('<![CDATA[R&D <b>news</b>]]>', '<![CDATA[https://a.test/2?x=1&y=2]]>'),
    item('&amp;lt;script&amp;gt;', 'https://a.test/3'),
  ));
  assert.deepEqual(out.map((i) => i.title), ['AT&T "plan" isn’t — done', 'R&D <b>news</b>', '&lt;script&gt;']);
  assert.equal(out[1].url, 'https://a.test/2?x=1&y=2');
});

test('links that are not https are dropped, and an empty feed throws', () => {
  assert.equal(parseRss(rss(item('bad', 'javascript:alert(1)'), item('plain', 'http://a.test'), item('ok', 'https://a.test'))).length, 1);
  assert.throws(() => parseRss('<html>blocked</html>'), TypeError);
});

test('titles a source asks to skip are left out', () => {
  const out = parseRss(rss(item('APOD: 2026 December 23', 'https://a.test/1'), item('Moon base news', 'https://a.test/2')), /^APOD\b/);
  assert.deepEqual(out.map((i) => i.title), ['Moon base news']);
});

test('Hacker News posts without a link point to their discussion', () => {
  const out = parseHn(JSON.stringify({ hits: [{ title: 'Ask HN', url: null, objectID: '42' }] }));
  assert.equal(out[0].url, 'https://news.ycombinator.com/item?id=42');
});

test('one failed source does not hide the others; all failing is a failure', async () => {
  const good = (url) => (url.includes('algolia') ? Response.json({ hits: [{ title: 'x', url: 'https://a.test' }] }) : new Response(rss(item('x', 'https://a.test'))));
  const list = [{ id: 'npr', name: 'NPR', kind: 'rss', url: 'https://feeds.npr.org/x' }, { id: 'hn', name: 'HN', kind: 'hn', url: 'https://hn.algolia.com/x' }];
  const some = await loadNews(async (url) => (url.includes('npr') ? new Response('', { status: 500 }) : good(url)), list);
  assert.equal(some.ok, true);
  assert.equal(some.sources.find((s) => s.id === 'npr').items, null);
  assert.equal((await loadNews(async () => { throw new TypeError('down'); }, list)).ok, false);
});
