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
  const { more: _more, facts: _facts, code: _code, links: _links, ...rest } = node;
  return rest;
}

/** The map draws a place that holds no others as a card, with where it is in the code. */
function indexed(nodes: readonly MapNode[]): NodeSummary[] {
  const holders = new Set(nodes.filter((node) => node.weight !== 3).map((node) => node.parent));
  return nodes.map((node) =>
    node.code && node.weight !== 3 && !holders.has(node.id)
      ? { ...summary(node), code: node.code.map(({ path, role }) => ({ path, role })) }
      : summary(node),
  );
}

/** On the world level: a region, or a node of weight 1 whose whole chain of parents is. */
export function worldNodes(nodes: readonly MapNode[]): MapNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const onWorld = (node: MapNode | undefined): boolean =>
    node !== undefined &&
    (node.parent === null || (node.weight === 1 && onWorld(byId.get(node.parent))));
  return nodes.filter(onWorld);
}

export function splitAtlas(atlas: Atlas): AtlasChunks {
  const { commit, date, version, budgets, nodes, edges, journeys } = atlas;
  return {
    world: { commit, date, version, budgets, nodes: worldNodes(nodes).map(summary) },
    index: { nodes: indexed(nodes), edges, journeys },
    regions: Object.fromEntries(
      REGION_IDS.map((region) => [region, nodes.filter((node) => regionOf(node.id) === region)]),
    ) as Record<RegionId, MapNode[]>,
  };
}
