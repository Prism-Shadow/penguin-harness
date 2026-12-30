/**
 * The map's addresses. The address is the state: a link, Back and a reload all restore it.
 *
 *   /map/                 nothing chosen
 *   /map/<id>/            a place, with its details open; a module is lit on the canvas too
 *   /map/?mark=<id>       an entry of a tree that is held lit
 *
 * Any other query is from an earlier page and shows the map with nothing chosen.
 */
export interface Address {
  id: string | null;
  mark: string | null;
}

export function readAddress(pathname: string, search: string): Address {
  const id = decodeURIComponent(pathname)
    .replace(/^\/map/, "")
    .replace(/^\/+|\/+$/g, "");
  if (id !== "") return { id, mark: null };
  const query = new URLSearchParams(search);
  return { id: null, mark: ([...query.keys()].join() === "mark" && query.get("mark")) || null };
}

export function writeAddress({ id, mark }: Partial<Address>): string {
  if (id) return `/map/${id}/`;
  return mark ? `/map/?mark=${encodeURIComponent(mark)}` : "/map/";
}

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
