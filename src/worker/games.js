// Team schedules from ESPN's public site feed. It has no published terms or guarantees, so the card hides if it fails.
import { SPORTS } from '../config/site.js';
import { ask as fromServer } from './ask.js';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports';
const MAX_BYTES = 2_000_000;

/** Keep only what the card shows. A full schedule reply is about 400 KB, mostly logos. */
export function parseSchedule(body, sport) {
  if (!Array.isArray(body?.events)) throw new TypeError('schedule has no events');
  return body.events.flatMap((e) => {
    const game = e.competitions?.[0];
    const us = game?.competitors?.find((c) => c.id === sport.team);
    const them = game?.competitors?.find((c) => c.id !== sport.team);
    const start = Date.parse(e.date);
    if (!us || !them || Number.isNaN(start)) return [];
    const status = game.status?.type ?? {};
    const scores = [us, them].map((c) => c.score?.displayValue);
    return [{
      sport: sport.id,
      start,
      timeKnown: game.timeValid !== false,
      opponent: String(them.team?.shortDisplayName ?? them.team?.displayName ?? 'TBD').slice(0, 40),
      place: game.neutralSite || us.homeAway === 'home' ? 'vs' : 'at',
      tv: String(game.broadcasts?.[0]?.media?.shortName ?? '').slice(0, 20),
      state: ['pre', 'in', 'post'].includes(status.state) ? status.state : 'pre',
      // Canceled and postponed games also end up as "post", but without a completed result.
      result: status.completed && scores.every(Boolean) ? { won: us.winner === true, score: scores.join('-').slice(0, 12) } : null,
    }];
  });
}

async function loadSport(sport, fetcher) {
  try {
    const res = await fetcher(`${BASE}/${sport.path}/teams/${sport.team}/schedule`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get('Content-Length')) > MAX_BYTES) throw new RangeError('reply too large');
    return parseSchedule(await res.json(), sport);
  } catch (err) {
    // Covers TimeoutError, network TypeError, bad JSON and a non-2xx status.
    console.warn(JSON.stringify({ event: 'schedule_failed', sport: sport.id, error: `${err.name}: ${err.message}`.slice(0, 200) }));
    return null;
  }
}

/** `failed` lists the sports that did not load, so the card never presents a gap as "no games". */
export async function loadGames(fetcher = fromServer, sports = SPORTS) {
  const lists = await Promise.all(sports.map((s) => loadSport(s, fetcher)));
  const failed = sports.filter((_, i) => !lists[i]).map((s) => s.id);
  return { games: lists.flatMap((l) => l ?? []), failed, ok: failed.length < sports.length };
}
