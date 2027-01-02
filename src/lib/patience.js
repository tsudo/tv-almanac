// How long to leave something alone that keeps failing. No page or network code here, so all of it is tested.

const FIRST_MS = 60_000;
const MOST_MS = 4 * 60_000; // less than the 5 minutes between two radar updates, so a warning never skips one

/**
 * Keeps one wait for each name: 1 minute after the first failure, then 2, and then every 4. The first success ends it.
 * Each map tile has its own, so one refused tile does not hold up the others.
 */
export function patience() {
  const waits = new Map();
  const waiting = (name, now) => now < (waits.get(name)?.until ?? 0);
  return {
    waiting,
    failed(name, now) {
      if (waiting(name, now)) return; // it was held back, not refused again
      const wait = Math.min(2 * (waits.get(name)?.wait ?? FIRST_MS / 2), MOST_MS);
      waits.set(name, { wait, until: now + wait });
    },
    worked: (name) => waits.delete(name),
    /** Ends every wait. True when there was one. */
    forgive() {
      const some = waits.size > 0;
      waits.clear();
      return some;
    },
  };
}
