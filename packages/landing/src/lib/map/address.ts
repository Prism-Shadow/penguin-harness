/**
 * The map's addresses. The address is the state: a link, Back and a reload all restore it.
 *
 *   /map/                                   nothing chosen
 *   /map/<id>/                              a place
 *   /map/?at=<part>:<own id>                something only a part of the page draws: a step, a job
 *   /map/<id>/?example=<journey>&step=<n>   a step of a worked example, n from 1
 */
export interface Address {
  id: string | null;
  at: string | null;
  example: string | null;
  step: number;
}

export function readAddress(pathname: string, search: string): Address {
  const id = decodeURIComponent(pathname)
    .replace(/^\/map/, "")
    .replace(/^\/+|\/+$/g, "");
  const query = new URLSearchParams(search);
  const example = query.get("example");
  const step = Number.parseInt(query.get("step") ?? "1", 10);
  return {
    id: id === "" ? null : id,
    at: id === "" ? query.get("at") : null,
    example,
    step: example !== null && step > 0 ? step : example !== null ? 1 : 0,
  };
}

export function writeAddress({ id, at, example, step }: Partial<Address>): string {
  const path = id ? `/map/${id}/` : "/map/";
  if (example) return `${path}?example=${encodeURIComponent(example)}&step=${step ?? 1}`;
  return !id && at ? `${path}?at=${at.split(":").map(encodeURIComponent).join(":")}` : path;
}

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
