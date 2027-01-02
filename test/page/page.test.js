// Opens the built page in a real browser and looks at it, which the tests one folder up cannot do.
// Run `pnpm build` first, then `pnpm check`. It uses the Chrome or Edge already installed.
// Every outside source is answered from this file, so an outage somewhere else cannot stop a release.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { SERVER, SPORTS, STOCKS } from '../../src/config/site.js';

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
function answer({ hostname, pathname, href }, sky, now) {
  if (hostname === 'tiles.openfreemap.org') {
    if (pathname.startsWith('/styles/')) return STYLE;
    return pathname === '/planet' ? ROADS : Buffer.alloc(0);
  }
  if (hostname === 'api.weather.gov') {
    if (pathname.endsWith('/observations')) return { features: [{ properties: { timestamp: iso(now), temperature: { value: 10 }, textDescription: sky } }] };
    return pathname.endsWith('/hourly') ? periods(48, 1) : periods(14, 12);
  }
  // Radar and rain are clear, so the page sees a dry day and every other map takes its turn.
  if (hostname === 'mesonet.agron.iastate.edu') return null; // it sends tiles on to iem.weather.im, which a browser refuses
  if (pathname.includes('/tile.py/')) return /nexrad|q2-|lcref-/.test(href) ? CLEAR : MAGENTA;
  if (hostname === 'mapservices.weather.noaa.gov' && pathname.endsWith('/export')) return MAGENTA;
  if (/\/(spcwatch\.py|spc_mcd\.geojson)$/.test(pathname)) return { features: [] }; // no storm watches anywhere
  if (hostname === 'iem.weather.im' && pathname.startsWith('/data/gis/')) return { meta: { valid: iso(now), end_valid: iso(now) } };
  return null;
}

/* ---------- The browser ---------- */

let browser;
const answering = new Set(); // requests this file is still answering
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
 * `alerts` gives the official warnings in effect, `picture` a picture for an address, or null for the usual one, and
 * `sky` the airport's report. `settings` are added to the ones that keep it to maps.
 */
