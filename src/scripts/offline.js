// Keeps a copy of the page on this device, and reloads it once the internet is back.
import { BASE } from '../lib/storage.js';
import { PING } from './api.js';
import { mapReady } from './map.js';
import { every } from './util.js';
import { inStormMode } from './weather.js';

const CHECK_MS = 30_000;
const SWAP_MS = 3000;
const SETTLE_MS = 20_000; // the page's own loading goes first

let copy = null;

async function keepCopy() {
  try {
    copy = await navigator.serviceWorker.register(`${BASE}sw.js`);
  } catch (err) {
    console.warn('offline copy failed', err.name, err.message);
  }
}

/** Lets a newer copy take over, just before the daily reload. At any other time the swap could hold up an alert check. */
export async function renewCopy() {
  if (!copy?.waiting) return;
  await new Promise((resolve) => {
    navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
    setTimeout(resolve, SWAP_MS);
    copy.waiting.postMessage('take over');
  });
}

export function startOffline() {
  if ('serviceWorker' in navigator) setTimeout(keepCopy, SETTLE_MS);
  // Live parts retry by themselves. The map can take minutes to, so a page opened without internet starts over when it returns.
  let down = false;
  every(CHECK_MS, async () => {
    if (mapReady()) return;
    try {
      await fetch(PING, { cache: 'no-store' });
      if (down && !inStormMode()) location.reload();
    } catch (err) {
      console.warn('no internet', err.name);
      down = true;
    }
  });
}
