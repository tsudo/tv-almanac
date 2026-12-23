// Who goes next. Slides and cards each take turns, and part of the day can favor some of them.

/** The edition for an hour of the day, or null when nothing is favored. */
export const editionAt = (editions, hour) => editions.find((e) => hour >= e.from && hour < e.to) ?? null;

/**
 * The order to try things in, best first. Favored ones get every other turn, and within each group the one that has
 * waited longest goes first.
 * @param {string[]} ids everything that can show, in its normal order
 * @param {string[]} favored
 * @param {string[]} past ids already tried, oldest first
 */
export function takeTurns(ids, favored, past) {
  const waited = ids.map((id, i) => ({ id, i, at: past.lastIndexOf(id) })).sort((a, b) => a.at - b.at || a.i - b.i).map((x) => x.id);
  const [liked, others] = [waited.filter((id) => favored.includes(id)), waited.filter((id) => !favored.includes(id))];
  return favored.includes(past[past.length - 1]) ? [...others, ...liked] : [...liked, ...others];
}

/** Adds an id at the end and forgets where it was before, so the list stays as short as the number of ids. */
export const remember = (past, id) => [...past.filter((p) => p !== id), id];
