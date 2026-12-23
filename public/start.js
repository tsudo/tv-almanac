// Reloads a page whose own script never ran. For about a minute after a deploy, Cloudflare can serve the new page while
// its script is still missing, and without this the TV would stay blank, with no storm warnings.
// This file keeps the same name in every version, so it is always there. The page's script sets data-started when it is up.
(() => {
  const FIRST_MS = 20000;
  const MOST_MS = 300000;
  let tries = 0;
  const remember = (value) => {
    try {
      sessionStorage.setItem('start-tries', String(value));
    } catch (err) {
      console.warn('storage unavailable', err.name); // then every wait is the first one
    }
  };
  try {
    tries = Number(sessionStorage.getItem('start-tries')) || 0;
  } catch (err) {
    console.warn('storage unavailable', err.name);
  }
  setTimeout(() => {
    if (document.documentElement.dataset.started) {
      remember(0);
      return;
    }
    console.warn('page did not start, reloading');
    remember(tries + 1);
    location.reload();
  }, Math.min(FIRST_MS * 2 ** tries, MOST_MS)); // longer each time, so a slow TV gets to finish
})();
