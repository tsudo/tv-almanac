// Opens the built page in a real browser and looks at it, which the tests one folder up cannot do.
// Run `pnpm build` first, then `pnpm check`. It uses the Chrome or Edge already installed.
// Every outside source is answered from this file, so an outage somewhere else cannot stop a release.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const DIST = new URL('../../dist/', import.meta.url);
const ORIGIN = 'https://tv.test';
const HOUR = 3600_000;
const WAIT = 60_000; // real time. Drawing maps without a graphics card is slow
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', jpg: 'image/jpeg', png: 'image/png', ico: 'image/x-icon', json: 'application/json', webmanifest: 'application/manifest+json' };

/* ---------- Stand-ins for the outside sources ---------- */

const crc = (bytes) => ~bytes.reduce((c, b) => {
  let n = c ^ b;
  for (let i = 0; i < 8; i += 1) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
}, -1) >>> 0;

/** A square PNG of one color. */
function png(rgba, size = 256) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 6], 8); // 8 bits, red green blue and alpha
  const row = Buffer.concat([Buffer.alloc(1), Buffer.concat(Array(size).fill(Buffer.from(rgba)))]);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
const MAGENTA = png([255, 0, 255, 255]); // on no map or button, so finding it means the picture was drawn
const CLEAR = png([0, 0, 0, 0]);

const PLACE = { zip: '80202', name: 'Denver', area: 'Colorado', lat: 39.75, lon: -105, zone: 'America/Denver', forecast: 'https://api.weather.gov/gridpoints/BOU/63,62/forecast', station: 'KDEN', alertZones: ['COC031'], alertArea: 'your county', climate: 'KDEN' };
const STYLE = { version: 8, sources: { roads: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } }, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#0c0c0c' } }, { id: 'roads', type: 'line', source: 'roads', 'source-layer': 'transportation' }] };
const ROADS = { tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/roads/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 };

const iso = (ms) => new Date(ms).toISOString();
const periods = (count, hours) => ({ properties: { periods: Array.from({ length: count }, (_, i) => ({
  startTime: iso(Date.now() + i * hours * HOUR), endTime: iso(Date.now() + (i + 1) * hours * HOUR), isDaytime: i % 2 === 0, temperature: 50, shortForecast: 'Sunny', probabilityOfPrecipitation: { value: 0 },
})) } });

/** The answer to one outside address, or null for a source the page has to do without. */
function answer({ hostname, pathname, href }) {
  if (hostname === 'tiles.openfreemap.org') {
    if (pathname.startsWith('/styles/')) return STYLE;
    return pathname === '/planet' ? ROADS : Buffer.alloc(0);
  }
  if (hostname === 'api.weather.gov') {
    if (pathname.endsWith('/observations')) return { features: [{ properties: { timestamp: iso(Date.now()), temperature: { value: 10 }, textDescription: 'Clear' } }] };
    return pathname.endsWith('/hourly') ? periods(48, 1) : periods(14, 12);
  }
  // Radar and rain are clear, so the page sees a dry day and every other map takes its turn.
  if (pathname.includes('/tile.py/')) return /nexrad|q2-/.test(href) ? CLEAR : MAGENTA;
  if (hostname === 'mapservices.weather.noaa.gov' && pathname.endsWith('/export')) return MAGENTA;
  if (hostname === 'mesonet.agron.iastate.edu' && pathname.startsWith('/data/gis/')) return { meta: { valid: iso(Date.now()) } };
  return null;
}

/* ---------- The browser ---------- */

let browser;
let base; // '/', or '/my-tv/' on GitHub Pages
let policy; // the content policy a server sends. GitHub Pages sends none, and the page then carries its own

async function launch() {
  const options = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }; // draws maps on machines with no graphics card
  try {
    return await chromium.launch({ ...options, channel: 'chrome' });
  } catch (err) {
    console.warn('no Chrome, trying Edge:', err.message.split('\n')[0]);
    return chromium.launch({ ...options, channel: 'msedge' });
  }
}

/**
 * Opens the page with a place already saved. `supplier` decides what each request gets: 'ok', 'fail' or 'hang'.
 * `alerts` gives the official warnings in effect.
 */
async function open({ supplier = () => 'ok', alerts = () => [], viewport = { width: 1920, height: 1080 } } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const faults = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN) {
      const name = url.pathname.slice(base.length) || 'index.html';
      const body = await readFile(new URL(name, DIST)).catch(() => null);
      return body ? route.fulfill({ body, contentType: TYPES[name.split('.').pop()], headers: policy }) : route.fulfill({ status: 404 });
    }
    const doing = await supplier(url);
    if (doing === 'hang') return undefined;
    if (doing === 'fail') return route.abort('connectionfailed');
    const reply = url.pathname.startsWith('/alerts/') ? { features: alerts() } : answer(url);
    if (reply === null) return route.abort('connectionfailed');
    const headers = { 'access-control-allow-origin': '*' };
    if (!Buffer.isBuffer(reply)) return route.fulfill({ json: reply, headers });
    return route.fulfill({ body: reply, headers, contentType: reply.length ? 'image/png' : 'application/x-protobuf' });
  });
  await context.addInitScript(([key, place, settings]) => {
    localStorage.setItem(`${key}place`, place);
    localStorage.setItem(`${key}settings`, settings);
  }, [base === '/' ? '' : base, JSON.stringify(PLACE), 's=1&night=off&stocks=off&hours=off&earth=off&space=off&station=off&sky=off&cities=off&winter=off&santa=off']); // maps only
  const page = await context.newPage();
  page.on('pageerror', (err) => faults.push(`error: ${err.message}`));
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) faults.push(m.text());
  });
  return { page, faults };
}

