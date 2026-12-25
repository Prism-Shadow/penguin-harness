/**
 * Fetches the drawings that stand in lists (lib/drawings.ts) before a list wants them: at once when
 * the page the app opens on is one with such a list, whose rows come from the server and so later;
 * else once the browser has nothing to do, so that the start waits for nothing more.
 */
const LISTS = /^\/(plugins|agents|settings|apps)(\/|$)/;

// Without it each drawing is fetched as a file of its own.
const fetchDrawings = () => void import("./drawings").catch(() => undefined);

export function fetchDrawingsEarly(path = location.pathname): void {
  if (LISTS.test(path)) fetchDrawings();
  else if (typeof requestIdleCallback === "function") requestIdleCallback(fetchDrawings);
  else setTimeout(fetchDrawings, 1000);
}
