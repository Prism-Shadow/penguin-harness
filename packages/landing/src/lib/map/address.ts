/**
 * The map's addresses. The address is the state: a link, Back and a reload all restore it.
 *
 *   /map/                                   nothing chosen
 *   /map/<id>/                              a place
 *   /map/?at=<part>:<own id>                something only a part of the page draws: a step, a job
 *   /map/repositories/<name>/               a repository, chosen in the diagram of them
 *   /map/?tree=<name>&mark=<what>           one view of part 3, and what is marked or open in it
 *   /map/?run=<route>                       one route of part 2; a step of one is an `at`
 */
export const TREES = ["features", "code", "cli", "data", "skills"] as const;
export type TreeName = (typeof TREES)[number];

/** The routes of part 2; what they are is in runs.ts. */
export const ROUTES = ["page", "chat", "clock"] as const;
export type RouteName = (typeof ROUTES)[number];

/** What was told on its own once, and what tells it now. */
const NOW_ROUTE: Readonly<Record<string, RouteName>> = { remote: "page", "chat-remote": "chat" };
const NOW_STEP: Readonly<Record<string, string>> = {
  forward: "send",
  fetch: "write",
  clock: "plan",
};
const atNow = (at: string): string =>
  at.replace(
    /^runs:([^/]+)\/(.+)$/,
    (_, route: string, step: string) =>
      `runs:${NOW_ROUTE[route] ?? route}/${NOW_STEP[step] ?? step}`,
  );

/** Where the repositories are among the places. They were a view of part 3 once: `?tree=` this. */
export const REPOSITORIES = "repositories";

/** Marks what is made for no feature, where `mark` would name one. */
export const UNSERVED = "unserved";
/** The table of the features with every row closed, where `mark` would name the open one. */
export const CLOSED = "none";

export interface Address {
  id: string | null;
  at: string | null;
  tree: TreeName | null;
  /** A feature's id without `capabilities/`, `unserved` or `none`. */
  mark: string | null;
  run: RouteName | null;
}

export function readAddress(pathname: string, search: string): Address {
  const path = decodeURIComponent(pathname)
    .replace(/^\/map/, "")
    .replace(/^\/+|\/+$/g, "");
  const query = new URLSearchParams(search);
  const former = path === "" && !query.has("at") && query.get("tree") === REPOSITORIES;
  const id = former ? [REPOSITORIES, query.get("mark")].filter(Boolean).join("/") : path;
  const at = id === "" ? query.get("at") : null;
  const tree = id === "" && at === null ? TREES.find((name) => name === query.get("tree")) : null;
  const asked = query.get("run") ?? "";
  const run =
    id === "" && at === null && !tree
      ? (NOW_ROUTE[asked] ?? ROUTES.find((name) => name === asked))
      : null;
  return {
    id: id === "" ? null : id,
    at: at && atNow(at),
    tree: tree ?? null,
    mark: tree ? query.get("mark") : null,
    run: run ?? null,
  };
}

export function writeAddress(address: Partial<Address>): string {
  const { id, at, tree, mark, run } = address;
  const path = id ? `/map/${id}/` : "/map/";
  if (id) return path;
  if (at) return `${path}?at=${at.split(":").map(encodeURIComponent).join(":")}`;
  if (!tree) return run ? `${path}?run=${run}` : path;
  return `${path}?tree=${tree}${mark ? `&mark=${encodeURIComponent(mark)}` : ""}`;
}

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