const mapShown = (page) => page.locator('#layer').waitFor({ state: 'visible', timeout: WAIT });

/** The share of the map that is magenta, or white, from a screenshot. Read on an empty page, where no policy is in the way. */
async function share(page, reader, color = 'magenta') {
  const shot = await page.locator('#map').screenshot();
  return reader.evaluate(async ([data, white]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const c = canvas.getContext('2d');
    c.drawImage(img, 0, 0);
    const pixels = c.getImageData(0, 0, img.width, img.height).data;
    let found = 0;
    // The map draws it half see-through, over near black.
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (white ? Math.min(r, g, b) > 240 : r > 90 && b > 90 && g < 40) found += 1;
    }
    return found / (pixels.length / 4);
  }, [shot.toString('base64'), color === 'white']);
}

before(async () => {
  const html = await readFile(new URL('index.html', DIST), 'utf8').catch(() => {
    throw new Error('Nothing to check. Run `pnpm build` first.');
  });
  base = /src="([^"]*)start\.js"/.exec(html)[1];
  const sent = /^\s*Content-Security-Policy: (.+)$/m.exec(await readFile(new URL('_headers', DIST), 'utf8').catch(() => ''))?.[1];
  policy = sent ? { 'content-security-policy': sent } : {};
  assert.ok(sent || html.includes('http-equiv="Content-Security-Policy"'), 'the page has no content policy');
  browser = await launch();
});
after(() => browser?.close());

/* ---------- What has to be true ---------- */

