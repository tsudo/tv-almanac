// How the server calls a source: with a name, and a time limit.
const TIMEOUT_MS = 10_000;

export const ask = (url) => fetch(url, { headers: { 'User-Agent': 'tv-dashboard/1.0' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
