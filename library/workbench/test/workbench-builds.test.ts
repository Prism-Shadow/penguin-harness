/**
 * What the kept output of a Workbench goes by, seen through `WorkbenchBuilds` with a small
 * interface table of its own. (Its life across real starts of the server is in the server's
 * workbench-builds.test.ts.)
 *
 * - Given output made with one compiler version, when a start has another, then it is made again;
 *   the version that made it last loads it as it is.
 * - Given two data roots, then neither knows the other's output.
 * - Given an edit after the folder was read, then the output is of the bytes that were read, and
 *   the edited folder is compiled under its own revision.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import { WorkbenchBuilds } from "../src/builds.js";
import { readFolderSource } from "../src/store.js";

const HOST = "@prismshadow/penguin-server#WorkbenchHost";
const MAIN = "@prismshadow/penguin-server#WorkbenchMain";
const any = { data: "unknown" } as const;
const TABLE = {
  ifaces: {
    [HOST]: { name: "WorkbenchHost", methods: { log: { params: [any], returns: { void: true } } } },
    [MAIN]: {
      name: "WorkbenchMain",
      methods: { handle: { params: [any], returns: { promise: any } } },
    },
  },
  types: {},
} as unknown as IfaceTable;

const index = (text: string) => `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
export const said = ${JSON.stringify(text)};
export default {
  modules: { Workbench: { create: () => ({ api: { main: { handle: async () => null } } }) } },
} satisfies WorkbenchPackage;
`;

describe("the kept output of a Workbench", { timeout: 60_000 }, () => {
  const made: string[] = [];
  afterEach(async () => {
    for (const dir of made.splice(0)) await fs.rm(dir, { recursive: true, force: true });
  });

  async function agent(text: string) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "workbench-builds-"));
    made.push(root);
    const dir = path.join(root, "agent_state", "workbenches", "desk");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "package.json"), '{ "name": "desk", "type": "module" }');
    await fs.writeFile(path.join(dir, "index.ts"), index(text));
    return { root, dir };
  }
  /** One start of a server whose compiler is `version`: what it loaded, and whether it compiled. */
  async function start(at: { root: string; dir: string }, version: string, before?: () => unknown) {
    const builds = new WorkbenchBuilds({
      assets: () => null,
      platform: () => TABLE,
      keys: [HOST, MAIN],
      web: () => ({ kind: "dir", dir: at.root }),
      now: () => new Date(0),
      log: () => undefined,
      compiler: () => version,
    });
    // A compile puts the harness's README back; a load of kept output leaves the folder alone.
    const readme = path.join(at.dir, ".harness", "README.md");
    await fs.rm(readme, { force: true });
    const read = (await readFolderSource(at.dir, "desk"))!;
    await before?.();
    const build = await builds.build(at.root, read.folder, read.source, [], false);
    const { said } = (await build.load()) as { said: string };
    await build.commit();
    const compiled = await fs.access(readme).then(
      () => true,
      () => false,
    );
    return { said, compiled, revision: read.folder.revision };
  }

  it("is made again by another compiler version, and loaded by the one that made it", async () => {
    const at = await agent("versions");
    expect(await start(at, "5.8")).toMatchObject({ compiled: true });
    expect(await start(at, "5.8")).toMatchObject({ compiled: false, said: "versions" });
    expect(await start(at, "5.9")).toMatchObject({ compiled: true });
    expect(await start(at, "5.9")).toMatchObject({ compiled: false });
    expect(await start(at, "5.8")).toMatchObject({ compiled: true });
  });

  it("belongs to its data root", async () => {
    const [one, two] = [await agent("roots"), await agent("roots")];
    expect(await start(one, "5.9")).toMatchObject({ compiled: true });
    expect(await start(two, "5.9")).toMatchObject({ compiled: true });
    await fs.rm(path.join(one.root, "workbench-builds"), { recursive: true });
    expect(await start(two, "5.9")).toMatchObject({ compiled: false });
  });

  it("is of the bytes its revision was taken from, not of an edit made meanwhile", async () => {
    const at = await agent("as read");
    const first = await start(at, "5.9", () =>
      fs.writeFile(path.join(at.dir, "index.ts"), index("edited")),
    );
    expect(first.said).toBe("as read");
    const second = await start(at, "5.9");
    expect(second).toMatchObject({ said: "edited", compiled: true });
    expect(second.revision).not.toBe(first.revision);
  });
});
