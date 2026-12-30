/**
 * The map's addresses. The address is the state: a link, Back and a reload all restore it.
 *
 *   /map/                 nothing chosen
 *   /map/<id>/            a place, with its details open
 *   /map/?mark=<id>       what is held lit on the world map: a component's short id, or an entry's
 *
 * Any other query is from an earlier page and shows the map with nothing chosen.
 */
export interface Address {
  id: string | null;
  mark: string | null;
}

const COMPONENTS = "capabilities/";

export function readAddress(pathname: string, search: string): Address {
  const id = decodeURIComponent(pathname)
    .replace(/^\/map/, "")
    .replace(/^\/+|\/+$/g, "");
  if (id !== "") return { id, mark: null };
  const query = new URLSearchParams(search);
  const mark = [...query.keys()].join() === "mark" ? query.get("mark") : null;
  if (!mark) return { id: null, mark: null };
  return { id: null, mark: /[/:]/.test(mark) ? mark : COMPONENTS + mark };
}

export function writeAddress({ id, mark }: Partial<Address>): string {
  if (id) return `/map/${id}/`;
  if (!mark) return "/map/";
  const short = mark.startsWith(COMPONENTS) ? mark.slice(COMPONENTS.length) : mark;
  return `/map/?mark=${encodeURIComponent(short)}`;
}

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
