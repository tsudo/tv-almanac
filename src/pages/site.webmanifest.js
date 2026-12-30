// The name and icons a TV or phone uses when the page is saved to its home screen.
import { BACKGROUNDS } from '../config/colors.js';
import { SITE } from '../config/site.js';
import { BASE } from '../lib/storage.js';

export const GET = () => new Response(JSON.stringify({
  name: SITE.name,
  short_name: SITE.shortName,
  start_url: BASE,
  display: 'fullscreen',
  background_color: BACKGROUNDS[0].bg,
  theme_color: BACKGROUNDS[0].panel,
  icons: [
    ...[192, 512].map((n) => ({ src: `${BASE}icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' })),
    { src: `${BASE}icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}));
