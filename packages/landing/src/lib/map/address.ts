/**
 * The map's addresses. The address is the state: a link, Back and a reload all restore it.
 *
 *   /map/                                   the world
 *   /map/<id>/                              a place, among its neighbours
 *   /map/<id>/?inside                       the same place, from the inside
 *   /map/<id>/?example=<journey>&step=<n>   a step of a worked example, n from 1
 */
export interface Address {
  id: string | null;
  inside: boolean;
  example: string | null;
  step: number;
}

export const WORLD: Address = { id: null, inside: false, example: null, step: 0 };

export function readAddress(pathname: string, search: string): Address {
  const id = decodeURIComponent(pathname)
    .replace(/^\/map/, "")
    .replace(/^\/+|\/+$/g, "");
  const query = new URLSearchParams(search);
  const example = query.get("example");
  const step = Number.parseInt(query.get("step") ?? "1", 10);
  return {
    id: id === "" ? null : id,
    inside: query.has("inside"),
    example,
    step: example !== null && step > 0 ? step : example !== null ? 1 : 0,
  };
}

export function writeAddress({ id, inside, example, step }: Partial<Address>): string {
  const path = id ? `/map/${id}/` : "/map/";
  if (example) return `${path}?example=${encodeURIComponent(example)}&step=${step ?? 1}`;
  return inside ? `${path}?inside` : path;
}

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
