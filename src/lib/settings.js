// Every setting a visitor can change, and how a set of them becomes a link. The first choice is the default.
// Storm warnings are left out on purpose: they cannot be turned off.
import { ACCENTS, BACKGROUNDS } from '../config/colors.js';
import { CITIES, NEWS, NIGHT, SCENES, SPORTS, STOCKS, TEAM } from '../config/site.js';

const ON_OFF = [['on', 'On'], ['off', 'Off']];

const hour = (h) => `${String(h).padStart(2, '0')}:00 (${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'})`;

// A part with an empty list in config/site.js has nothing to switch.
const EMPTY = Object.entries({ cities: CITIES, headlines: NEWS.filter((s) => !s.science), science: NEWS.filter((s) => s.science), sports: SPORTS, stocks: STOCKS })
  .filter(([, list]) => !list.length).map(([id]) => id);

export const GROUPS = [
  {
    name: 'Main frame',
    settings: [
      { id: 'frame', label: 'What it shows', note: 'The full rotation adds other weather maps and everything turned on below.', choices: [['all', 'Full rotation'], ['fixed', 'Radar only']] },
      { id: 'editions', label: 'Time of day', note: `Daytime favors the forecast, and evenings tonight’s sky${SPORTS.length ? ' and games' : ''}.`, choices: [['on', 'Follow the day'], ['off', 'Same all day']] },
      { id: 'moments', label: 'Moments', note: `A line below the map shortly before a space station pass, ${SPORTS.length ? `a ${TEAM} game, ` : ''}a rocket launch, sunset or a freeze.`, choices: ON_OFF },
      { id: 'hours', label: 'Forecast charts', note: 'The next 24 hours, the week ahead, today against the record, and rain by month.', choices: ON_OFF },
      { id: 'earth', label: 'Earth pictures', choices: ON_OFF },
      { id: 'space', label: 'Space pictures', choices: ON_OFF },
      { id: 'station', label: 'Space station', choices: ON_OFF },
      { id: 'sky', label: 'Sky charts', note: 'Sun, Moon, planets, stars, seasons and holiday countdowns.', choices: ON_OFF },
      { id: 'cities', label: 'World clock', choices: ON_OFF },
      { id: 'winter', label: 'Winter and holiday pictures', note: 'Snow from December to February, and holiday scenes until December 25, then New Year’s until January 2.', choices: ON_OFF },
      { id: 'santa', label: 'Santa tracker', note: 'December 23 to 25.', choices: ON_OFF },
    ],
  },
  {
    name: 'Clock and screen',
    settings: [
      { id: 'time', label: 'Time', choices: [['24', '24-hour'], ['12', '12-hour']] },
      { id: 'seconds', label: 'Seconds', note: 'Shown small, next to the sidebar clock.', choices: [['off', 'Off'], ['on', 'On']] },
      { id: 'date', label: 'Date', choices: [['long', 'Tue Dec 22'], ['iso', '2026-12-22']] },
      { id: 'background', label: 'Background', choices: BACKGROUNDS.map((b) => [b.id, b.label]) },
      { id: 'accent', label: 'Accent color', note: 'Headings, chart lines and today’s date.', choices: ACCENTS.map((a) => [a.id, a.label]) },
      { id: 'brightness', label: 'Brightness', note: 'Overnight dimming adds to this. Storm warnings always show at full brightness.', choices: [['100', '100%'], ['70', '70%'], ['45', '45%'], ['25', '25%']] },
      { id: 'night', label: 'Overnight', note: `From ${hour(NIGHT.from)} to ${hour(NIGHT.to)}. The clock appears after 15 minutes without a button press.`, choices: [['clock', 'Clock only'], ['dim', 'Dimmed'], ['off', 'Full brightness']] },
      { id: 'zen', label: 'Zen mode', note: 'The fern opens a little at a time through the day.', choices: [['clock', 'Clock and fern'], ['plain', 'Clock only'], ...(SCENES.length ? [['scene', 'Live video']] : []), ['off', 'Off']] },
    ],
  },
  {
    name: STOCKS.length ? 'Sidebar and ticker' : 'Sidebar',
    settings: [
      { id: 'advice', label: 'Day in a line', note: 'What the day will be like, in turn beside the temperature.', choices: ON_OFF },
      { id: 'row', label: 'Forecast row', note: 'Below the current weather.', choices: [['both', 'Days, then hours'], ['days', 'Days only']] },
      { id: 'headlines', label: 'News headlines', choices: ON_OFF },
      { id: 'science', label: 'Science and space headlines', choices: ON_OFF },
      { id: 'cards', label: 'Season and calendar cards', note: 'Adds a sun and moon card when the sky charts are not showing.', choices: ON_OFF },
      { id: 'history', label: 'Today in history', note: 'Attacks, deaths and disasters are left out.', choices: ON_OFF },
      { id: 'word', label: 'Word of the day', choices: ON_OFF },
      { id: 'christmas', label: 'Christmas facts and lore', note: 'December 1 to 25.', choices: ON_OFF },
      { id: 'sports', label: `${TEAM} card`, choices: ON_OFF },
      { id: 'stocks', label: 'Stock ticker', choices: ON_OFF },
    ],
  },
].map((g) => ({ ...g, settings: g.settings.filter((s) => !EMPTY.includes(s.id)) }));

export const SETTINGS = GROUPS.flatMap((g) => g.settings);

const MARK = 's'; // in every link, so a link with only defaults still resets the other screen

export const isLink = (query) => new URLSearchParams(query).has(MARK);

/** Reads a link or a saved string. Anything missing or unknown becomes the default. */
export function readSettings(query) {
  const given = new URLSearchParams(query ?? '');
  return Object.fromEntries(SETTINGS.map(({ id, choices }) => {
    const value = given.get(id);
    return [id, choices.some(([c]) => c === value) ? value : choices[0][0]];
  }));
}

/** Only the changed settings go in, which keeps links short. */
export function writeSettings(values) {
  const out = new URLSearchParams({ [MARK]: '1' });
  for (const { id, choices } of SETTINGS) if (values[id] !== choices[0][0]) out.set(id, values[id]);
  return out.toString();
}
