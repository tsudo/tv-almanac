/** What the screen does at this hour: 'off', 'dim', or 'clock' once nobody has touched it for a while. */
export function nightLook({ choice, hour, from, to, idle, wait, zen }) {
  if (choice === 'off' || !(hour >= from || hour < to)) return 'off';
  // Zen is a scene someone picked for the night, so the clock leaves it alone.
  return choice === 'clock' && idle >= wait && !zen ? 'clock' : 'dim';
}
