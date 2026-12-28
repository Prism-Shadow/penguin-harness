/**
 * The map's addresses. The address is the state: a link, Back and a reload all restore it.
 *
 *   /map/                                   nothing chosen
 *   /map/<id>/                              a place
 *   /map/?at=<part>:<own id>                something only a part of the page draws: a job
 *   /map/repositories/<name>/               a repository, chosen in the diagram of them
 *   /map/?tree=<name>&mark=<what>           one of the lists, and what is marked or open in it
 */
/** The lists: what the product is made of, and the tables of what to know about it. */
export const TREES = ["features", "code", "cli", "data", "skills"] as const;
export const TABLES = ["defaults", "versions", "docs"] as const;
export type TreeName = (typeof TREES)[number];
export type TableName = (typeof TABLES)[number];
export type ListName = TreeName | TableName;

/** Where the repositories are among the places. They were one of the lists once: `?tree=` this. */
export const REPOSITORIES = "repositories";

/** Marks what is made for no feature, where `mark` would name one. */
export const UNSERVED = "unserved";
/** The features with every one closed, where `mark` would name the open one. */
export const CLOSED = "none";

export interface Address {
  id: string | null;
  at: string | null;
  tree: ListName | null;
  /** A feature's id without `capabilities/`, `unserved` or `none`; in a tree only. */
  mark: string | null;
}

export const isTree = (name: ListName | null): name is TreeName =>
  TREES.some((tree) => tree === name);

export function readAddress(pathname: string, search: string): Address {
  const path = decodeURIComponent(pathname)
    .replace(/^\/map/, "")
    .replace(/^\/+|\/+$/g, "");
  const query = new URLSearchParams(search);
  const former = path === "" && !query.has("at") && query.get("tree") === REPOSITORIES;
  const id = former ? [REPOSITORIES, query.get("mark")].filter(Boolean).join("/") : path;
  const at = id === "" ? query.get("at") : null;
  const asked = id === "" && at === null ? query.get("tree") : null;
  const tree = [...TREES, ...TABLES].find((name) => name === asked) ?? null;
  return { id: id === "" ? null : id, at, tree, mark: isTree(tree) ? query.get("mark") : null };
}

export function writeAddress({ id, at, tree, mark }: Partial<Address>): string {
  if (id) return `/map/${id}/`;
  if (at) return `/map/?at=${at.split(":").map(encodeURIComponent).join(":")}`;
  if (!tree) return "/map/";
  return `/map/?tree=${tree}${mark && isTree(tree) ? `&mark=${encodeURIComponent(mark)}` : ""}`;
}

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