describe('the built page', { concurrency: 1 }, () => {
  test('shows the weather, and every weather map draws its picture', { timeout: 120_000 }, async () => {
    const { page, faults } = await open();
    const reader = await browser.newPage();
    await page.goto(`${ORIGIN}${base}`);
    await mapShown(page);
    await page.waitForFunction(() => document.getElementById('temp').textContent === '50°', null, { timeout: WAIT });

    const due = new Set(['Satellite', 'Rain, past 30 days', 'Rain, past year against normal', 'Temperature forecast']);
    const blank = [];
    for (let i = 0; i < 20 && due.size; i += 1) {
      await page.locator('#next').click();
      const title = await page.locator('#layer-title').textContent();
      if (!due.delete(title)) continue;
      let drawn = 0;
      for (const end = Date.now() + 15_000; drawn < 0.7 && Date.now() < end;) drawn = await share(page, reader);
      if (drawn < 0.7) blank.push(`${title} (${Math.round(drawn * 100)}% drawn)`);
    }
    assert.deepEqual([...due], [], 'these maps never took a turn');
    assert.deepEqual(blank, [], 'these maps are blank');
    assert.deepEqual(faults, []);
  });

  for (const [width, height] of [[320, 568], [375, 812], [760, 1024], [844, 390], [1536, 856]]) {
    test(`nothing covers a button on any map at ${width} by ${height}`, { timeout: 120_000 }, async () => {
      const { page } = await open({ viewport: { width, height } });
      await page.goto(`${ORIGIN}${base}`);
      await mapShown(page);
      const seen = new Set();
      const covered = new Set();
      for (let i = 0; i < 12; i += 1) {
        const title = await page.locator('#layer-title').textContent();
        seen.add(title);
        const found = await page.evaluate(() => [...document.querySelectorAll('.map-buttons > button, .map-buttons > a, #audio-button')].filter((b) => {
          const { left, right, top, bottom, width: wide } = b.getBoundingClientRect();
          if (!wide) return false; // hidden
          const points = [[(left + right) / 2, (top + bottom) / 2], [left + 6, top + 6], [right - 6, top + 6], [left + 6, bottom - 6], [right - 6, bottom - 6]];
          return points.some(([x, y]) => document.elementFromPoint(x, y)?.closest('button, a') !== b);
        }).map((b) => b.id || 'settings'));
        for (const id of found) covered.add(`${id} on ${title}`);
        await page.locator('#next').click();
      }
      assert.ok(seen.size >= 5, `only saw ${[...seen].join(', ')}`);
      assert.deepEqual([...covered], []);
    });
  }

  /** Opens the page and stops its clock, so a slow computer cannot add time that a test did not ask for. */
  async function start(page) {
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 60_000); // far enough ahead that a slow computer has not passed it already
    await page.goto(`${ORIGIN}${base}`);
  }

  /** Moves the page's clock on in small steps, so its timers run in their usual order. Stops early once `done` is true. */
  async function pass(page, seconds, done = () => false) {
    for (let t = 0; t < seconds; t += 5) {
      if (await done()) return true;
      await page.clock.runFor(5000);
      await new Promise((resolve) => { setTimeout(resolve, 60); }); // real time, for the browser to load and draw
    }
    return done();
  }

  const warning = () => ({
    id: 'w1',
    geometry: { type: 'Polygon', coordinates: [[[-105.2, 39.6], [-104.8, 39.6], [-104.8, 39.9], [-105.2, 39.9], [-105.2, 39.6]]] },
    properties: { id: 'w1', event: 'Tornado Warning', status: 'Actual', messageType: 'Alert', severity: 'Extreme', areaDesc: 'Denver, CO', instruction: 'Take cover', sent: iso(Date.now()), onset: iso(Date.now()), expires: iso(Date.now() + 5 * HOUR), ends: iso(Date.now() + 5 * HOUR) },
  });

  for (const [doing, name] of [['fail', 'cannot be reached'], ['hang', 'never answers']]) {
    test(`after 7 minutes in which its source ${name}, the map is back within 2, and a warning stays up`, { timeout: 180_000 }, async () => {
      let source = doing;
      const { page, faults } = await open({ supplier: ({ pathname }) => (pathname.startsWith('/styles/') ? source : 'ok'), alerts: () => [warning()] });
      await start(page);
      const storm = page.locator('#storm');
      await storm.waitFor({ state: 'visible', timeout: WAIT });
      const warned = async () => {
        assert.ok(await storm.isVisible(), 'the warning went away');
        return false;
      };
      await pass(page, 7 * 60, warned);
      assert.equal(await page.locator('#layer').isVisible(), false);
      source = 'ok';
      assert.ok(await pass(page, 120, async () => await warned() || page.locator('#layer').isVisible()), 'no map 2 minutes after its source came back');
      assert.ok(await pass(page, 60, async () => /^Radar \d/.test(await page.locator('#radar-status').textContent())), 'no radar time');
      assert.equal(await page.locator('#map canvas').count(), 1, 'the failed map is cleared away');
      assert.deepEqual(faults, []);
    });
  }

  test('roads and names come back when only their source was down', { timeout: 120_000 }, async () => {
    let source = 'fail';
    let roads = 0;
    const { page } = await open({ supplier: ({ pathname }) => {
      if (pathname.startsWith('/roads/')) roads += 1;
      return pathname === '/planet' ? source : 'ok';
    } });
    await start(page);
    assert.ok(await pass(page, 60, () => page.locator('#layer').isVisible()), 'radar waited for the roads');
    await pass(page, 3 * 60);
    assert.equal(roads, 0);
    source = 'ok';
    assert.ok(await pass(page, 120, () => roads > 0), 'the roads were never asked for again');
  });

  test('a warning that comes while the graphics restart is outlined on the map', { timeout: 180_000 }, async () => {
    let alerts = [];
    const { page } = await open({ alerts: () => alerts });
    const reader = await browser.newPage();
    await start(page);
    assert.ok(await pass(page, 60, () => page.locator('#layer').isVisible()), 'no map');
    const before = await share(page, reader, 'white');
    await page.evaluate(() => {
      window.graphics = document.querySelector('#map canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
      window.graphics.loseContext();
    });
    alerts = [warning()];
    assert.ok(await pass(page, 180, () => page.locator('#storm').isVisible()), 'no warning');
    await page.evaluate(() => window.graphics.restoreContext());
    let after = 0;
    assert.ok(await pass(page, 60, async () => {
      after = await share(page, reader, 'white');
      return after > before + 0.002 && after < 0.5; // a map without its graphics can be all white
    }), `no outline: ${before} white before the warning, ${after} after the restart`);
  });

  test('radar does not wait for road tiles that never arrive', { timeout: 120_000 }, async () => {
    const { page } = await open({ supplier: ({ pathname }) => (pathname.startsWith('/roads/') ? 'hang' : 'ok') });
    await page.goto(`${ORIGIN}${base}`);
    await mapShown(page);
    await page.locator('#radar-status', { hasText: /^Radar \d/ }).waitFor({ timeout: WAIT });
  });

  test('a map whose source takes 70 seconds is not started again', { timeout: 120_000 }, async () => {
    let asked = 0;
    let answerNow;
    const { page } = await open({ supplier: ({ pathname }) => {
      if (!pathname.startsWith('/styles/')) return 'ok';
      asked += 1;
      return new Promise((resolve) => { answerNow = () => resolve('ok'); });
    } });
    await start(page);
    await pass(page, 65);
    assert.equal(asked, 1);
    answerNow();
    assert.ok(await pass(page, 60, () => page.locator('#layer').isVisible()), 'no map');
    assert.equal(asked, 1);
  });
});
