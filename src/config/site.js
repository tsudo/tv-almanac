// START HERE. SETTINGS FOR THE WHOLE SITE. Names, place, times, headlines, stocks, teams, audio and video. Colors are in colors.js.
//
// This file is public. Never put a home address, exact coordinates, a password or a token in it.
// After a change, run `pnpm test`. An empty list, [], turns that part off everywhere, its switch in Settings included.

/* ---------- Name ---------- */

export const SITE = {
  name: 'TV Fern', // browser tab and bookmarks
  shortName: 'TV Fern', // under a home screen icon, so keep it short
  description: 'A quiet screen for a TV you leave on: weather, the sky and headlines at a glance.', // shown when the page is bookmarked or shared
  about: 'A personal, noncommercial page for a TV you leave on. Made from the TV Fern template.', // the About section in Settings
  searchable: false, // false asks search engines to leave the page out
};

/** True when a server answers /api/ (src/worker, on Cloudflare). False for GitHub Pages and other plain hosting. */
export const SERVER = false;

/* ---------- Place ---------- */

/**
 * The place every visitor sees. With `null`, each visitor enters a ZIP code, which is kept on their device.
 *   name, area   city and state, as shown on screen
 *   lat, lon     city level only, two decimals
 *   zone         time zone name from https://en.wikipedia.org/wiki/List_of_tz_database_time_zones
 *   forecast     open https://api.weather.gov/points/34.75,-92.29 with your own numbers and copy "forecast"
 *   station      airport weather station: K and three letters
 *   alertZones   county and forecast zone codes. The page above gives one of each. Add neighboring counties here
 *   alertArea    finishes the line "No alerts for ..."
 *   climate      station for normals and records, usually the same as `station`. '' leaves them out
 * Optional:
 *   region       center of the outlook maps
 *   box          the area that makes a storm map worth showing. Otherwise about 120 miles each way
 *   photo        center of the satellite photo and how many degrees tall it is
 *   outline      a line to draw on that photo, as [lon, lat] corners
 */
export const HOME = null;

/**
 * Used only when HOME is null: the ZIP code a new screen starts with, such as '80202'. '' asks the visitor.
 * This file is public, so a ZIP code here is too.
 */
export const HOME_ZIP = '';

/* ---------- Times ---------- */

/**
 * Seconds each kind of view stays in the main frame, in this order: radar, another weather map, then charts and photos, which alternate.
 * inARow is how many charts and photos show before radar comes back. Raise it for less radar.
 */
export const TURNS = { radar: 40, map: 20, picture: 45, inARow: 2 };

/**
 * Parts of the day that favor some slides and cards: those get every other turn. Hours are 0 to 24, local time.
 * Hours not listed favor nothing.
 *   slides  charts: hours, week, record, rain, world, station, cities, stars, daylight, moons, coming,
 *                   path, planets, orbits, year
 *           photos: disk, sun, region
 *   cards   sky, games, history, christmas, season, word, month, year
 */
export const EDITIONS = [
  { from: 5, to: 10, slides: ['hours', 'week', 'path', 'cities', 'disk'], cards: ['history', 'word', 'month'] },
  { from: 10, to: 17, slides: ['hours', 'week', 'record', 'rain'], cards: [] },
  { from: 17, to: 24, slides: ['stars', 'planets', 'coming', 'week', 'station'], cards: ['games'] },
];

/** Hours when the page is dimmed. A storm warning always shows at full brightness. */
export const NIGHT = { from: 22, to: 6 };

