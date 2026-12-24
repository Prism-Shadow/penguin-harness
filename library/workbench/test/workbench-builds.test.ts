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
 * - Given an app a plugin brought, then one Agent's build serves the others, also when they open it
 *   at the same time; given one an Agent wrote or changed, then its output is its own; given shared
 *   output that does not read or is of another compiler, or an app that does not compile, then each
 *   Agent's load finds that out; given output that lies beside the server's code, as in the packed
 *   app, then nothing is compiled; given a folder with types of before an update, then it loads
 *   what was checked against the present ones, and what it compiles itself is not shared.
 * - Given a server file that an upgrade replaces before the first compile, then the upgraded
 *   server compiles again; given one that is gone, then the Workbench loads and is not kept.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkbenchBuilds } from "../src/builds.js";
import { readFolderSource } from "../src/store.js";
import { agentWith, hostFor, index } from "./builds-fixture.js";

describe("the kept output of a Workbench", { timeout: 60_000 }, () => {
  const made: string[] = [];
  afterEach(async () => {
    for (const dir of made.splice(0)) await fs.rm(dir, { recursive: true, force: true });
  });

  const agent = (text: string) => agentWith(index(text), made);
  /** One start of a server whose compiler is `version`: what it loaded, and whether it compiled. */
  async function start(
    at: { root: string; dir: string },
    version: string,
    before?: () => unknown,
    codeFile?: string,
  ) {
    const builds = new WorkbenchBuilds(
      hostFor(at.root, {
        compiler: () => version,
        ...(codeFile === undefined ? {} : { codeFile }),
      }),
    );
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
    const builds = new WorkbenchBuilds(hostFor(at.root));
    await expect(builds.build(at.root, read.folder, [], [], false)).rejects.toThrow("no index.ts");

    // Creating a link takes a privilege on Windows.
    if (process.platform === "win32") return;
    // A link is no source: it is compiled from disk each time.
    await fs.rename(path.join(at.dir, "index.ts"), path.join(at.root, "away.ts"));
    await fs.symlink(path.join(at.root, "away.ts"), path.join(at.dir, "index.ts"));
    expect(await start(at, "5.9")).toMatchObject({ said: "second", compiled: true });
    expect(await start(at, "5.9")).toMatchObject({ said: "second", compiled: true });
  });

  /** Opens the app in `at` on a server that keeps output for every Agent in `shared`. */
  async function open(
    builds: WorkbenchBuilds,
    at: { root: string; dir: string },
    shipped = true,
    fresh = false,
  ) {
    const read = (await readFolderSource(at.dir, "desk"))!;
    const build = await builds.build(at.root, read.folder, read.source, [], fresh, shipped);
    const { said } = (await build.load()) as { said: string };
    await build.commit();
    return said;
  }
  function server(root: string, version = "5.9", codeFile?: string) {
    const shared = path.join(root, "shared");
    const builds = new WorkbenchBuilds(
      hostFor(root, {
        compiler: () => version,
        shared: () => shared,
        ...(codeFile === undefined ? {} : { codeFile }),
      }),
    );
    const compiles = vi.spyOn(builds as unknown as { compile(): Promise<unknown> }, "compile").mock;
    return { builds, shared, count: () => compiles.calls.length };
  }

  it("of a plugin's app is made once for all Agents, also when they open it together", async () => {
    const [one, two, three] = [await agent("app"), await agent("app"), await agent("app")];
    const { builds, count } = server(one.root);
    expect(await Promise.all([open(builds, one), open(builds, two)])).toEqual(["app", "app"]);
    expect(await open(builds, three)).toBe("app");
    expect(count()).toBe(1);
    // Each keeps its own copy, so nothing is asked of the shared one again.
    await fs.rm(path.join(one.root, "shared"), { recursive: true });
    expect(await open(builds, three)).toBe("app");
    expect(count()).toBe(1);
  });

  it("of an app an Agent wrote or changed is its own", async () => {
    const [one, two] = [await agent("own"), await agent("own")];
    const { builds, shared, count } = server(one.root);
    await open(builds, one, false);
    await open(builds, two, false);
    expect(count()).toBe(2);
    await expect(fs.access(shared)).rejects.toThrow();
    await open(builds, one, true, true);
    await fs.writeFile(path.join(two.dir, "index.ts"), index("changed"));
    expect(await open(builds, two)).toBe("changed");
    expect(count()).toBe(4);
  });

  it("is made again when the shared copy is cut short, or by another compiler", async () => {
    const [one, two, three] = [await agent("cut"), await agent("cut"), await agent("cut")];
    const { builds, shared, count } = server(one.root);
    await open(builds, one);
    const [code] = await fs.readdir(shared);
    const [file] = await fs.readdir(path.join(shared, code!));
    await fs.writeFile(path.join(shared, code!, file!), "{");
    expect(await open(builds, two)).toBe("cut");
    expect(count()).toBe(2);
    const other = server(one.root, "5.8");
    expect(await open(other.builds, three)).toBe("cut");
    expect(other.count()).toBe(1);
  });

  it("comes with the server for the apps it was packed with", async () => {
    const [one, two] = [await agent("packed"), await agent("packed")];
    const app = path.join(one.root, "app");
    await fs.mkdir(app);
    const codeFile = path.join(app, "server.js");
    await fs.writeFile(codeFile, "v1");
    const packing = server(one.root, "5.9", codeFile);
    await open(packing.builds, one);
    await fs.rename(packing.shared, path.join(app, "workbench-builds"));
    const installed = server(two.root, "5.9", codeFile);
    expect(await open(installed.builds, two)).toBe("packed");
    expect(installed.count()).toBe(0);
  });

  it("serves an Agent whose folder has types of before an update, and is never made of them", async () => {
    const [old, one, two] = [await agent("types"), await agent("types"), await agent("types")];
    const { builds, shared, count } = server(one.root);
    await open(builds, old);
    // As an earlier version of the server wrote them.
    const types = path.join(old.dir, ".harness", "plugin.d.ts");
    await fs.appendFile(types, "// earlier\n");
    await fs.rm(shared, { recursive: true });
    await fs.rm(path.join(old.root, "workbench-builds"), { recursive: true });
    await open(builds, old);
    expect(count()).toBe(2);
    await expect(fs.access(shared)).rejects.toThrow();

    await open(builds, one);
    expect(count()).toBe(3);
    await fs.rm(path.join(old.root, "workbench-builds"), { recursive: true });
    expect(await open(builds, old)).toBe("types");
    expect(await open(builds, old)).toBe("types");
    expect(await open(builds, two)).toBe("types");
    expect(count()).toBe(3);
    expect(await fs.readFile(types, "utf8")).toContain("// earlier");
  });

  it("of an app that does not compile fails for each Agent, and keeps nothing", async () => {
    const broken = 'export const said: number = "no";';
    const [one, two] = [await agentWith(broken, made), await agentWith(broken, made)];
    const { builds, shared } = server(one.root);
    const both = await Promise.allSettled([open(builds, one), open(builds, two)]);
    expect(both.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    await expect(fs.access(shared)).rejects.toThrow();
  });

  it("goes by the code this server started with, not by the file that replaced it", async () => {
    const at = await agent("upgrade");
    const codeFile = path.join(at.root, "server.js");
    await fs.writeFile(codeFile, "v1");
    const old = new WorkbenchBuilds(hostFor(at.root, { compiler: () => "5.9", codeFile }));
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