async function open({ supplier = () => 'ok', alerts = () => [], picture = () => null, sky = () => 'Clear', settings = '', viewport = { width: 1920, height: 1080 } } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: true, serviceWorkers: 'block' });
  const faults = [];
  await context.route('**/*', (route) => handle(route).finally(() => { answering.delete(route); }));
  async function handle(route) {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN) {
      const doing = await supplier(url);
      if (doing !== 'ok') return route.abort('connectionfailed');
      const name = url.pathname.slice(base.length) || 'index.html';
      const body = await readFile(new URL(name, DIST)).catch(() => null);
      return body ? route.fulfill({ body, contentType: TYPES[name.split('.').pop()], headers: policy }) : route.fulfill({ status: 404 });
    }
    const doing = await supplier(url);
    if (doing === 'hang') return undefined;
    answering.add(route);
    if (doing === 'fail') return route.abort('connectionfailed');
    // The tests move the page's clock ahead, so a fresh report has to carry the page's time.
    const now = /\/data\/gis\/|\/observations$/.test(url.pathname) ? await page.evaluate(() => Date.now()).catch(() => Date.now()) : 0; // the page may be closing
    const reply = url.pathname.startsWith('/alerts/') ? { features: alerts() } : picture(url) ?? answer(url, sky(), now);
    if (reply === null) return route.abort('connectionfailed');
    const headers = { 'access-control-allow-origin': '*' };
    if (!Buffer.isBuffer(reply)) return route.fulfill({ json: reply, headers });
    return route.fulfill({ body: reply, headers, contentType: reply.length ? 'image/png' : 'application/x-protobuf' });
  }
  await context.addInitScript(([key, place, settings]) => {
    localStorage.setItem(`${key}place`, place);
    localStorage.setItem(`${key}settings`, settings);
  }, [base === '/' ? '' : base, JSON.stringify(PLACE), 's=1&night=off&stocks=off&hours=off&earth=off&space=off&station=off&sky=off&cities=off&winter=off&santa=off' + settings]); // maps only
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
  test('shows the weather, and every weather map draws its picture', { timeout: 300_000 }, async () => {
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

  for (const [width, height] of [[320, 568], [375, 812], [430, 932], [760, 1024], [844, 390], [1536, 856]]) {
    test(`Zen and the overnight clock fit a ${width} by ${height} screen, whatever the weather`, { timeout: 300_000 }, async () => {
      const shown = new Date().setHours(22, 58, 58); // as wide as the clock gets
      const wet = (reply) => ({ properties: { periods: reply.properties.periods.map((p) => ({ ...p, temperature: -12, probabilityOfPrecipitation: { value: 100 } })) } });
      const picture = (url) => {
        if (url.hostname !== 'api.weather.gov' || url.pathname.startsWith('/alerts/')) return null;
        const reply = answer(url, 'Clear', shown); // the report carries the page's time, or it is too old to show for most of the day
        return reply.features ? { features: [{ properties: { ...reply.features[0].properties, temperature: { value: -24.4 } } }] } : wet(reply);
      };
      const alerts = () => [{ geometry: null, properties: { ...warning().properties, event: 'Winter Weather Advisory', severity: 'Minor' } }];
      const cut = [];
      for (const zen of ['clock', 'scene']) {
        const { page } = await open({ viewport: { width, height }, picture, alerts, settings: `&zen=${zen}` });
        await page.clock.setFixedTime(shown);
        await page.goto(`${ORIGIN}${base}`);
        await mapShown(page);
        await page.waitForFunction(() => document.getElementById('temp').textContent === '-12°' || document.getElementById('temp').textContent === '\u221212°');
        await page.locator('#zen-button').click();
        await page.locator('aside').evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
        cut.push(...await page.evaluate((view) => ['Winter Weather Advisory', 'Unavailable. Check another source.', 'Cold all day, dry'].flatMap((words) => {
          document.getElementById('now-text').textContent = words;
          const texts = [...document.querySelectorAll('#clock-time, #clock-seconds, #date, #now-icon, #temp, #fact, #daily li')].flatMap((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const { left, right, width: wide } = range.getBoundingClientRect(); // the text, not the box it is in
            if (view === 'scene' && innerWidth > 760) return []; // the usual sidebar, not a view of its own
            return wide && (left < 0 || right > innerWidth) ? [`${view}, ${words}: ${el.id || 'forecast'} ${Math.round(left)} to ${Math.round(right)}`] : [];
          });
          const under = document.getElementById('clock-time').getBoundingClientRect().top < document.getElementById('zen-button').getBoundingClientRect().bottom;
          return view === 'clock' && innerWidth <= 760 && under ? [...texts, `${words}: the clock is under the buttons`] : texts;
        }), zen));
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/zen-${zen}-${width}.png` });
        cut.push(...await page.evaluate(() => {
          document.body.className = 'asleep';
          document.getElementById('night').style.padding = '8vh 0 0 55vw'; // the furthest right of SPOTS in night.js
          document.getElementById('night-clock').textContent = '02:45';
          const range = document.createRange();
          range.selectNodeContents(document.getElementById('night-clock'));
          const { right } = range.getBoundingClientRect();
          return right > innerWidth ? [`overnight clock to ${Math.round(right)}`] : [];
        }));
        await page.close();
      }
      assert.deepEqual(cut, []);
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
      // Real time, for the browser to load and draw. The page gives up on a source by its own clock, so on a slow computer
      // that clock may not run on while an answer is still on its way.
      const end = Date.now() + 5000;
      do await new Promise((resolve) => { setTimeout(resolve, 60); });
      while (answering.size && Date.now() < end);
    }
    return done();
  }

  /** As pass, for something that also has to load. A busy computer then gets real time to finish, while the page's clock all but stands still. */
  async function soon(page, seconds, done) {
    if (await pass(page, seconds, done)) return true;
    for (const end = Date.now() + WAIT / 2; Date.now() < end;) {
      await page.clock.runFor(16); // one drawn frame
      await new Promise((resolve) => { setTimeout(resolve, 150); });
      if (await done()) return true;
    }
    return false;
  }

  const warning = () => ({
    id: 'w1',
    geometry: { type: 'Polygon', coordinates: [[[-105.2, 39.6], [-104.8, 39.6], [-104.8, 39.9], [-105.2, 39.9], [-105.2, 39.6]]] },
    properties: { id: 'w1', event: 'Tornado Warning', status: 'Actual', messageType: 'Alert', severity: 'Extreme', areaDesc: 'Denver, CO', instruction: 'Take cover', sent: iso(Date.now()), onset: iso(Date.now()), expires: iso(Date.now() + 5 * HOUR), ends: iso(Date.now() + 5 * HOUR) },
  });

  for (const [doing, name] of [['fail', 'cannot be reached'], ['hang', 'never answers']]) {
    test(`after 7 minutes in which its source ${name}, the map is back within 2, and a warning stays up`, { timeout: 300_000 }, async () => {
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
      assert.ok(await soon(page, 120, async () => await warned() || page.locator('#layer').isVisible()), 'no map 2 minutes after its source came back');
      assert.ok(await soon(page, 60, async () => /^Radar \d/.test(await page.locator('#radar-status').textContent())), 'no radar time');
      assert.equal(await page.locator('#map canvas').count(), 1, 'the failed map is cleared away');
      assert.deepEqual(faults, []);
    });
  }

  test('roads and names come back when only their source was down', { timeout: 300_000 }, async () => {
    let source = 'fail';
    let roads = 0;
    const { page } = await open({ supplier: ({ pathname }) => {
      if (pathname.startsWith('/roads/')) roads += 1;
      return pathname === '/planet' ? source : 'ok';
    } });
    await start(page);
    assert.ok(await soon(page, 60, () => page.locator('#layer').isVisible()), 'radar waited for the roads');
    await pass(page, 3 * 60);
    assert.equal(roads, 0);
    source = 'ok';
    assert.ok(await soon(page, 120, () => roads > 0), 'the roads were never asked for again');
  });

  test('a warning that comes while the graphics restart is outlined on the map', { timeout: 300_000 }, async () => {
    let alerts = [];
    const { page } = await open({ alerts: () => alerts });
    const reader = await browser.newPage();
    await start(page);
    assert.ok(await soon(page, 60, () => page.locator('#layer').isVisible()), 'no map');
    const before = await share(page, reader, 'white');
    await page.evaluate(() => {
      window.graphics = document.querySelector('#map canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
      window.graphics.loseContext();
    });
    alerts = [warning()];
    assert.ok(await soon(page, 180, () => page.locator('#storm').isVisible()), 'no warning');
    await page.evaluate(() => window.graphics.restoreContext());
    let after = 0;
    assert.ok(await soon(page, 60, async () => {
      after = await share(page, reader, 'white');
      return after > before + 0.002 && after < 0.5; // a map without its graphics can be all white
    }), `no outline: ${before} white before the warning, ${after} after the restart`);
  });

  test('a warning takes over without the map software, and the map goes to the warned area once it arrives', { timeout: 300_000 }, async () => {
    let software = 'fail';
    const { page, faults } = await open({ supplier: ({ pathname }) => (/maplibre-gl\.[^/]*mjs$/.test(pathname) ? software : 'ok'), alerts: () => [warning()] });
    const reader = await browser.newPage();
    await start(page);
    assert.ok(await soon(page, 60, () => page.locator('#storm').isVisible()), 'no warning');
    assert.ok(await soon(page, 60, async () => await page.locator('#temp').textContent() === '50°'), 'no temperature');
    await pass(page, 120);
    assert.equal(await page.locator('#layer').isVisible(), false);
    software = 'ok';
    assert.ok(await soon(page, 60, () => page.locator('#layer').isVisible()), 'no map after its software could be reached');
    assert.ok(await soon(page, 60, async () => await share(page, reader, 'white') > 0.002), 'the warned area is not outlined');
    assert.ok(await page.locator('#storm').isVisible());
    assert.deepEqual(faults, []);
  });

  test('specks are left out on a dry night, and any alert brings them back within two minutes', { timeout: 300_000 }, async () => {
    let alerts = [];
    const { page } = await open({ picture: ({ href }) => (href.includes('nexrad') ? MAGENTA : null), alerts: () => alerts });
    const reader = await browser.newPage();
    await start(page);
    const note = () => page.locator('#layer-note').textContent();
    assert.ok(await soon(page, 60, async () => await note() === 'Radar shows nothing nearby'), 'still speckled');
    await page.evaluate(() => document.getElementById('hold').click()); // stay on radar
    assert.ok(await soon(page, 30, async () => await share(page, reader) < 0.01), 'specks still drawn');
    alerts = [{ geometry: null, properties: { ...warning().properties, event: 'Winter Weather Advisory', severity: 'Minor' } }];
    assert.ok(await soon(page, 120, async () => await note() === ''), 'the note stayed');
    assert.ok(await soon(page, 30, async () => await share(page, reader) > 0.5), 'the radar has no picture');
  });

  test('the cleaned radar has to be empty over the whole map before anything is left out', { timeout: 300_000 }, async () => {
    // Rain in one corner. The warning moves the map away from it, and must not make it go unseen.
    let alerts = [warning()];
    const checked = new Set();
    const { page } = await open({ alerts: () => alerts, picture: ({ href, pathname }) => {
      const tile = pathname.split('/').slice(-3).join('/');
      if (href.includes('lcref-')) checked.add(tile);
      return href.includes('nexrad') || (href.includes('lcref-') && tile === [...checked][0]) ? MAGENTA : null;
    } });
    const reader = await browser.newPage();
    await start(page);
    assert.ok(await soon(page, 60, () => page.locator('#storm').isVisible()), 'no warning');
    assert.ok(await soon(page, 60, () => checked.size >= 4), 'only the warned area was checked');
    alerts = [];
    assert.ok(await soon(page, 120, async () => !await page.locator('#storm').isVisible()), 'the warning stayed');
    await pass(page, 30, async () => {
      assert.equal(await page.locator('#layer-note').textContent(), '');
      return false;
    });
    assert.ok(await soon(page, 60, async () => await share(page, reader) > 0.5), 'no radar');
  });

  const isRadar = ({ pathname }) => pathname.includes('/nexrad-');
  const radarSays = (page) => page.locator('#radar-status').evaluate((el) => `${el.textContent}${el.classList.contains('bad') ? ' (fault)' : ''}`);

  test('radar is drawn and gives its time', { timeout: 300_000 }, async () => {
    const { page, faults } = await open({ sky: () => 'Light Rain', picture: (url) => (isRadar(url) ? MAGENTA : null) });
    const reader = await browser.newPage();
    await start(page);
    assert.ok(await soon(page, 60, async () => /^Radar \d\d:\d\d$/.test(await radarSays(page))), `it says: ${await radarSays(page)}`);
    assert.ok(await soon(page, 30, async () => await share(page, reader) > 0.5), 'the radar has no picture');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/radar-ok.png` });
    assert.deepEqual(faults, []);
  });

  for (const [name, doing, says] of [['fail', 'fail', 'Radar unavailable (fault)'], ['never answer', 'hang', 'Radar unavailable (fault)'], ['fail in one place', 'some', 'Radar incomplete (fault)']]) {
    test(`when radar tiles ${name}, the page says so instead of the time, and recovers`, { timeout: 300_000 }, async () => {
      let source = doing;
      let hole; // the one place without a picture
      const { page } = await open({ sky: () => 'Light Rain', supplier: (url) => {
        if (!isRadar(url) || source === 'ok') return 'ok';
        if (source !== 'some') return source;
        const place = url.pathname.split('/').slice(-3).join('/');
        hole ??= place;
        return place === hole ? 'fail' : 'ok';
      } });
      const said = new Set();
      await start(page);
      assert.ok(await soon(page, 90, async () => {
        said.add(await radarSays(page));
        return said.has(says);
      }), `it says: ${[...said].join(', ')}`);
      await page.evaluate(() => document.getElementById('hold').click()); // stay on radar
      await pass(page, 20, async () => {
        said.add(await radarSays(page));
        return false;
      });
      assert.deepEqual([...said].filter((text) => /\d/.test(text)), [], 'a time was shown with no picture');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/radar-${doing}.png` });
      source = 'ok';
      assert.ok(await soon(page, 6 * 60, async () => /^Radar \d\d:\d\d$/.test(await radarSays(page))), `it still says: ${await radarSays(page)}`);
    });
  }

  for (const [doing, name] of [['fail', 'fails'], ['hang', 'never arrives']]) {
    test(`a radar update that ${name} never gives the old picture a new time`, { timeout: 300_000 }, async () => {
      let source = 'ok';
      const { page } = await open({ viewport: { width: 640, height: 360 }, sky: () => 'Light Rain', supplier: (url) => (isRadar(url) ? source : 'ok') }); // small, as a long run is a lot to draw
      await start(page);
      assert.ok(await soon(page, 60, async () => /^Radar \d/.test(await radarSays(page))), 'no radar time');
      await page.evaluate(() => document.getElementById('hold').click()); // stay on radar
      const first = await radarSays(page);
      source = doing;
      assert.ok(await soon(page, 17 * 60, async () => {
        const text = await radarSays(page);
        assert.ok(text.includes(first.replace('Radar ', '')) || !/\d/.test(text), `first ${first}, then ${text}`);
        return text.endsWith('(fault)');
      }), `it says: ${await radarSays(page)}`);
    });
  }

  const isList = ({ pathname }) => /spcwatch\.py|spc_mcd\.geojson/.test(pathname);
  const textOf = (page, id) => page.locator(`#${id}`).evaluate((el) => `${el.textContent}${el.classList.contains('bad') ? ' (fault)' : ''}`);

  /** Presses Next until a map has its turn. */
  async function goTo(page, title) {
    for (let i = 0; i < 15; i += 1) {
      if (await textOf(page, 'layer-title') === title) return true;
      await page.evaluate(() => document.getElementById('next').click());
      await pass(page, 5);
    }
    return false;
  }

  test('a list of storm watches that cannot be loaded says so on every view, and never reads as no watch', { timeout: 300_000 }, async () => {
    let source = 'fail';
    const { page, faults } = await open({ supplier: (url) => (isList(url) ? source : 'ok') });
    await start(page);
    assert.ok(await soon(page, 60, async () => await textOf(page, 'watch-status') === 'Storm watches unavailable (fault)'), `it says: ${await textOf(page, 'watch-status')}`);
    assert.ok(await page.locator('#watch-status').isVisible());
    assert.ok(await goTo(page, 'Watches and discussions'), 'the failed list never took its turn');
    assert.equal(await textOf(page, 'layer-note'), 'Storm watches unavailable (fault)');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/watches-fail.png` });
    await page.setViewportSize({ width: 320, height: 568 });
    const cut = await page.evaluate(() => {
      const radar = document.getElementById('radar-status');
      Object.assign(radar, { hidden: false, textContent: 'Radar unavailable' }); // both faults at once, on the smallest phone
      const strip = document.querySelector('.map-status').getBoundingClientRect();
      return ['radar-status', 'watch-status'].filter((id) => {
        const { left, right, bottom } = document.getElementById(id).getBoundingClientRect();
        return left < 0 || right > Math.min(innerWidth, strip.right) + 1 || bottom > strip.bottom + 1;
      });
    });
    assert.deepEqual(cut, [], 'cut off on a small phone');
    source = 'ok';
    assert.ok(await soon(page, 6 * 60, async () => await textOf(page, 'watch-status') === ''), 'it still says so after the list came back');
    assert.ok(await soon(page, 5, async () => await textOf(page, 'layer-title') !== 'Watches and discussions'), 'an empty list kept its turn');
    assert.deepEqual(faults, []);
  });

  test('a watch that is known stays up when the list fails later, and a failed list of discussions does not hide it', { timeout: 300_000 }, async () => {
    const country = { type: 'Polygon', coordinates: [[[-125, 24], [-66, 24], [-66, 50], [-125, 50], [-125, 24]]] }; // near every place
    const watch = { features: [{ geometry: country, properties: { type: 'TOR', number: 12, expire: iso(Date.now() + 5 * HOUR) } }] };
    let source = 'ok';
    const { page } = await open({ supplier: ({ pathname }) => (/spc_mcd/.test(pathname) ? 'fail' : /spcwatch/.test(pathname) ? source : 'ok'), picture: (url) => (isList(url) ? watch : null) });
    await start(page);
    assert.ok(await soon(page, 60, async () => await textOf(page, 'watch-status') === 'Storm discussions unavailable (fault)'), `it says: ${await textOf(page, 'watch-status')}`);
    assert.ok(await goTo(page, 'Watches and discussions'), 'the watch never took its turn');
    await page.evaluate(() => document.getElementById('hold').click());
    const note = await textOf(page, 'layer-note');
    assert.match(note, /tornado watch 12 until/);
    source = 'fail';
    assert.ok(await soon(page, 12 * 60, async () => await textOf(page, 'watch-status') === 'Storm watches unavailable (fault)'), 'the failure is not named');
    assert.equal(await textOf(page, 'layer-note'), note);
  });

  for (const [name, doing, says] of [['fail', 'fail', 'Satellite unavailable (fault)'], ['never answer', 'hang', 'Satellite unavailable (fault)'], ['fail in one place', 'some', 'Satellite incomplete (fault)']]) {
    test(`when satellite tiles ${name}, no time stands over the map`, { timeout: 300_000 }, async () => {
      let hole;
      const { page } = await open({ supplier: (url) => {
        if (!url.pathname.includes('/goes_east')) return 'ok';
        if (doing !== 'some') return doing;
        hole ??= url.pathname;
        return url.pathname === hole ? 'fail' : 'ok';
      } });
      await start(page);
      assert.ok(await soon(page, 60, () => page.locator('#layer').isVisible()), 'no map');
      assert.ok(await goTo(page, 'Satellite'), 'the satellite never took its turn');
      await page.evaluate(() => document.getElementById('hold').click());
      const said = new Set();
      assert.ok(await soon(page, 60, async () => {
        said.add(await textOf(page, 'layer-note'));
        return said.has(says);
      }), `it says: ${[...said].join(', ')}`);
      assert.deepEqual([...said].filter((text) => /\d/.test(text)), [], 'a time was shown without the whole picture');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/satellite-${doing}.png` });
    });
  }

  test('a satellite picture that is there gives its time', { timeout: 300_000 }, async () => {
    const { page } = await open();
    await start(page);
    assert.ok(await soon(page, 60, () => page.locator('#layer').isVisible()), 'no map');
    assert.ok(await goTo(page, 'Satellite'), 'the satellite never took its turn');
    await page.evaluate(() => document.getElementById('hold').click());
    assert.ok(await soon(page, 30, async () => /^\d\d:\d\d$/.test(await textOf(page, 'layer-note'))), `it says: ${await textOf(page, 'layer-note')}`);
  });

  const radarBack = async (page) => !/unavailable|incomplete|loading/i.test(await textOf(page, 'radar-status')); // every tile of it is drawn

  test('a radar tile that is refused is asked for less and less often, and a new warning asks at once', { timeout: 600_000 }, async () => {
    let alerts = [];
    let radar = 'fail';
    let pageTime = 0;
    const asked = new Map(); // tile address: the page's times
    const { page } = await open({ viewport: { width: 640, height: 360 }, sky: () => 'Light Rain', alerts: () => alerts, supplier: (url) => {
      if (!isRadar(url)) return 'ok';
      asked.set(url.pathname, [...asked.get(url.pathname) ?? [], pageTime]);
      return radar;
    } });
    await start(page);
    const tick = async () => {
      pageTime = await page.evaluate(() => Date.now());
      return false;
    };
    let turn = 0;
    const viewsTurn = async () => {
      await tick();
      if (turn++ % 6 === 0) await page.evaluate(() => document.getElementById('next').click()); // so the radar is back every minute
      return false;
    };
    await pass(page, 20 * 60, viewsTurn);
    // A view that comes back during an update asks twice at the same moment, which counts as once.
    const rounds = (times) => times.filter((at, i) => i === 0 || at - times[i - 1] > 30_000).length;
    const most = Math.max(...[...asked.values()].map(rounds));
    assert.ok(most <= 8, `one tile was asked for ${most} times in 20 minutes: ${JSON.stringify([...asked].find(([, times]) => rounds(times) === most))}`);
    assert.ok(most >= 3, 'a tile was given up for good');
    // Refused 5 times and last asked for under 2 minutes ago: these wait 4 minutes, so they are not due for 2 more.
    const waiting = () => [...asked].filter(([, times]) => rounds(times) >= 5 && pageTime - times.at(-1) < 2 * 60_000);
    await pass(page, 5 * 60, async () => await viewsTurn() || waiting().length > 0);
    assert.ok(waiting().length > 0, 'no tile waits 4 minutes');
    radar = 'ok'; // the source is well again, but the page still waits before it asks
    alerts = [warning()];
    assert.ok(await soon(page, 90, () => page.locator('#storm').isVisible()), 'no warning');
    assert.ok(await soon(page, 30, () => radarBack(page)), `the radar was held back during a warning: ${await textOf(page, 'radar-status')}`);
  });

  // The page looks for warnings every minute and for radar every 5, from the same start, so the two often meet.
  for (const [name, { source, time = 'hang', shape = {}, early = false, trouble = 0 }] of [
    ['between two updates', { source: 'fail', time: 'ok' }],
    ['during an update', { source: 'fail' }],
    ['without a shape during an update', { source: 'fail', shape: { geometry: null } }],
    ['just before the first tiles fail', { source: 'late', early: true }],
    ['while the source goes on refusing', { source: 'fail', trouble: 7 * 60 }], // past the next update
    ['during an update from a source that hangs', { source: 'hang', trouble: 40 }],
    ['while the source goes on hanging', { source: 'hang', trouble: 7 * 60 }],
    ['during an update from a source that hangs, when it is well at once', { source: 'hang' }],
    ['during an update from a slow source', { source: 'slow', trouble: 60 }],
  ]) {
    test(`a new warning ${name}: the radar is back soon after its source`, { timeout: 600_000 }, async () => {
      let alerts = [];
      let radar = source;
      let radarTime = 'ok'; // what the file with the radar's time does
      let updates = 0;
      let asked = 0;
      let pageTime = 0;
      let late = []; // answers that come when the page's clock gets there
      const { page } = await open({ viewport: { width: 640, height: 360 }, sky: () => 'Light Rain', alerts: () => alerts, supplier: (url) => {
        if (url.pathname.endsWith('/n0q_0.json')) {
          updates += 1;
          return radarTime;
        }
        if (!isRadar(url)) return 'ok';
        asked += 1;
        if (radar === 'slow') return new Promise((resolve) => { late.push({ at: pageTime + 10, send: () => resolve('ok') }); });
        if (radar === 'late') return new Promise((resolve) => { late.push({ at: pageTime + 10, send: () => resolve('fail') }); });
        return radar;
      } });
      await start(page);
      const tick = () => {
        pageTime += 5; // pass asks before each 5 seconds
        for (const { send } of late.filter(({ at }) => at <= pageTime)) send();
        late = late.filter(({ at }) => at > pageTime);
        return false;
      };
      if (!early) {
        await pass(page, 60, tick);
        await page.evaluate(() => document.getElementById('hold').click()); // stay on radar
        radarTime = time;
        const before = updates;
        assert.ok(await soon(page, 6 * 60, () => tick() || updates > before), 'no update came');
        // Refused tiles are all refused before the update gives up on the time, which takes 15 seconds.
        for (let seen = -1, still = 0; still < 8; still = asked === seen ? still + 1 : 0) {
          seen = asked;
          await page.clock.runFor(16); // one drawn frame
          await new Promise((resolve) => { setTimeout(resolve, 150); });
        }
      } else assert.ok(await soon(page, 30, () => asked > 0), 'no radar was asked for');
      alerts = [{ ...warning(), ...shape }];
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // the page looks for warnings now
      assert.ok(await soon(page, 30, () => page.locator('#storm').isVisible()), 'no warning');
      const first = asked;
      await pass(page, trouble, tick);
      // Once for the newest picture every 30 seconds, and all six at the update: 4 tiles or so for each.
      assert.ok(asked - first <= 12 * (trouble / 30 + 1) + 72, `asked for ${asked - first} tiles in ${trouble} seconds`);
      if (source === 'late') await pass(page, 15, tick);
      radar = 'ok';
      radarTime = 'ok';
      assert.ok(await soon(page, 40, async () => tick() || radarBack(page)), `the radar was held back during a warning: ${await textOf(page, 'radar-status')}`);
    });
  }

  for (const [name, more] of [
    ['fails', { supplier: ({ href }) => (href.includes('lcref-') ? 'fail' : 'ok') }],
    ['never answers', { supplier: ({ href }) => (href.includes('lcref-') ? 'hang' : 'ok') }],
    ['is late', { picture: ({ pathname }) => (pathname.endsWith('/lcref.json') ? { meta: { end_valid: iso(Date.now() - HOUR) } } : null) }],
    ['works but the shown radar has no time', { supplier: ({ pathname }) => (pathname.endsWith('/n0q_0.json') ? 'fail' : 'ok') }],
    ['works but the shown radar is late', { picture: ({ pathname }) => (pathname.endsWith('/n0q_0.json') ? { meta: { valid: iso(Date.now() - HOUR) } } : null) }],
  ]) {
    test(`nothing is left out when the cleaned radar ${name}`, { timeout: 300_000 }, async () => {
      const { page } = await open(more);
      await start(page);
      assert.ok(await soon(page, 60, () => page.locator('#layer').isVisible()), 'no map');
      await pass(page, 60, async () => {
        assert.equal(await page.locator('#layer-note').textContent(), '');
        return false;
      });
    });
  }

  test('radar comes back when the cleaned radar breaks, and when the map grows during a check', { timeout: 300_000 }, async () => {
    let doing = 'ok';
    const waiting = [];
    const { page } = await open({ viewport: { width: 375, height: 812 }, supplier: ({ href }) => {
      if (!href.includes('lcref-') || doing !== 'wait') return href.includes('lcref-') ? doing : 'ok';
      return new Promise((resolve) => { waiting.push(() => resolve('ok')); });
    } });
    const note = () => page.locator('#layer-note').textContent();
    await start(page);
    assert.ok(await soon(page, 60, async () => await note() !== ''), 'never found empty');
    await page.evaluate(() => document.getElementById('hold').click()); // stay on radar
    doing = 'fail';
    assert.ok(await soon(page, 6 * 60, async () => await note() === ''), 'still left out after its source broke');
    doing = 'wait';
    assert.ok(await soon(page, 6 * 60, () => waiting.length > 0), 'not checked again');
    await page.setViewportSize({ width: 1920, height: 1080 });
    doing = 'ok';
    for (const answerNow of waiting) answerNow();
    await soon(page, 10, () => false);
    assert.equal(await note(), '', 'a check of the smaller map counted for the larger one');
    assert.ok(await soon(page, 6 * 60, async () => await note() !== ''), 'never checked at the new size');
    await page.setViewportSize({ width: 1600, height: 900 });
    assert.ok(await soon(page, 5, async () => await note() === ''), 'still left out after the map changed size');
  });

  test('the buttons fade after a minute, and the press that brings them back lands on nothing', { timeout: 300_000 }, async () => {
    const { page } = await open();
    await start(page);
    const opacity = () => page.locator('.map-buttons').evaluate((el) => (document.body.classList.contains('rest') ? 0 : 1));
    assert.ok(await soon(page, 60, () => page.locator('#layer').isVisible()), 'no map');
    await page.keyboard.press('Shift');
    await pass(page, 50);
    assert.equal(await opacity(), 1);
    assert.ok(await soon(page, 20, async () => await opacity() === 0), 'still lit');
    await page.evaluate(() => { window.presses = 0; document.querySelector('#hold').addEventListener('click', () => { window.presses += 1; }); });
    const { x, y, width, height } = await page.locator('#hold').boundingBox();
    const presses = () => page.evaluate(() => window.presses);
    const at = [x + width / 2, y + height / 2];
    await page.touchscreen.tap(...at);
    assert.equal(await opacity(), 1);
    assert.equal(await presses(), 0, 'a tap pressed a faded button');
    await page.touchscreen.tap(...at);
    assert.equal(await presses(), 1, 'the next tap did nothing');
    await page.mouse.click(...at); // leaves the button in focus
    assert.equal(await presses(), 2);
    assert.ok(await soon(page, 70, async () => await opacity() === 0), 'still lit after a press');
    await page.keyboard.press('Enter');
    assert.equal(await presses(), 2, 'Enter pressed a faded button');
    assert.equal(await opacity(), 1);
  });

  test('only a page with stocks or teams asks TradingView or ESPN', { timeout: 300_000 }, async () => {
    const asked = new Set();
    const supplier = ({ hostname, pathname }) => {
      if (/tradingview/.test(hostname)) asked.add('stocks');
      if (/espn/.test(hostname) || pathname === '/api/games') asked.add('teams');
      return 'ok';
    };
    const { page } = await open({ supplier });
    await page.goto(`${ORIGIN}${base}?s=1&frame=fixed&night=off&stocks=on&sports=on`); // a link somebody kept
    await mapShown(page);
    const wanted = [STOCKS.length && 'stocks', SPORTS.length && 'teams'].filter(Boolean).sort();
    await soon(page, 20, () => asked.size >= wanted.length);
    await page.waitForTimeout(3000); // time for a request that should not come
    assert.deepEqual([...asked].sort(), wanted);
    assert.equal(await page.locator('#ticker-box').isVisible().catch(() => false), STOCKS.length > 0);
    const rules = policy?.['content-security-policy'] ?? await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.equal(/tradingview/i.test(rules), STOCKS.length > 0, rules);
    assert.equal(/espn/i.test(rules), SPORTS.length > 0 && !SERVER, rules);
    await page.goto(`${ORIGIN}${base}settings/index.html`);
    assert.equal(await page.locator('[data-setting="stocks"]').count() > 0, STOCKS.length > 0);
    assert.equal(await page.locator('[data-setting="sports"]').count() > 0, SPORTS.length > 0);
    assert.equal(/TradingView/.test(await page.locator('body').innerText()), STOCKS.length > 0);
    assert.equal(/ESPN/.test(await page.locator('body').innerText()), SPORTS.length > 0);
    await page.close();
  });

  test('names, map and stock strip take the same share of every screen', { timeout: 300_000 }, async () => {
    const seen = [];
    for (const width of [1536, 1920, 3840]) {
      const { page } = await open({ viewport: { width, height: Math.round(width * 0.5575) } });
      await page.goto(`${ORIGIN}${base}`);
      await mapShown(page);
      seen.push(await page.evaluate(() => {
        const strips = document.getElementById('ticker-box'); // only on a page with stocks
        if (strips) strips.hidden = false; // its own page is not loaded here
        const w = window.innerWidth;
        const size = (id) => document.getElementById(id).getBoundingClientRect();
        const canvas = document.querySelector('#map canvas');
        const [map, stage, box, strip] = [size('map'), document.querySelector('.stage').getBoundingClientRect(), strips && size('ticker-box'), strips && size('ticker')];
        return {
          drawnAt: Math.round(canvas.clientWidth), // the size the map lays its names out for
          sharp: Math.abs(canvas.width - map.width) < 3,
          filled: Math.abs(map.width - stage.width) < 2 && Math.abs(map.height - stage.height) < 2,
          strip: strip && Math.round((strip.height / w) * 1000),
          stripFits: !strip || strip.bottom <= box.bottom + 1 && Math.abs(strip.width - w) < 2 && box.bottom <= window.innerHeight + 1,
        };
      }));
      await page.close();
    }
    for (const s of seen) assert.deepEqual({ ...s, drawnAt: 0 }, { ...seen[0], drawnAt: 0, sharp: true, filled: true, stripFits: true });
    for (const s of seen) assert.ok(Math.abs(s.drawnAt - seen[0].drawnAt) < 3, JSON.stringify(seen));
  });

  test('radar does not wait for road tiles that never arrive', { timeout: 300_000 }, async () => {
    const { page } = await open({ supplier: ({ pathname }) => (pathname.startsWith('/roads/') ? 'hang' : 'ok') });
    await page.goto(`${ORIGIN}${base}`);
    await mapShown(page);
    await page.locator('#radar-status', { hasText: /^Radar \d/ }).waitFor({ timeout: WAIT });
  });

  test('a map whose source takes 70 seconds is not started again', { timeout: 300_000 }, async () => {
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
    assert.ok(await soon(page, 60, () => page.locator('#layer').isVisible()), 'no map');
    assert.equal(asked, 1);
  });
});
