/** Cuts an atlas into what the page loads: the world at once, then the index, then a region. */
import { REGION_IDS } from "./types";
import type { Atlas, AtlasIndex, AtlasWorld, MapNode, NodeSummary, RegionId } from "./types";

export interface AtlasChunks {
  world: AtlasWorld;
  index: AtlasIndex;
  /** Every node of a region in full. */
  regions: Record<RegionId, MapNode[]>;
}

export function regionOf(id: string): string {
  return id.split("/", 1)[0]!;
}

function summary(node: MapNode): NodeSummary {
  const {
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

/**
 * On the world level: a region, or a node whose whole chain of parents is and that has weight 1 or
 * stands on a tile (`short`).
 */
export function worldNodes(nodes: readonly MapNode[]): MapNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const onWorld = (node: MapNode | undefined): boolean =>
    node !== undefined &&
    (node.parent === null ||
      ((node.weight === 1 || node.short !== undefined) && onWorld(byId.get(node.parent))));
  return nodes.filter(onWorld);
}

export function splitAtlas(atlas: Atlas): AtlasChunks {
  const { commit, date, version, budgets, trees, wires, nodes, ...rest } = atlas;
  return {
    world: { commit, date, version, budgets, trees, wires, nodes: worldNodes(nodes).map(summary) },
    index: { ...rest, nodes: nodes.map(summary) },
    regions: Object.fromEntries(
      REGION_IDS.map((region) => [region, nodes.filter((node) => regionOf(node.id) === region)]),
    ) as Record<RegionId, MapNode[]>,
  };
}
