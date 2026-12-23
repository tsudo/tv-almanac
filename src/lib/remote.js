/**
 * The item closest to `from` in a direction, or null when nothing lies that way.
 * Distance off to the side counts double, so a press moves straight along a row or column when it can.
 */
export function nearest(from, items, direction, boxOf) {
  const sideways = direction === 'left' || direction === 'right';
  const sign = direction === 'right' || direction === 'down' ? 1 : -1;
  const [near, far, low, high] = sideways ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right'];
  let best = null;
  let bestScore = Infinity;
  for (const item of items) {
    const box = boxOf(item);
    const ahead = sign > 0 ? box[near] - from[far] : from[near] - box[far];
    if (ahead < -2) continue; // level with or behind the current item
    const aside = Math.max(0, box[low] - from[high], from[low] - box[high]);
    // The small center term breaks ties between items that overlap the same edge.
    const drift = Math.abs(box[low] + box[high] - from[low] - from[high]) / 200;
    const score = Math.max(0, ahead) + aside * 2 + drift;
    if (score < bestScore) [best, bestScore] = [item, score];
  }
  return best;
}
