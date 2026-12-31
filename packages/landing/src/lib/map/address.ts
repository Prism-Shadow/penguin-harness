/**
 * The map's addresses: `/map/`, and `?scenario=<name>` for the scenario whose steps are shown.
 * Nothing on the canvas has one. The addresses of earlier pages, `/map/<place>/`, open the map too.
 */
export const placeOf = (pathname: string): string =>
  decodeURIComponent(pathname)
    .replace(/^\/map/, "")
    .replace(/^\/+|\/+$/g, "");

/** The name of the scenario that is this place. */
export const scenarioOf = (place: string): string | null =>
  /^scenarios\/([^/]+)/.exec(place)?.[1] ?? null;

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
