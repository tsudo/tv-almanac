import test from 'node:test';
import assert from 'node:assert/strict';
import { patience } from '../src/lib/patience.js';

const MINUTE = 60_000;

/** Asks every `step` minutes, always fails, and gives the minutes at which it was really asked. */
function asked(minutes, step) {
  const waits = patience();
  const at = [];
  for (let m = 0; m <= minutes; m += step) {
    if (!waits.waiting('tile', m * MINUTE)) at.push(m);
    waits.failed('tile', m * MINUTE); // also while it waits, as a tile that is held back counts as failed on the map
  }
  return at;
}

test('what keeps failing is asked for after 1, 2 and then every 4 minutes', () => {
  assert.deepEqual(asked(40, 1), [0, 1, 3, 7, 11, 15, 19, 23, 27, 31, 35, 39]);
});

test('the update every 5 minutes is never skipped', () => {
  assert.deepEqual(asked(40, 5), [0, 5, 10, 15, 20, 25, 30, 35, 40]);
});

test('a success ends the wait, and the next failure starts at 1 minute again', () => {
  const waits = patience();
  waits.failed('tile', 0);
  waits.failed('tile', MINUTE);
  assert.equal(waits.waiting('tile', 2 * MINUTE), true);
  waits.worked('tile');
  assert.equal(waits.waiting('tile', 2 * MINUTE), false);
  waits.failed('tile', 2 * MINUTE);
  assert.equal(waits.waiting('tile', 3 * MINUTE), false);
});

test('all waits can be ended at once', () => {
  const waits = patience();
  assert.equal(waits.forgive(), false);
  waits.failed('tile', 0);
  assert.equal(waits.forgive(), true);
  assert.equal(waits.waiting('tile', 1), false);
});

test('one that fails does not hold up another', () => {
  const waits = patience();
  waits.failed('tile', 0);
  assert.equal(waits.waiting('other', 1), false);
});