/** The world clock slide, west to east. Five fit across the screen. `zone` is a time zone name, as in HOME. */
export const CITIES = [
  { name: 'Los Angeles', zone: 'America/Los_Angeles', lat: 34.05, lon: -118.24 },
  { name: 'New York', zone: 'America/New_York', lat: 40.71, lon: -74.01 },
  { name: 'London', zone: 'Europe/London', lat: 51.51, lon: -0.13 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', lat: 35.68, lon: 139.69 },
  { name: 'Sydney', zone: 'Australia/Sydney', lat: -33.87, lon: 151.21 },
];

/* ---------- Radar ---------- */

/**
 * On a dry night radar shows specks: birds, insects and echoes from the ground. True leaves them out while the airport, the forecast,
 * the alert list and NOAA's cleaned radar all say it is dry. False always shows them.
 */
export const CLEAR_DRY_RADAR = true;

/* ---------- Headlines ---------- */

/**
 * News sources, taking turns in this order. To add one, copy a line and change it.
 *   id       short name, no spaces, used once
 *   name     shown above the headlines
 *   kind     'rss' for any RSS feed, or 'hn' for Hacker News
 *   url      the feed's address
 *   home     the site's address, for the credits
 *   topic    the icon beside the name: 'tech', 'science', 'space' or 'news' (optional, news if left out)
 *   science  true puts it under the science switch in Settings (optional)
 *   skip     leaves out titles that match this pattern (optional)
 */
export const NEWS = [
  { id: 'nasa', name: 'NASA', kind: 'rss', topic: 'space', science: true, url: 'https://www.nasa.gov/feed/', home: 'https://www.nasa.gov/news/', skip: /^APOD\b/ },
  { id: 'hn', name: 'Hacker News', kind: 'hn', topic: 'tech', url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=10', home: 'https://news.ycombinator.com/' },
  { id: 'sciencenews', name: 'Science News', kind: 'rss', topic: 'science', science: true, url: 'https://www.sciencenews.org/feed', home: 'https://www.sciencenews.org/' },
  { id: 'npr', name: 'NPR', kind: 'rss', url: 'https://feeds.npr.org/1001/rss.xml', home: 'https://www.npr.org/' },
  { id: 'quanta', name: 'Quanta Magazine', kind: 'rss', topic: 'science', science: true, url: 'https://www.quantamagazine.org/feed/', home: 'https://www.quantamagazine.org/' },
  { id: 'skytel', name: 'Sky & Telescope', kind: 'rss', topic: 'space', science: true, url: 'https://skyandtelescope.org/astronomy-news/feed/', home: 'https://skyandtelescope.org/' },
];

/* ---------- Stocks ---------- */

/**
 * The ticker along the bottom, from TradingView. `proName` is EXCHANGE:SYMBOL, as in the address of the stock's page there.
 * TradingView will not show mutual funds outside its own site. For no ticker, use: export const STOCKS = [];
 */
export const STOCKS = [
  { proName: 'FOREXCOM:SPXUSD', title: 'S&P 500' },
  { proName: 'FOREXCOM:DJI', title: 'Dow' },
  { proName: 'FOREXCOM:NSXUSD', title: 'Nasdaq 100' },
  { proName: 'NYSE:KO', title: 'Coca-Cola' },
  { proName: 'NASDAQ:AAPL', title: 'Apple' },
  { proName: 'NASDAQ:WMT', title: 'Walmart' },
  { proName: 'NYSE:XOM', title: 'Exxon Mobil' },
];

/* ---------- Teams ---------- */

/** The name on the games card, and in the line before a game. */
export const TEAM = 'Broncos';

/**
 * That team's schedules, from ESPN.
 *   id     short name, no spaces, used once
 *   label  the sport, as shown on the card
 *   path   the sport and league in ESPN addresses, such as football/nfl or baseball/mlb
 *   team   the number in the address of the team's ESPN page: espn.com/college-football/team/_/id/8. Pro teams show letters there, so ask an
 *          assistant, or look for "id" at https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/den
 */
export const SPORTS = [];
// Remove the two slashes below, and the line above, to follow a team. This one is the Denver Broncos.
// export const SPORTS = [{ id: 'nfl', label: 'Football', path: 'football/nfl', team: '7' }];

/* ---------- Audio and video ---------- */

/**
 * Radio in the audio menu. The page is always silent until someone picks one.
 *   id     short name, no spaces, used once
 *   label  shown in the menu
 *   icon   'note', the same for every station. More can be drawn in src/components/Icon.astro
 *   url    the stream itself: https, and it plays by itself in a browser tab. Not a web page, and not a .pls or .m3u file
 *   home   the station's site, for the credits
 */
export const STATIONS = [
  { id: 'jazz', label: 'Jazz24', icon: 'note', url: 'https://knkx-live-a.edge.audiocdn.com/6285_128k', home: 'https://www.jazz24.org/' },
  { id: 'code', label: 'Code', icon: 'note', url: 'https://coderadio-admin-v2.freecodecamp.org/listen/coderadio/radio.mp3', home: 'https://coderadio.freecodecamp.org/' },
];

/**
 * Live YouTube scenes for Zen mode, always silent.
 *   id       short name, no spaces, used once
 *   label    shown under the video
 *   video    the letters after watch?v= in the address. It stops working if the owner restarts the stream, and the page skips it
 *   channel  use this in place of `video` for a channel with one live stream: the id that starts with UC
 */
export const SCENES = [
  { id: 'jellies', label: 'Moon jellies, Monterey Bay Aquarium', video: 'zL68biE6wAs' },
  { id: 'kelp', label: 'Kelp forest, Monterey Bay Aquarium', video: 'w3LjpFhySTg' },
  { id: 'reef', label: 'Coral reef, Monterey Bay Aquarium', video: '1VBPxAkaNDU' },
  { id: 'sea', label: 'Open sea, Monterey Bay Aquarium', video: 'n_GpVsz4nHU' },
  { id: 'bay', label: 'Monterey Bay, Monterey Bay Aquarium', video: 'fVa6-zCBR7A' },
  { id: 'earth', label: 'Earth from the space station, Sen', channel: 'UCkvW_7kp9LJrztmgA4q4bJQ' },
];
