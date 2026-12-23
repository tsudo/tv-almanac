// Saves the headlines to public/data/news.json. GitHub runs this before every build, once an hour.
// A source that fails is saved as empty and shown as unavailable, so one bad feed never stops the site.
import { mkdir, writeFile } from 'node:fs/promises';
import { loadNews } from '../src/worker/news.js';

const folder = new URL('../public/data/', import.meta.url);
const { sources } = await loadNews();
await mkdir(folder, { recursive: true });
await writeFile(new URL('news.json', folder), JSON.stringify({ at: Date.now(), sources }));
for (const s of sources) console.log(`${s.name}: ${s.items ? `${s.items.length} headlines` : 'failed'}`);
