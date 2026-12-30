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

export function splitAtlas(atlas: Atlas): AtlasChunks {
  const { commit, date, version, legends, reach, checklist, measurement } = atlas;
  const { nodes, edges, footprints, repositories } = atlas;
  const principles = Object.entries(footprints).map(([id, { principle }]) => [
    id,
    principle ? { principle } : {},
  ]);
  return {
    world: {
      commit,
      date,
      version,
      legends,
      reach,
      checklist,
      ...(measurement && { measurement }),
      footprints: Object.fromEntries(principles),
      nodes: worldNodes(nodes).map(summary),
      ...(repositories && {
        repositories: {
          accepts: Object.fromEntries(repositories.guides.map(({ id, accepts }) => [id, accepts])),
          relations: repositories.relations,
        },
      }),
    },
    index: { edges, footprints, nodes: nodes.map(summary) },
    regions: Object.fromEntries(
      REGION_IDS.map((region) => [region, nodes.filter((node) => regionOf(node.id) === region)]),
    ) as Record<RegionId, MapNode[]>,
  };
}
