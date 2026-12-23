// COLORS. Every color the page uses for text, panels and highlights. Change a value here and it changes everywhere.
//
// Values are hex colors ('#ffb454') or rgb with see-through ('rgb(12 16 19 / 0.85)').
// Keep backgrounds dark: the radar and the maps are drawn for a dark screen.
// `pnpm test` checks that text stays readable on every background, and names the pair that fails.

/** Used with every background, unless a background below sets its own. */
export const COLORS = {
  text: '#dfe5e8', // main text
  muted: '#9aa6ad', // labels and small print
  accent: '#ffb454', // headings, today, buttons, chart lines
  sun: '#ffb454', // the sun in weather icons, whatever the accent is
  bad: '#ff7b72', // a feed that failed, or data that is late
  storm: '#b3231c', // the storm warning panel
};

/**
 * The choices under Background in Settings. The first is the default.
 *
 * To add your own, copy a line and change it. It appears in Settings by itself.
 *   id     short name, lowercase, no spaces. Goes in saved settings and links, so do not rename it later
 *   label  what Settings shows
 *   bg     the page behind everything
 *   panel  the sidebar
 *   line   thin dividing lines
 *   veil   behind text that sits on a map. Use bg with 0.85 at the end
 * Any color above can go in too, to change it for that background only. A full scheme looks like this:
 *   { id: 'plum', label: 'Plum', bg: '#140c16', panel: '#1f1422', line: '#3a2a3f', veil: 'rgb(20 12 22 / 0.85)', accent: '#e6a3ff' },
 */
export const BACKGROUNDS = [
  { id: 'slate', label: 'Slate', bg: '#0c1013', panel: '#14191d', line: '#2a3238', veil: 'rgb(12 16 19 / 0.85)' },
  { id: 'black', label: 'Black', bg: '#000000', panel: '#0a0c0e', line: '#262c31', veil: 'rgb(0 0 0 / 0.85)' },
  { id: 'navy', label: 'Navy', bg: '#0a101d', panel: '#111a2b', line: '#28344b', veil: 'rgb(10 16 29 / 0.85)' },
  { id: 'green', label: 'Green', bg: '#0a120f', panel: '#111c18', line: '#26362f', veil: 'rgb(10 18 15 / 0.85)' },
];

/**
 * The choices under Accent in Settings. The first keeps the accent set above, or the background's own if it has one.
 * To add one, copy a line and change it. Avoid blue and red: blue means rain or normal in the charts, and red means trouble.
 */
export const ACCENTS = [
  { id: 'default', label: 'Amber' },
  { id: 'mint', label: 'Mint', accent: '#7edb9c' },
  { id: 'teal', label: 'Teal', accent: '#4fd1c5' },
  { id: 'violet', label: 'Violet', accent: '#c4a7ff' },
  { id: 'pink', label: 'Pink', accent: '#ff9ecb' },
];
