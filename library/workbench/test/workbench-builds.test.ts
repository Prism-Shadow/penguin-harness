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
 * - Given files that were not among the bytes read, then what is compiled from them is not kept.
 * - Given a server file that an upgrade replaces before the first compile, then the upgraded
 *   server compiles again; given one that is gone, then the Workbench loads and is not kept.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import { WorkbenchBuilds, type BuildsHost } from "../src/builds.js";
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
  const hostOf = (root: string): BuildsHost => ({
    assets: () => null,
    platform: () => TABLE,
    keys: [HOST, MAIN],
    web: () => ({ kind: "dir", dir: root }),
    now: () => new Date(0),
    log: () => undefined,
  });
  /** One start of a server whose compiler is `version`: what it loaded, and whether it compiled. */
  async function start(
    at: { root: string; dir: string },
    version: string,
    before?: () => unknown,
    codeFile?: string,
  ) {
    const builds = new WorkbenchBuilds({
      ...hostOf(at.root),
      compiler: () => version,
      ...(codeFile === undefined ? {} : { codeFile }),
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

  it("is not kept when a file came from the disk instead of the bytes read", async () => {
    const at = await agent("first");
    const read = (await readFolderSource(at.dir, "desk"))!;
    await fs.writeFile(path.join(at.dir, "index.ts"), index("second"));
    const builds = new WorkbenchBuilds(hostOf(at.root));
    await expect(builds.build(at.root, read.folder, [], [], false)).rejects.toThrow("no index.ts");

    // Creating a link takes a privilege on Windows.
    if (process.platform === "win32") return;
    // A link is no source: it is compiled from disk each time.
    await fs.rename(path.join(at.dir, "index.ts"), path.join(at.root, "away.ts"));
    await fs.symlink(path.join(at.root, "away.ts"), path.join(at.dir, "index.ts"));
    expect(await start(at, "5.9")).toMatchObject({ said: "second", compiled: true });
    expect(await start(at, "5.9")).toMatchObject({ said: "second", compiled: true });
  });

  it("goes by the code this server started with, not by the file that replaced it", async () => {
    const at = await agent("upgrade");
    const codeFile = path.join(at.root, "server.js");
    await fs.writeFile(codeFile, "v1");
    const old = new WorkbenchBuilds({ ...hostOf(at.root), compiler: () => "5.9", codeFile });
    await new Promise((done) => setTimeout(done, 200));
    await fs.writeFile(codeFile, "v2");
    const read = (await readFolderSource(at.dir, "desk"))!;
    const made = await old.build(at.root, read.folder, read.source, [], false);
    await made.load();
    await made.commit();

    const upgraded = path.join(at.root, "upgraded.js");
    await fs.writeFile(upgraded, "v2");
    expect(await start(at, "5.9", undefined, upgraded)).toMatchObject({ compiled: true });
    expect(await start(at, "5.9", undefined, upgraded)).toMatchObject({ compiled: false });

    const gone = path.join(at.root, "gone.js");
    expect(await start(at, "5.9", undefined, gone)).toMatchObject({ said: "upgrade" });
    expect(await start(at, "5.9", undefined, gone)).toMatchObject({ compiled: true });
  });
});
