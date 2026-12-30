/**
 * The map's addresses. The address is the state: a link, Back and a reload all restore it.
 *
 *   /map/                 nothing chosen
 *   /map/<id>/            a module or an entry of a tree that is held lit; of any other place, the
 *                         nearest one that its id names
 *   ?scenario=<name>      the scenario whose steps are shown
 */
export interface Address {
  id: string | null;
  /** The last part of its id. */
  scenario: string | null;
}

const SCENARIOS = "scenarios/";

export function readAddress(pathname: string, search: string): Address {
  const id = decodeURIComponent(pathname)
    .replace(/^\/map/, "")
    .replace(/^\/+|\/+$/g, "");
  const scenario = new URLSearchParams(search).get("scenario");
  // A scenario's own place, as other pages link to it.
  if (id.startsWith(SCENARIOS)) return { id: null, scenario: id.slice(SCENARIOS.length) };
  return { id: id || null, scenario: scenario || null };
}

export function writeAddress({ id, scenario }: Partial<Address>): string {
  const path = id ? `/map/${encodeURI(id)}/` : "/map/";
  return scenario ? `${path}?scenario=${encodeURIComponent(scenario)}` : path;
}

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
