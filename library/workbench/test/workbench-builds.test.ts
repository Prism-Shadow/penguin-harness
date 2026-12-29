/**
 * What the kept output of a Workbench goes by, seen through `WorkbenchBuilds` with a small
 * interface table of its own. (Its life across real starts of the server is in the server's
 * workbench-builds.test.ts.)
 *
 * - Given output made with one compiler version, when a start has another, then it is made again;
 *   the version that made it last loads it as it is.
 * - Given a platform whose interfaces changed where the check reads them, or types the Workbench
 *   was written against that changed, then the output is made again; a change elsewhere in the
 *   platform's table leaves it.
 * - Given a manifest that asks for an interface beyond the base table, then that one's declaration
 *   counts too, and the types a new Workbench is given stay those of the base table.
 * - Given two data roots, then neither knows the other's output.
 * - Given an edit after the folder was read, then the output is of the bytes that were read, and
 *   the edited folder is compiled under its own revision.
 * - Given files that were not among the bytes read, then what is compiled from them is not kept.
 * - Given output the desktop app was packed with, then the same app loads it, pages and all, and
 *   compiles nothing; given another source, page, page runtime, compiler or server, a reload asked
 *   for, or a damaged file (which the log names), then it is compiled.
 * - Given the page runtime as the installed app has it, where electron-builder has shortened every
 *   package.json, or as a push leaves it, in memory, then what the app was packed with still fits;
 *   given a package that names other declarations, then it is compiled.
 * - Given a packed app whose page draws with the component kit, then the page's own sheet and links
 *   come along, and the kit's declarations are written for whoever edits it, on the compile thread as
 *   without one; given another kit, then it is compiled.
 * - Given an update that leaves the compile thread's file as it is, then what was compiled still
 *   loads; given a thread that does not start, then what is compiled here is not kept by its name.
 * - Given an earlier packing's output, then the next one takes what is still the same.
 * - Given an Agent whose folder has types of before an update, then it loads the packed output of
 *   the same source, and compiles once its Agent changed the app.
 * - Given a server file that an upgrade replaces before the first compile, then the upgraded
 *   server compiles again; given one that is gone, then the Workbench loads and is not kept.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { IfaceQuestion } from "@prismshadow/penguin-library-http/iface-check";
import { buildWorkbenchCompiler } from "../../../scripts/workbench-compiler.mjs";
import {
  addKit,
  webDistWithUiRuntime,
} from "../../../packages/server/test/fixtures/workbench-runtime.js";
import { WorkbenchBuilds, type BuildsHost } from "../src/builds.js";
import { createWorkbenchPlatformTable } from "../src/harness-types.js";
import { COMPILE_WORKER_FILE } from "../src/compiler-thread.js";
import { readFolderSource } from "../src/store.js";
import { agentWith, HOST, hostFor, index, MAIN, NOTHING, TABLE } from "./builds-fixture.js";

describe("the kept output of a Workbench", { timeout: 180_000 }, () => {
  const made: string[] = [];
  let shipped = "";
  beforeAll(async () => {
    shipped = await fs.mkdtemp(path.join(os.tmpdir(), "workbench-shipped-"));
    await buildWorkbenchCompiler(shipped);
  }, 60_000);
  afterAll(() => fs.rm(shipped, { recursive: true, force: true }));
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
    const build = await builds.build(at.root, read.folder, read.source, NOTHING, false);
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

  /** A server whose table is `raw`, asked for the base interfaces and `extraKeys`. */
  async function startOn(at: { root: string; dir: string }, raw: IfaceTable, extra: string[] = []) {
    const table = createWorkbenchPlatformTable(raw, [HOST, MAIN]);
    const ask = (key: string, direction: IfaceQuestion["direction"]): IfaceQuestion => ({
      module: "Workbench",
      direction,
      alias: key,
      key,
    });
    const builds = new WorkbenchBuilds({ ...hostFor(at.root), platform: () => table.table() });
    const readme = path.join(at.dir, ".harness", "README.md");
    await fs.rm(readme, { force: true });
    const read = (await readFolderSource(at.dir, "desk"))!;
    const build = await builds.build(
      at.root,
      read.folder,
      read.source,
      {
        questions: [ask(HOST, "requires"), ask(MAIN, "provides")],
        extraKeys: extra,
        platform: table.table(extra),
      },
      false,
    );
    await build.load();
    await build.commit();
    return fs.access(readme).then(
      () => "compiled",
      () => "kept",
    );
  }

  it("is made again when an interface or the types it was checked against changed", async () => {
    const at = await agent("interfaces");
    const raw = structuredClone(TABLE);
    expect(await startOn(at, raw)).toBe("compiled");
    expect(await startOn(at, raw)).toBe("kept");
    // Nothing the Workbench can reach.
    raw.ifaces["penguin#Else"] = { name: "Else", methods: {}, slots: {} };
    expect(await startOn(at, raw)).toBe("kept");
    // In place, as the same object: one method more on the host fits, but has to be checked.
    raw.ifaces[HOST]!.methods.more = { params: [], returns: { void: true } };
    expect(await startOn(at, raw)).toBe("compiled");
    expect(await startOn(at, raw)).toBe("kept");

    const written = path.join(at.dir, ".harness", "ifaces.json");
    await fs.writeFile(written, `${await fs.readFile(written, "utf8")}\n`);
    expect(await startOn(at, raw)).toBe("compiled");
    expect(await startOn(at, raw)).toBe("kept");

    // The host has lost what the Workbench was written against: said, not loaded from before.
    delete raw.ifaces[HOST]!.methods.log;
    await expect(startOn(at, raw)).rejects.toThrow("WorkbenchHost");
  });

  it("goes by an interface its manifests ask for beyond the base table", async () => {
    const at = await agent("extra");
    const raw = structuredClone(TABLE);
    const extra = "penguin#Else";
    raw.ifaces[extra] = { name: "Else", methods: {}, slots: {} };
    expect(await startOn(at, raw, [extra])).toBe("compiled");
    expect(await startOn(at, raw, [extra])).toBe("kept");
    raw.ifaces[extra].methods.more = { params: [], returns: { void: true } };
    expect(await startOn(at, raw, [extra])).toBe("compiled");
    expect(await startOn(at, raw, [])).toBe("compiled");

    const harness = path.join(at.dir, ".harness");
    const written = JSON.parse(await fs.readFile(path.join(harness, "ifaces.json"), "utf8")) as {
      ifaces: object;
    };
    expect(Object.keys(written.ifaces).sort()).toEqual([HOST, MAIN]);
    const meta = JSON.parse(await fs.readFile(path.join(harness, "harness.json"), "utf8")) as {
      ifaces: string;
    };
    expect(meta.ifaces).toBe(
      (createWorkbenchPlatformTable(raw, [HOST, MAIN]).table() as { hash?: string }).hash,
    );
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
    await expect(builds.build(at.root, read.folder, [], NOTHING, false)).rejects.toThrow(
      "no index.ts",
    );

    // Creating a link takes a privilege on Windows.
    if (process.platform === "win32") return;
    // A link is no source: it is compiled from disk each time.
    await fs.rename(path.join(at.dir, "index.ts"), path.join(at.root, "away.ts"));
    await fs.symlink(path.join(at.root, "away.ts"), path.join(at.dir, "index.ts"));
    expect(await start(at, "5.9")).toMatchObject({ said: "second", compiled: true });
    expect(await start(at, "5.9")).toMatchObject({ said: "second", compiled: true });
  });

  /**
   * A desktop app: `packed` compiles while it is packed, into a folder beside its code; `opens`
   * loads an app on a machine it is installed on, and says whether that compiled.
   */
  async function desktop() {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "workbench-desktop-"));
    made.push(home);
    const codeFile = path.join(home, "server.js");
    await fs.writeFile(codeFile, "v1");
    const dir = path.join(home, "workbench-builds");
    const web = { kind: "dir" as const, dir: await webDistWithUiRuntime(home) };
    const log: string[] = [];
    /** For each build, whether hints about its page are still to be looked for. */
    const asks: boolean[] = [];
    async function opens(
      at: { root: string; dir: string },
      over: Partial<BuildsHost> = {},
      fresh = false,
    ) {
      const builds = new WorkbenchBuilds(
        hostFor(at.root, {
          compiler: () => "5.9",
          codeFile,
          web: () => web,
          log: (line) => void log.push(line),
          ...over,
        }),
      );
      const { calls } = vi.spyOn(
        builds as unknown as { compile(): Promise<unknown> },
        "compile",
      ).mock;
      const read = (await readFolderSource(at.dir, "desk"))!;
      const build = await builds.build(at.root, read.folder, read.source, NOTHING, fresh);
      asks.push(build.hints !== undefined);
      const { said } = (await build.load()) as { said: string };
      await build.commit();
      return { said, compiled: calls.length > 0, revision: read.folder.revision };
    }
    return {
      dir,
      web,
      log,
      asks,
      codeFile,
      opens,
      packed: (at: { root: string; dir: string }) => opens(at, { packing: { into: dir } }),
    };
  }
  /** An app with a page in TSX. */
  async function withPage(text: string, label = "Save") {
    const at = await agent(text);
    await fs.mkdir(path.join(at.dir, "ui"));
    await fs.writeFile(path.join(at.dir, "ui", "index.html"), "<div id=root></div>");
    await fs.writeFile(
      path.join(at.dir, "ui", "app.tsx"),
      `export const label: string = ${JSON.stringify(label)};\n`,
    );
    return at;
  }

  it("comes with the desktop app for the apps it was packed with, pages and all", async () => {
    const [packing, installed] = [await withPage("packed"), await withPage("packed")];
    const app = await desktop();
    expect(await app.packed(packing)).toMatchObject({ compiled: true });
    const { revision, ...first } = await app.opens(installed);
    expect(first).toEqual({ said: "packed", compiled: false });
    const page = (at: { dir: string }) =>
      fs.readFile(path.join(at.dir, ".build", revision, "ui", "app.js"), "utf8");
    expect(await page(installed)).toBe(await page(packing));
    // Whoever edits the page finds the declarations a compile would have left.
    const types = ".harness/ui/node_modules/@types/react/index.d.ts";
    expect(await fs.readFile(path.join(installed.dir, types), "utf8")).toBe(
      await fs.readFile(path.join(packing.dir, types), "utf8"),
    );
    // Kept as its own from then on.
    await fs.rm(app.dir, { recursive: true });
    expect(await app.opens(installed)).toMatchObject({ said: "packed", compiled: false });
    expect(app.log).toEqual([]);
  });

  it("comes with what a page that draws with the kit needs, its declarations too", async () => {
    const kitPage = async () => {
      const at = await withPage("kit");
      await fs.writeFile(
        path.join(at.dir, "ui", "app.tsx"),
        `import { Card } from "@prismshadow/penguin-kit";
export const card = <Card title="Orders" className="w-1/2 sm:w-full" />;
`,
      );
      return at;
    };
    const [packing, here, onThread, plain, later] = [
      await kitPage(),
      await kitPage(),
      await kitPage(),
      await withPage("plain"),
      await kitPage(),
    ];
    const app = await desktop();
    await addKit(app.web.dir);
    await app.packed(packing);
    await app.packed(plain);
    const written = (at: { dir: string }, revision: string) => {
      const dir = path.join(at.dir, ".build", revision, "ui");
      const names = ["app.js", "__page__.json", "__page__.css"];
      return Promise.all(names.map((name) => fs.readFile(path.join(dir, name), "utf8")));
    };
    const kit = ".harness/ui/node_modules/@prismshadow/penguin-kit/index.d.ts";
    const has = (at: { dir: string }, file: string) =>
      fs.access(path.join(at.dir, file)).then(
        () => true,
        () => false,
      );

    const { revision, ...first } = await app.opens(here);
    expect(first).toEqual({ said: "kit", compiled: false });
    expect(await written(here, revision)).toEqual(await written(packing, revision));
    expect(await has(here, kit)).toBe(true);

    // Hints are for who writes the page: an app as it was packed has none looked for, now or later.
    await app.opens(here);
    await app.opens(packing);
    expect(app.asks).toEqual([true, false, false, false, true]);

    const thread = () => path.join(shipped, COMPILE_WORKER_FILE);
    const from = path.join(app.dir, "../by-thread");
    await app.opens(packing, { thread, packing: { into: from } }, true);
    expect(await app.opens(onThread, { thread, packing: { into: app.dir, from } })).toMatchObject({
      compiled: false,
    });
    await expect.poll(() => has(onThread, kit), { timeout: 60_000 }).toBe(true);
    // The thread's file lies where no package is: it brings what page classes are compiled with. A
    // failure would be told here, and the page compiled on this thread.
    expect(app.log).toEqual([]);

    // The kit's are many files, and only a page that draws with it is given them.
    const old = await withPage("plain");
    expect(await app.opens(old)).toMatchObject({ said: "plain", compiled: false });
    expect(await has(old, ".harness/ui/node_modules/@types/react/index.d.ts")).toBe(true);
    expect(await has(old, kit)).toBe(false);

    const file = path.join(app.web.dir, "workbench-runtime", "manifest.json");
    const manifest = JSON.parse(await fs.readFile(file, "utf8"));
    manifest.kit.hash = "2";
    await fs.writeFile(file, JSON.stringify(manifest));
    expect(await app.opens(later)).toMatchObject({ said: "kit", compiled: true });
  });

  it("outlives an update of the server that compiles as before", async () => {
    const [packing, installed] = [await agent("same"), await agent("same")];
    const app = await desktop();
    const thread = path.join(path.dirname(app.codeFile), "thread.mjs");
    // It does not start, so the compile is done here and says nothing of the thread's file.
    await fs.writeFile(thread, "process.exit(1);");
    expect(await app.opens(packing, { thread: () => thread })).toMatchObject({ compiled: true });
    expect(await app.opens(packing, { thread: () => thread })).toMatchObject({ compiled: true });

    const worker = path.join(shipped, COMPILE_WORKER_FILE);
    await app.opens(installed, { thread: () => worker });
    const updated = path.join(path.dirname(app.codeFile), "updated.js");
    await fs.writeFile(updated, "v2");
    const next = { thread: () => worker, codeFile: updated };
    expect(await app.opens(installed, next)).toMatchObject({ compiled: false });
    const other = path.join(shipped, "other.mjs");
    await fs.writeFile(other, `${await fs.readFile(worker, "utf8")}\n// v2\n`);
    expect(await app.opens(installed, { ...next, thread: () => other })).toMatchObject({
      compiled: true,
    });
  });

  it("is taken from an earlier packing where it is still the same", async () => {
    const [first, same, changed] = [await agent("one"), await agent("one"), await agent("two")];
    const app = await desktop();
    const [old, into] = [path.join(app.dir, "../old"), path.join(app.dir, "../new")];
    await app.opens(first, { packing: { into: old } });
    const packing = { into, from: old };
    expect(await app.opens(same, { packing })).toMatchObject({ said: "one", compiled: false });
    expect(await fs.readdir(into)).toEqual(await fs.readdir(old));
    expect(await app.opens(changed, { packing })).toMatchObject({ said: "two", compiled: true });
    expect(await fs.readdir(into)).toHaveLength(2);
  });

  it("is compiled when the app is not the packed one: its code or its page changed", async () => {
    const [packing, code, page] = [
      await withPage("as packed"),
      await withPage("as packed"),
      await withPage("as packed"),
    ];
    const app = await desktop();
    await app.packed(packing);
    await fs.writeFile(path.join(code.dir, "index.ts"), index("changed"));
    expect(await app.opens(code)).toMatchObject({ said: "changed", compiled: true });
    await fs.writeFile(path.join(page.dir, "ui", "app.tsx"), 'export const label = "Send";\n');
    const { revision, compiled } = await app.opens(page);
    expect(compiled).toBe(true);
    const js = path.join(page.dir, ".build", revision, "ui", "app.js");
    expect(await fs.readFile(js, "utf8")).toContain("Send");
  });

  it("is compiled with another page runtime, compiler or server, and on request", async () => {
    const apps = await Promise.all([1, 2, 3, 4, 5].map(() => withPage("other")));
    const app = await desktop();
    await app.packed(apps[0]!);
    expect(await app.opens(apps[1]!, { compiler: () => "6.0" })).toMatchObject({ compiled: true });
    expect(await app.opens(apps[2]!, {}, true)).toMatchObject({ compiled: true });
    const types = (await fs.readdir(app.web.dir, { recursive: true })).find((f) =>
      f.endsWith(".d.ts"),
    )!;
    await fs.appendFile(path.join(app.web.dir, types), "\n// newer\n");
    expect(await app.opens(apps[3]!)).toMatchObject({ said: "other", compiled: true });
    const updated = path.join(path.dirname(app.codeFile), "updated.js");
    await fs.writeFile(updated, "v2");
    expect(await app.opens(apps[4]!, { codeFile: updated })).toMatchObject({ compiled: true });
  });

  it("fits the page runtime of the installed app, and one that was pushed into memory", async () => {
    const apps = await Promise.all([1, 2, 3, 4].map(() => withPage("installed")));
    const app = await desktop();
    const types = path.join(app.web.dir, "workbench-runtime", "types", "node_modules");
    const file = path.join(types, "@types", "react", "package.json");
    const said = JSON.parse(await fs.readFile(file, "utf8")) as object;
    const more = { scripts: { build: "tsc" }, keywords: ["react"], ...said };
    await fs.writeFile(file, JSON.stringify(more, null, 2) + "\n");
    expect(await app.packed(apps[0]!)).toMatchObject({ compiled: true });

    await fs.writeFile(file, JSON.stringify(said, null, 2));
    expect(await app.opens(apps[1]!)).toMatchObject({ said: "installed", compiled: false });

    const files = new Map<string, Buffer>();
    for (const entry of await fs.readdir(app.web.dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const at = path.join(entry.parentPath, entry.name);
      files.set(path.relative(app.web.dir, at).split(path.sep).join("/"), await fs.readFile(at));
    }
    const pushed = { web: () => ({ kind: "mem" as const, files }) };
    expect(await app.opens(apps[2]!, pushed)).toMatchObject({ compiled: false });

    await fs.writeFile(file, JSON.stringify({ ...said, types: "./other.d.ts" }));
    await fs.writeFile(
      path.join(path.dirname(file), "other.d.ts"),
      'export * from "./index.js";\n',
    );
    expect(await app.opens(apps[3]!)).toMatchObject({ compiled: true });
  });

  it("is compiled when the packed file is damaged, and the log says so", async () => {
    const [packing, flipped, cut] = [
      await withPage("whole"),
      await withPage("whole"),
      await withPage("whole"),
    ];
    const app = await desktop();
    await app.packed(packing);
    const [name] = await fs.readdir(app.dir);
    const file = path.join(app.dir, name!);
    const text = await fs.readFile(file, "utf8");
    // Still JSON, and still code that would run.
    await fs.writeFile(file, text.replaceAll("whole", "whale"));
    expect(await app.opens(flipped)).toMatchObject({ said: "whole", compiled: true });
    await fs.writeFile(file, text.slice(0, 100));
    expect(await app.opens(cut)).toMatchObject({ said: "whole", compiled: true });
    expect(app.log).toHaveLength(2);
    expect(app.log[0]).toContain("is damaged");
  });

  it("serves an Agent with types of before an update, but not one that changed the app", async () => {
    const [packing, old] = [await agent("types"), await agent("types")];
    const app = await desktop();
    await app.opens(old);
    const types = path.join(old.dir, ".harness", "plugin.d.ts");
    await fs.appendFile(types, "// earlier\n");
    // What is checked against older types is not what an app is packed with.
    await fs.rm(path.join(old.root, "workbench-builds"), { recursive: true });
    expect(await app.packed(old)).toMatchObject({ compiled: true });
    await expect(fs.access(app.dir)).rejects.toThrow();

    await app.packed(packing);
    await fs.rm(path.join(old.root, "workbench-builds"), { recursive: true });
    expect(await app.opens(old)).toMatchObject({ said: "types", compiled: false });
    expect(await app.opens(old)).toMatchObject({ said: "types", compiled: false });
    expect(await fs.readFile(types, "utf8")).toContain("// earlier");
    await fs.writeFile(path.join(old.dir, "index.ts"), index("mine"));
    expect(await app.opens(old)).toMatchObject({ said: "mine", compiled: true });
  });

  it("goes by the code this server started with, not by the file that replaced it", async () => {
    const at = await agent("upgrade");
    const codeFile = path.join(at.root, "server.js");
    await fs.writeFile(codeFile, "v1");
    const old = new WorkbenchBuilds(hostFor(at.root, { compiler: () => "5.9", codeFile }));
    await new Promise((done) => setTimeout(done, 200));
    await fs.writeFile(codeFile, "v2");
    const read = (await readFolderSource(at.dir, "desk"))!;
    const made = await old.build(at.root, read.folder, read.source, NOTHING, false);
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
