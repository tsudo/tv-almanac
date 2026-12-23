// Rules for the history and word cards. No page or network code here.

// Wikipedia's list for a day leans toward wars, attacks and disasters. Those are left out of this page.
const GRIM = /\b(kill|murder|deaths?\b|died|dies\b|dying|dead|assassin|massacre|shoot|shot\b|bomb|terror|attack|executed|executions?\b|genocide|crash|suicide|raped|hostage|explo[ds]|injur|casualt|hijack|holocaust|hanged|behead|slaughter|wound|plague|earthquake|tsunami|sank|sunk|severed)/i;

/** Events from Wikipedia's "on this day" reply, newest first, as { year, text }. Throws on a bad reply. */
export function readHistory(body) {
  return body.selected
    .filter((e) => Number.isFinite(e.year) && e.text && !GRIM.test(e.text))
    .map((e) => ({
      year: e.year < 0 ? `${-e.year} BC` : String(e.year),
      text: e.text.replace(/\s*\([^()]*\b(pictured|shown)\b[^()]*\)/g, '').replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim(),
    }));
}

/** `count` items from `start`, going around the end of the list. */
export const turnOf = (list, start, count) => Array.from({ length: Math.min(count, list.length) }, (_, i) => list[(start + i) % list.length]);

/** The word for a day, counted from the first. Days before it work too, since a screen's clock can be wrong. */
export const wordOn = (words, day) => words[((day % words.length) + words.length) % words.length];
