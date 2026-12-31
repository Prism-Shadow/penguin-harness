/** What the page is drawn from: the first level of the atlas. The rest is in the Markdown text. */
import type { Atlas, AtlasWorld, MapNode, NodeSummary } from "./types";

export function regionOf(id: string): string {
  return id.split("/", 1)[0]!;
}

function summary(node: MapNode): NodeSummary {
  const {
    note: _note,
    more: _more,
    caution: _caution,
    begin: _begin,
    facts: _facts,
    code: _code,
    links: _links,
    ...rest
  } = node;
  return rest;
}

/** On the world level: a region, or a node of weight 1 whose whole chain of parents is on it. */
export function worldNodes(nodes: readonly MapNode[]): MapNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const onWorld = (node: MapNode | undefined): boolean =>
    node !== undefined &&
    (node.parent === null || (node.weight === 1 && onWorld(byId.get(node.parent))));
  return nodes.filter(onWorld);
}

export function worldOf(atlas: Atlas): AtlasWorld {
  const { commit, date, version, legends, reach, checklist, downloads, measurement } = atlas;
  const { nodes, repositories, shipped } = atlas;
  return {
    commit,
    date,
    version,
    legends,
    reach,
    checklist,
    downloads,
    shipped,
    ...(measurement && { measurement }),
    nodes: worldNodes(nodes).map(summary),
    relations: repositories?.relations ?? [],
  };
}
