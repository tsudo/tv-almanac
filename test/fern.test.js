import test from 'node:test';
import assert from 'node:assert/strict';
import { fernAt, fernDay } from '../src/lib/fern.js';

test('the fern opens from morning to evening and stays full overnight', () => {
  assert.deepEqual([5, 13, 21, 23, 0, 4].map(fernDay), [0, 0.5, 1, 1, 1, 1]);
  const counts = Array.from({ length: 17 }, (_, i) => fernAt(fernDay(5 + i)).length);
  assert.ok(counts[0] >= 2, 'never an empty corner');
  assert.equal(counts[16], 7);
  assert.ok(counts.every((n, i) => i === 0 || n >= counts[i - 1]), 'fronds only appear');
});

test('every hour draws clean paths that stay inside the frame', () => {
  for (let hour = 0; hour < 24; hour += 1) {
    for (const path of fernAt(fernDay(hour)).flatMap(Object.values)) {
      assert.doesNotMatch(path, /NaN|Infinity|undefined/);
      const numbers = path.match(/-?\d+(\.\d+)?/g).map(Number);
      numbers.forEach((n, i) => assert.ok(i % 2 ? n > -400 && n < 60 : Math.abs(n) < 330, `${hour}:00 reaches ${n}`));
    }
  }
});
