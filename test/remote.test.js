import test from 'node:test';
import assert from 'node:assert/strict';
import { nearest } from '../src/lib/remote.js';

const box = (name, left, top, width, height) => ({ name, left, top, right: left + width, bottom: top + height });
const map = box('map', 15, 15, 55, 55);
const planes = box('planes', 80, 15, 55, 55);
const story1 = box('story1', 1060, 480, 450, 50);
const story2 = box('story2', 1060, 550, 450, 50);
const silent = box('silent', 1070, 700, 50, 50);
const kuar = box('kuar', 1160, 700, 50, 50);
const all = [map, planes, story1, story2, silent, kuar];
const go = (from, direction) => nearest(from, all.filter((b) => b !== from), direction, (b) => b)?.name ?? null;

test('arrows follow rows and columns, cross between areas, and stop at the edge', () => {
  assert.equal(go(map, 'right'), 'planes');
  assert.equal(go(planes, 'left'), 'map');
  assert.equal(go(map, 'left'), null);
  assert.equal(go(planes, 'right'), 'story1');
  assert.equal(go(story1, 'down'), 'story2');
  assert.equal(go(story1, 'left'), 'planes');
  assert.equal(go(silent, 'right'), 'kuar');
  assert.equal(go(kuar, 'up'), 'story2');
  assert.equal(go(kuar, 'down'), null);
});
