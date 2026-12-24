// The fern in Zen mode, drawn from a few rules. It opens through the day: small in the morning, full by evening.

const RAD = Math.PI / 180;
const STEPS = 44; // pairs of leaflets on a frond
const FROM = 5; // hour the fern starts to open
const TO = 21; // hour it is full

// Oldest first. `lean` is degrees from straight up, `bend` is how far the frond arches over, `opens` is its turn in the day.
const FRONDS = [
  { lean: -14, bend: -58, size: 300, opens: -0.6 },
  { lean: 16, bend: 62, size: 270, opens: -0.5 },
  { lean: -38, bend: -66, size: 250, opens: -0.35 },
  { lean: 40, bend: 64, size: 215, opens: 0 },
  { lean: 3, bend: 34, size: 335, opens: 0.15 },
  { lean: -26, bend: -40, size: 330, opens: 0.35 },
  { lean: 27, bend: 44, size: 285, opens: 0.5 },
];

const between = (n, low, high) => Math.min(high, Math.max(low, n));

/** How far through its day the fern is, 0 to 1, for an hour such as 13.5. After midnight it stays full until morning. */
export const fernDay = (hour) => (hour < FROM ? 1 : between((hour - FROM) / (TO - FROM), 0, 1));

/** One frond as path strings. `shade` is its outline, which hides the fronds behind it. `open` is 0 for a tight curl and 1 for fully open. */
function frond({ lean, bend, size }, open) {
  const long = size * (0.25 + 0.75 * open);
  const step = long / STEPS;
  let [x, y] = [0, 0];
  let stem = 'M0 0';
  let leaves = '';
  const edges = { '-1': [], 1: [] };
  for (let i = 1; i <= STEPS; i += 1) {
    const t = i / STEPS;
    // A young frond ends in a curl, which loosens as it opens.
    const curl = (1 - open) * 620 * Math.max(0, t - 0.45) ** 1.6 * Math.sign(bend);
    const way = lean + bend * t * t + curl;
    x += step * Math.sin(way * RAD);
    y -= step * Math.cos(way * RAD);
    stem += `L${x.toFixed(1)} ${y.toFixed(1)}`;
    if (t < 0.12) continue; // bare stalk
    const wide = Math.sin(Math.PI * between((t - 0.06) / 0.98, 0, 1) ** 0.62) * size * 0.2 * (0.15 + 0.85 * open) + 1.5;
    for (const side of [-1, 1]) {
      const [a, tip] = [(way + side * 66) * RAD, (way + side * 50) * RAD];
      const [mx, my] = [x + wide * 0.55 * Math.sin(a), y - wide * 0.55 * Math.cos(a)];
      const [ex, ey] = [mx + wide * 0.5 * Math.sin(tip), my - wide * 0.5 * Math.cos(tip)];
      const [px, py] = [Math.cos(a) * step * 0.44, Math.sin(a) * step * 0.44];
      edges[side].push(`${ex.toFixed(1)} ${ey.toFixed(1)}`);
      leaves += `M${x.toFixed(1)} ${y.toFixed(1)}Q${(mx + px).toFixed(1)} ${(my + py).toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}Q${(mx - px).toFixed(1)} ${(my - py).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}Z`;
    }
  }
  return { stem, leaves, shade: `M${[...edges[-1], ...edges[1].reverse()].join('L')}Z` };
}

/** The fronds showing at a point in the day, back to front, each as { shade, leaves, stem } growing from 0,0. */
export const fernAt = (day) => FRONDS.map((f) => ({ f, open: between((day - f.opens) / 0.5, 0, 1) })).filter(({ open }) => open > 0.04).map(({ f, open }) => frond(f, open));
