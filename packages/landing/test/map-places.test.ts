/**
 * The Harness Map's page against the repository's own atlas: what the page names exists, every
 * feature has something made for it, and every address marks something the reader can see.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { buildAtlas, loadContent } from "../../docs/map/src/atlas";
import type { Atlas, NodeSummary } from "../../docs/map/src/types";
import { DOC_KINDS, VERSION_RULE, VERSIONS } from "../src/lib/map/know";
import { MAP_ITEMS } from "../src/lib/map/items";
import { RELEASE_RUNS } from "../src/lib/map/release";
import { arrange, featureGroups, Wiring } from "../src/lib/map/wiring";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));

describe("the page of the Harness Map", () => {
  let atlas: Atlas;
  let nodes: ReadonlyMap<string, NodeSummary>;
  let features: string[];
  let wiring: Wiring;
  beforeAll(async () => {
    const content = await loadContent(path.join(REPO, "packages/docs/map/content"));
    atlas = buildAtlas(REPO, content).atlas;
    nodes = new Map(atlas.nodes.map((node) => [node.id, node]));
    features = featureGroups(nodes.values()).flatMap((group) => group.features.map(({ id }) => id));
    wiring = new Wiring(arrange(atlas.trees, atlas.wires, features), atlas.wires);
  }, 120_000);

  /** The place itself or the nearest one above it that a tree or the features show. */
  const shown = (id: string): string | null => {
    for (let at: string | null = id; at !== null; at = nodes.get(at)?.parent ?? null)
      if (features.includes(at) || wiring.entries.has(at)) return at;
    return null;
  };

  it("names only places that exist, in every part", () => {
    const named = [
      ...Object.values(MAP_ITEMS).flatMap(({ places }) => places ?? []),
      ...RELEASE_RUNS.flatMap(({ steps }) => steps.flat()).filter((id) => !(id in MAP_ITEMS)),
      ...VERSIONS.map(({ id }) => id),
      ...DOC_KINDS.map(({ id }) => id),
      VERSION_RULE,
      ...(atlas.repositories?.groups.flatMap(({ repositories }) => repositories) ?? []),
      ...atlas.guide.flatMap(({ skills }) => skills.flatMap(({ id }) => id ?? [])),
    ];
    expect([...new Set(named)].filter((id) => !nodes.has(id))).toEqual([]);
  });

  it("joins every feature with an entry made for it", () => {
    expect(features.length).toBeGreaterThan(0);
    expect(features.filter((id) => wiring.entriesOf(id).length === 0)).toEqual([]);
  });

  it("marks a feature or an entry for every command, library, plugin, Skill and ability", () => {
    const kinds = ["capability", "command", "library", "package", "plugin", "skill"];
    const lost = [...nodes.values()].filter(
      ({ id, kind, status }) => kinds.includes(kind) && status !== "planned" && shown(id) === null,
    );
    expect(lost.map(({ id }) => id)).toEqual([]);
  });

  it("marks something for every step of every example", () => {
    const steps = atlas.journeys.flatMap(({ id, steps: all }) =>
      all.map(({ node }) => ({ step: `${id}: ${node}`, at: shown(node) })),
    );
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.filter(({ at }) => at === null).map(({ step }) => step)).toEqual([]);
  });

  it("gives a feature the same number of commands and files in the table and beside the trees", () => {
    for (const id of features) {
      const { commands, data } = atlas.footprints[id]!;
      expect([wiring.countOf(id, "cli"), wiring.countOf(id, "data")], id).toEqual([
        commands.length,
        data.length,
      ]);
    }
  });
});
