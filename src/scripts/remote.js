// Arrow keys on a TV remote move to the nearest button or link in that direction. OK presses it, as Enter does.
import { nearest } from '../lib/remote.js';

const DIRECTIONS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const IDLE_MS = 60_000;

let last = null; // where the highlight was, so the first press after a pause picks up there
let idle = null;

const targets = () => [...document.querySelectorAll('button, a[href]')]
  .filter((el) => !el.disabled && el.offsetParent && !el.closest('#map'));

export function startRemote() {
  // Capture runs before the map's own arrow key handling.
  document.addEventListener('keydown', (e) => {
    // Let go after a minute, because headlines stop rotating while one is highlighted.
    clearTimeout(idle);
    idle = setTimeout(() => document.activeElement?.blur(), IDLE_MS);

    const direction = DIRECTIONS[e.key];
    if (!direction || e.altKey || e.ctrlKey || e.metaKey) return;
    const all = targets();
    const current = all.includes(document.activeElement) ? document.activeElement : null;
    const next = current
      ? nearest(current.getBoundingClientRect(), all.filter((el) => el !== current), direction, (el) => el.getBoundingClientRect())
      : all.find((el) => el.id === 'storm-dismiss') ?? (all.includes(last) ? last : all[0]); // a warning's button comes first
    e.preventDefault();
    e.stopPropagation();
    if (!next) return;
    next.focus();
    last = next;
  }, true);
}
