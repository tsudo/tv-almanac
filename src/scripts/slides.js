// Puts one picture in the main frame, with its caption underneath. Only the picture on screen stays in memory.
import { $ } from './util.js';

const SVG = 'http://www.w3.org/2000/svg';
const FADE_MS = 1200; // matches the transition in main.css
const SLOW_MS = 30_000;
const DECODE_MS = 2000;

/** Waits for a task, or for the time to run out and `late` to answer instead. */
function within(ms, task, late) {
  let timer;
  const clock = new Promise((resolve) => {
    timer = setTimeout(resolve, ms);
  }).then(late);
  return Promise.race([task, clock]).finally(() => clearTimeout(timer));
}

export function caption({ title = '', text = '', credit = '' }) {
  $('caption-title').textContent = title;
  $('caption-text').textContent = text;
  $('caption-credit').textContent = credit;
}

/** Loads a slide off screen. Resolves to its element, or null if the picture fails. */
export async function load(slide) {
  if (slide.element) return slide.element;
  const img = new Image();
  img.alt = slide.title;
  img.src = slide.src;
  try {
    await within(SLOW_MS, new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('did not load'));
    }), () => { throw new Error('took too long'); });
    // Decoding first avoids a stutter in the fade. A screen that is not drawing never finishes it, so do not wait long.
    await within(DECODE_MS, img.decode(), () => {});
  } catch (err) {
    console.warn('picture failed', slide.src, err.message);
    return null;
  }
  const frame = document.createElement('div');
  const ratio = img.naturalWidth / img.naturalHeight;
  frame.className = slide.kind ?? (ratio > 1.25 && ratio < 1.8 ? 'fill' : 'whole');
  frame.append(img);
  if (slide.outline) {
    const svg = document.createElementNS(SVG, 'svg');
    const shape = document.createElementNS(SVG, 'polygon');
    svg.setAttribute('viewBox', '0 0 1200 800');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid slice'); // crops the way the photo does
    shape.setAttribute('points', slide.outline);
    svg.append(shape);
    frame.append(svg);
  }
  return frame;
}

export function put(slide, el) {
  const old = [...$('picture').children].filter((c) => c !== el);
  el.classList.remove('shown');
  $('picture').append(el);
  caption(slide);
  void el.offsetWidth; // start the fade from the hidden state
  el.classList.add('shown');
  for (const c of old) c.classList.remove('shown');
  setTimeout(() => {
    for (const c of old) if (!c.classList.contains('shown')) c.remove();
  }, FADE_MS);
}

export function clear() {
  $('picture').replaceChildren();
  caption({});
}
