import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { extractAll } from "../../references/src/extract/index";
import type { ExtractedData } from "../../references/src/types";
import { buildAtlas, loadContent, ownerOf } from "../src/atlas";
import type { AtlasResult } from "../src/atlas";
import { worldOf } from "../src/world";
import { readShipped } from "../src/shipped";
import { walk } from "../src/trees";
import type { TreeEntry } from "../src/types";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../../..");

/**
 * The growth check: it fails when the repository gains something nobody has put on the map, when
 * the map points at something that is gone, and when a count passes its limit. Each line of the
 * failure says what to do about it.
 */
describe("the Harness Map of this repository", () => {
  let map: AtlasResult;
  // Read once for every test here: type-checking the whole repository takes most of a minute.
  let data: ExtractedData;
  beforeAll(async () => {
    data = extractAll(REPO);
    map = buildAtlas(REPO, await loadContent(path.join(HERE, "../content")), data);
  }, 120_000);

  it("points only at things that exist", () => {
    expect(map.errors).toEqual([]);
  });

  it("places every library, package, plugin, command and titled page, within the limits", () => {
    expect(map.omissions).toEqual([]);
  });

  it("leads from a source file back to a place", () => {
    const id = ownerOf(map.owners, "library/session/src/index.ts");
    expect(map.atlas.nodes.map((node) => node.id)).toContain(id);
  });

  it("wires capabilities to entries of the trees, once on each branch", () => {
    const { nodes, trees, wires } = map.atlas;
    const capabilities = nodes.filter((node) => node.kind === "capability").map((node) => node.id);
    const visit = (entries: readonly TreeEntry[], above: readonly string[]): void => {
      for (const entry of entries) {
        const own = wires.filter((wire) => wire.entry === entry.id).map((wire) => wire.feature);
        expect(own.filter((feature) => above.includes(feature) || entry.base)).toEqual([]);
        visit(entry.children ?? [], [...above, ...own]);
      }
    };
    for (const tree of trees) visit(tree.entries, []);
    const entries = trees.flatMap((tree) => [...walk(tree.entries)].map((entry) => entry.id));
    expect(new Set(entries).size).toBe(entries.length);
    expect(wires.filter(({ entry }) => !entries.includes(entry))).toEqual([]);
    expect(wires.filter(({ feature }) => !capabilities.includes(feature))).toEqual([]);
  });

  it("divides every line of source among the capabilities and what they share", () => {
    const { footprints, lines, nodes } = map.atlas;
    const sum = (numbers: number[]) => numbers.reduce((all, number) => all + number, 0);
    const owned = Object.values(footprints).map((footprint) => footprint.lines);
    expect(sum(owned) + lines.shared).toBe(lines.all);
    expect(lines.all).toBe(sum(nodes.map((node) => node.size ?? 0)));
  });

  it("keeps the first screen small", () => {
    const world = worldOf(map.atlas);
    expect(gzipSync(JSON.stringify(world)).length).toBeLessThan(30_000);
  });

  it("lists as official plugins all that the build puts into an installation", async () => {
    const script = (name: string) => import(pathToFileURL(path.join(REPO, "scripts", name)).href);
    const { pluginPackages } = await script("build-plugins.mjs");
    const { externalPins } = await script("lib/external-plugins.mjs");
    const { readPnpmLock } = await script("lib/locked-prefix.mjs");
    const { offlineCandidates } = await script("lib/offline-archives.mjs");
    const server = JSON.parse(
      fs.readFileSync(path.join(REPO, "packages/server/package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    const prefix: { name: string }[] = await pluginPackages(REPO);
    const archives: { name: string }[] = await offlineCandidates({
      pluginsSrc: path.join(REPO, "plugins"),
      indexFile: path.join(REPO, "library/plugin/src/builtin-index.json"),
      shipped: new Set(prefix.map(({ name }) => name)),
    });
    const pins: { name: string }[] = externalPins(REPO, readPnpmLock(REPO));
    const built = [...prefix, ...archives, ...pins]
      .map(({ name }) => name)
      .concat(Object.keys(server.dependencies))
      .filter((name) => name.startsWith("@penguinharness/"))
      .map((name) => name.slice("@penguinharness/".length));

    const { shipped, errors, omissions } = readShipped(REPO, data);
    expect([...errors, ...omissions]).toEqual([]);
    const listed = Object.values(shipped).flatMap((items) => items.map(({ id }) => id));
    expect(listed).toEqual(expect.arrayContaining(built));
    // An app of the system Agent, and installed on the default Agent.
    expect(listed.filter((id, at) => listed.indexOf(id) !== at)).toEqual(["task-manager"]);
  });
});
