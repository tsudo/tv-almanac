import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import { SERVER, SPORTS, STATIONS, STOCKS } from './src/config/site.js';
import { policy } from './src/lib/look.js';

// GitHub Pages passes in its own address and path. Everywhere else the page is at the top of its domain.
const BASE = `/${(process.env.BASE_PATH ?? '').replace(/^\/|\/$/g, '')}/`.replace('//', '/');

/** Writes the service worker with the list of files this build made. A changed file changes the version. */
const offlineCopy = {
  name: 'offline-copy',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const all = (await readdir(fileURLToPath(dir), { recursive: true, withFileTypes: true }))
        .filter((f) => f.isFile())
        .map((f) => relative(fileURLToPath(dir), join(f.parentPath, f.name)).replaceAll('\\', '/'))
        .filter((f) => !['pictures/', 'data/', 'zips/'].some((d) => f.startsWith(d)) && !f.startsWith('.') && f !== '_headers' && f !== '_redirects' && f !== 'sw.js' && f !== 'card.png')
        .sort();
      const hash = createHash('sha256');
      for (const f of all) hash.update(f).update(await readFile(new URL(f, dir)));
      const source = await readFile(new URL('./src/sw.js', import.meta.url), 'utf8');
      hash.update(source);
      const urls = all.map((f) => `${BASE}${f.replace(/(^|\/)index\.html$/, '$1')}`);
      const out = source.replace("['__FILES__']", JSON.stringify(urls)).replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)));
      if (!out.includes(`"${BASE}"`) || out.includes('__FILES__')) throw new Error('offline copy: file list is missing');
      await writeFile(new URL('sw.js', dir), out);
      if (SERVER) {
        const headers = new URL('_headers', dir);
        const text = await readFile(headers, 'utf8');
        if (!text.includes('__POLICY__')) throw new Error('_headers has no place for the content policy');
        await writeFile(headers, text.replace('__POLICY__', `${policy({ stations: STATIONS, server: true, stocks: STOCKS, sports: SPORTS })}; frame-ancestors 'none'`));
      }
    },
  },
};

export default defineConfig({
  site: process.env.SITE_ORIGIN,
  base: BASE,
  output: 'static',
  devToolbar: { enabled: false },
  build: { inlineStylesheets: 'never' },
  // Keep every script in its own file so the CSP needs no 'unsafe-inline' for scripts.
  vite: { build: { assetsInlineLimit: 0 } },
  integrations: [offlineCopy],
});
