/** Cuts an atlas into what the page loads: the world at once, then the index, then a region. */
import { REGION_IDS } from "./types";
import type {
  Atlas,
  AtlasIndex,
  AtlasWorld,
  Footprint,
  FootprintSummary,
  MapNode,
  NodeSummary,
  RegionId,
} from "./types";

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

function counted({ documents, ...rest }: Footprint): FootprintSummary {
  const { person, agent, developer } = documents;
  return {
    ...rest,
    documents: { person: person.length, agent: agent.length, developer: developer.length },
  };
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
  // The worked examples are for the tests that walk them: the page does not show them.
  const { nodes, edges, journeys: _, guide, repositories, footprints, ...world } = atlas;
  const each = <T>(of: (footprint: Footprint) => T): Record<string, T> =>
    Object.fromEntries(Object.entries(footprints).map(([id, footprint]) => [id, of(footprint)]));
  return {
    world: { ...world, footprints: each(counted), nodes: worldNodes(nodes).map(summary) },
    index: {
      edges,
      guide,
      repositories,
      documents: each(({ documents }) => documents),
      nodes: nodes.map(summary),
    },
    regions: Object.fromEntries(
      REGION_IDS.map((region) => [region, nodes.filter((node) => regionOf(node.id) === region)]),
    ) as Record<RegionId, MapNode[]>,
  };
}
