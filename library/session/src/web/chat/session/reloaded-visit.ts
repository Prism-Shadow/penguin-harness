let entered = false;

/**
 * Whether entering the page at `path` only goes on with the visit the reader was on when they
 * reloaded. Only the first page asked about after the load can be that one: coming back to it
 * later is a visit of its own.
 */
export function isReloadedVisit(path: string): boolean {
  if (entered) return false;
  entered = true;
  // The entry keeps the address the page was loaded at, wherever the app has gone since.
  const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return load?.type === "reload" && new URL(load.name).pathname.endsWith(path);
}
