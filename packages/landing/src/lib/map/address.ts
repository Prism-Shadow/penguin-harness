/**
 * The map's addresses. The address is the state: a link, Back and a reload all restore it.
 *
 *   /map/                                   the first view, nothing chosen
 *   /map/?view=<view>                       another view
 *   /map/?view=<view>&at=<own id>           something only that view draws: a step, a job
 *   /map/<id>/                              a place, in the view that is its home
 *   /map/<id>/?view=<view>                  the same place, in this view
 *   /map/<id>/?example=<journey>&step=<n>   a step of a worked example, n from 1
 */
import { VIEW_IDS } from "./views/types";
import type { ViewId } from "./views/types";

export interface Address {
  id: string | null;
  /** null: the place's home, or the first view. */
  view: ViewId | null;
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
  const view = VIEW_IDS.find((one) => one === query.get("view")) ?? null;
  return {
    id: id === "" ? null : id,
    view,
    at: view === null ? null : query.get("at"),
    example,
    step: example !== null && step > 0 ? step : example !== null ? 1 : 0,
  };
}

export function writeAddress({ id, view, at, example, step }: Partial<Address>): string {
  const path = id ? `/map/${id}/` : "/map/";
  if (example) return `${path}?example=${encodeURIComponent(example)}&step=${step ?? 1}`;
  if (!view) return path;
  return `${path}?view=${view}${at ? `&at=${encodeURIComponent(at)}` : ""}`;
}

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
