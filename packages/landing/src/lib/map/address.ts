/**
 * The map's addresses. The address is the state: a link, Back and a reload all restore it.
 *
 *   /map/                                   nothing chosen
 *   /map/<id>/                              a place
 *   /map/?at=<part>:<own id>                something only a part of the page draws: a job
 *   /map/repositories/<name>/               a repository, chosen in the diagram of them
 *   /map/?view=<name>                       one of the pictures of the world map
 *   /map/?mark=<component>                  the picture of the code, with the component's part lit
 *   /map/?tree=<name>&mark=<what>           one of the lists, and what is marked in it
 *   /map/?tree=features&mark=<component>    the table of the components, and its open row
 */
/** The lists: what the product is made of, and the tables of what to know about it. */
export const TREES = ["code", "cli", "data", "skills"] as const;
export const TABLES = ["defaults", "versions"] as const;
/** The table of the components, the first of the lists. */
export const COMPONENTS = "features";
/** The pictures of the world map: the product, its code, its repositories. */
export const VIEWS = ["features", "architecture", "repositories"] as const;
export type ViewName = (typeof VIEWS)[number];
export type TreeName = (typeof TREES)[number];
export type TableName = (typeof TABLES)[number];
export type ListName = typeof COMPONENTS | TreeName | TableName;

/** Where the repositories are among the places. They were one of the lists once: `?tree=` this. */
export const REPOSITORIES = "repositories";

/** Marks what is made for no feature, where `mark` would name one. */
export const UNSERVED = "unserved";

export interface Address {
  id: string | null;
  at: string | null;
  tree: ListName | null;
  /** A component's id without `capabilities/`, or `unserved` in a tree. */
  mark: string | null;
  view: ViewName | null;
}

export const isTree = (name: Address["tree"]): name is TreeName =>
  TREES.some((tree) => tree === name);
const LISTED = [COMPONENTS, ...TREES, ...TABLES] as const;
const takesMark = (name: Address["tree"]) => name === COMPONENTS || isTree(name);

export function readAddress(pathname: string, search: string): Address {
  const path = decodeURIComponent(pathname)
    .replace(/^\/map/, "")
    .replace(/^\/+|\/+$/g, "");
  const query = new URLSearchParams(search);
  const former = path === "" && !query.has("at") && query.get("tree") === REPOSITORIES;
  const id = former ? [REPOSITORIES, query.get("mark")].filter(Boolean).join("/") : path;
  const at = id === "" ? query.get("at") : null;
  const asked = id === "" && at === null ? query.get("tree") : null;
  const tree = LISTED.find((name) => name === asked) ?? null;
  const marked = takesMark(tree) ? query.get("mark") : null;
  const inPicture = (): ViewName | null => {
    if (id !== "") return id.split("/")[0] === REPOSITORIES ? REPOSITORIES : null;
    // A component that is marked, and nothing to mark it in: it is the picture of the code.
    if ([...query.keys()].join() === "mark") return "architecture";
    return VIEWS.find((name) => name === query.get("view")) ?? null;
  };
  return {
    id: id === "" ? null : id,
    at,
    tree,
    mark: marked,
    view: inPicture(),
  };
}

export function writeAddress({ id, at, tree, mark, view }: Partial<Address>): string {
  if (id) return `/map/${id}/`;
  if (at) return `/map/?at=${at.split(":").map(encodeURIComponent).join(":")}`;
  if (!tree) return view ? `/map/?view=${view}` : "/map/";
  return `/map/?tree=${tree}${mark && takesMark(tree) ? `&mark=${encodeURIComponent(mark)}` : ""}`;
}

/** A page of this site as a plain link's target: `path` from the site's root, wherever that is. */
export const siteHref = (path: string): string => import.meta.env.BASE_URL + path.slice(1);
