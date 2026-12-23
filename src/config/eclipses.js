// Eclipses that can be seen from Little Rock, by the time of the deepest point.
// Lunar: NASA's eclipse tables (eclipse.gsfc.nasa.gov), keeping those with the Moon up here.
// Solar: calculated for Little Rock from NASA's eclipse elements. The method matches the Naval Observatory for 2017.
// `local` ones are described for Little Rock, so they show only near it. The rest show wherever the Moon is up.
// For another city, look up its eclipses at timeanddate.com/eclipse/in, replace the local ones and set ECLIPSE_PLACE.
export const ECLIPSE_PLACE = { lat: 34.75, lon: -92.29 };
export const ECLIPSES = [
  { at: '2028-01-12T04:13Z', kind: 'lunar', name: 'Partial lunar eclipse', text: 'Only a sliver of the full moon darkens.' },
  { at: '2028-01-26T14:09Z', kind: 'solar', local: true, name: 'Partial solar eclipse', text: 'The Moon covers 7% of the Sun, just after sunrise.' },
  { at: '2029-01-14T17:08Z', kind: 'solar', local: true, name: 'Partial solar eclipse', text: 'The Moon covers half of the Sun.' },
  { at: '2029-06-26T03:22Z', kind: 'lunar', name: 'Total lunar eclipse', text: 'The Moon turns red for 1 hour 42 minutes.' },
  { at: '2029-12-20T22:42Z', kind: 'lunar', local: true, name: 'Total lunar eclipse', text: 'The Moon rises in the last minutes of the red phase.' },
  { at: '2031-11-14T22:20Z', kind: 'solar', local: true, name: 'Partial solar eclipse', text: 'The Moon covers 9% of the Sun, just before sunset.' },
  { at: '2033-03-30T18:05Z', kind: 'solar', local: true, name: 'Partial solar eclipse', text: 'The Moon covers 2% of the Sun.' },
  { at: '2033-10-08T10:55Z', kind: 'lunar', name: 'Total lunar eclipse', text: 'The Moon turns red for 1 hour 19 minutes before dawn.' },
  { at: '2035-08-19T01:11Z', kind: 'lunar', local: true, name: 'Partial lunar eclipse', text: 'A tenth of the full moon darkens, just after it rises.' },
  { at: '2036-08-07T02:51Z', kind: 'lunar', name: 'Total lunar eclipse', text: 'The Moon turns red for 1 hour 35 minutes.' },
  { at: '2038-07-02T12:08Z', kind: 'solar', local: true, name: 'Partial solar eclipse', text: 'The Moon covers 2% of the Sun, just after sunrise.' },
  { at: '2040-11-04T19:07Z', kind: 'solar', local: true, name: 'Partial solar eclipse', text: 'The Moon covers a third of the Sun.' },
  { at: '2045-08-12T17:03Z', kind: 'solar', local: true, total: true, name: 'Total solar eclipse', text: 'The Sun goes dark over Little Rock at midday.' },
];
