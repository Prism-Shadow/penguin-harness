/**
 * Editing, validation, rollback, and deletion scenarios split out of `workbenches.test.ts`
 * so Vitest schedules them on a parallel worker on CI `server-1`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import nodeFs from "node:fs";
import path from "node:path";
import git from "isomorphic-git";
import {
  agentDir,
  agentStateDir,
  runDir,
  serverAppDir,
  sharedWorkbenchDirs,
  workbenchStateDir,
  type PluginTables,
} from "@prismshadow/penguin-core";
import type { AgentsResponse, WorkbenchInfo, WorkbenchVersion } from "../src/api/types.js";
import {
  apiClient,
  createTestApp,
  gitEngineForTests,
  pageAsWritten,
  testGitEnginePlugins,
  provisionUser,
  restartTestApp,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";
import {
  HOST_KEY,
  indexSource,
  listOf,
  MAIN_KEY,
  MANIFEST,
  packageJson,
  PROJECT,
  TAB,
  writeDemo,
  writtenAgainst,
} from "./helpers/workbench-fixtures.js";

/** The engine every default test app records versions with (see helpers.ts). */
const liveEngine = await gitEngineForTests();

describe("editing a workbench", { timeout: 30_000 }, () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  /** The case's own Agent's workbenches, and the demo folder in it the case edits. */
  let base: string;
  let dir: string;
  let editors = 0;
  let agentId: string;
  let existingPlugins: PluginTables;
  const logged: string[] = [];

  beforeAll(async () => {
    const log = (line: string) => logged.push(line);
    t = await createTestApp({ durableDatabase: true, log, plugins: await testGitEnginePlugins() });
    const { cookie } = await provisionUser(t.app, "owner");
    owner = apiClient(t.app, cookie);
    const created = await owner.post("/api/projects", { projectId: PROJECT, name: "wf" });
    expect(created.status, await created.text()).toBe(201);
    existingPlugins = await t.deps.projectConfigService.getPluginTables(PROJECT);
    const tables = [existingPlugins.all, ...Object.values(existingPlugins.machines)];
    expect(tables.every((table) => !("@penguinharness/agent-state-gix" in table))).toBe(true);
    // Agents created after this cold boot inherit the existing Project's history configuration.
    t = await restartTestApp(t, { log, plugins: await testGitEnginePlugins() });
    owner = apiClient(t.app, cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });
  // A plain Agent per case, so each has a demo of its own to break. The Agents stay until the
  // app goes: a loaded workbench's folder is watched, and a watched folder can refuse removal
  // on Windows.
  beforeEach(async () => {
    editors += 1;
    agentId = `editor_${editors}`;
    const made = await owner.post(`/api/projects/${PROJECT}/agents`, { agentId });
    expect(made.status, await made.text()).toBe(201);
    base = `/api/projects/${PROJECT}/agents/${agentId}/workbenches`;
    dir = path.join(agentStateDir(t.root, PROJECT, agentId), "workbenches", "demo");
    await writeDemo(dir);
  });

  const list = () => listOf(owner, base);
  const versions = async (): Promise<WorkbenchVersion[]> =>
    ((await (await owner.get(`${base}/demo/history`)).json()) as { versions: WorkbenchVersion[] })
      .versions;

  it("keeps one loaded instance for concurrent first reads", async () => {
    const results = await Promise.all(Array.from({ length: 4 }, () => list()));
    expect(results.every(([w]) => w?.error === null)).toBe(true);
    expect(new Set(results.map(([w]) => w!.loadedAt)).size).toBe(1);
    expect((await list())[0]?.loadedAt).toBe(results[0]![0]!.loadedAt);
  });

  it("lists one workbench by id and loads that one alone", async () => {
    const other = path.join(path.dirname(dir), "other");
    await writeDemo(other);
    // Only the HTTP read is under test. A native watcher can separately build a sibling
    // when the fixture's creation events arrive during the requested compile.
    const watcher = vi.spyOn(nodeFs, "watch").mockImplementationOnce(() => {
      throw new Error("Native notifications are unavailable for this query");
    });
    let res: Response;
    try {
      res = await owner.get(`${base}?id=demo`);
    } finally {
      watcher.mockRestore();
    }
    expect(res.status).toBe(200);
    const body = (await res.json()) as { workbenches: WorkbenchInfo[]; enabled: boolean };
    expect(body.workbenches.map((w) => [w.id, w.error])).toEqual([["demo", null]]);
    expect(body.enabled).toBe(true);
    // Never compiled: a load writes its output and its status under `.build/`.
    await expect(fs.stat(path.join(other, ".build"))).rejects.toMatchObject({ code: "ENOENT" });
    const none = (await (await owner.get(`${base}?id=missing`)).json()) as {
      workbenches: WorkbenchInfo[];
    };
    expect(none.workbenches).toEqual([]);
  });

  async function reload(): Promise<WorkbenchInfo> {
    const res = await owner.post(`${base}/demo/reload`);
    expect(res.status).toBe(200);
    return ((await res.json()) as { workbench: WorkbenchInfo }).workbench;
  }

  async function reloadError(): Promise<string> {
    const workbench = await reload();
    // Whatever went wrong, the instance that loaded keeps answering, with its tabs.
    expect(workbench.tabs).toHaveLength(1);
    expect(await (await owner.get(`${base}/demo/api/`)).json()).toMatchObject({
      greeting: "hello",
    });
    return workbench.error ?? "";
  }

  it("a folder file that disappears mid-read is a change, not a failed request", async () => {
    // `walk` lists the files, then each is read: one that goes away in between (an editor's
    // scratch file, the Agent deleting one) used to reject the read and answer 500 although
    // the loaded instance was fine.
    await fs.writeFile(path.join(dir, "notes.md"), "gone in a moment");
    const [listed] = await list();
    expect(listed!.error).toBe(null);
    await fs.rm(path.join(dir, "notes.md"));
    const res = await owner.get(`${base}/demo/api/greet`);
    expect(res.status, await res.text()).toBe(200);
  });

  it(
    "commits each loaded revision once and rolls back to any of them exactly",
    { skip: liveEngine === null },
    async () => {
      const [v1] = await list();
      // The first load made the repository beside the Agent State, and put nothing inside it.
      const agent = agentDir(t.root, PROJECT, agentId);
      expect((await fs.stat(path.join(agent, "agent_state.git", "HEAD"))).isFile()).toBe(true);
      const inside = await fs.readdir(path.join(agent, "agent_state"));
      expect(inside.filter((name) => name.startsWith(".git"))).toEqual([]);
      expect((await versions()).map((v) => v.revision)).toEqual([v1!.revision]);

      await fs.writeFile(path.join(dir, "index.ts"), indexSource("bonjour"));
      await fs.writeFile(path.join(dir, "ui", "index.html"), "<h1>demo v2</h1>");
      await fs.writeFile(path.join(dir, "ui", "extra.html"), "<p>new in v2</p>");
      await fs.writeFile(path.join(dir, "state.json"), '{"count":5}');
      const v2 = await reload();
      expect(v2.revision).not.toBe(v1!.revision);
      expect(v2.uiRev).not.toBe(v1!.uiRev);
      const gitdir = path.join(agent, "agent_state.git");
      const [latest, initial] = await git.log({ fs: nodeFs, gitdir, depth: 2 });
      expect(latest!.commit.parent).toContain(initial!.oid);
      expect(latest!.commit.message).toContain("workbench demo");
      const { blob } = await git.readBlob({
        fs: nodeFs,
        gitdir,
        oid: latest!.oid,
        filepath: "workbenches/demo/ui/index.html",
      });
      expect(Buffer.from(blob).toString("utf8")).toBe("<h1>demo v2</h1>");
      expect(await t.deps.projectConfigService.getPluginTables(PROJECT)).toEqual(existingPlugins);
      expect(
        (await (await owner.get(`${base}/demo/api/`)).json()) as { greeting: string },
      ).toMatchObject({
        greeting: "bonjour",
      });
      // Loading the same files again records nothing.
      await reload();
      expect((await versions()).map((v) => v.revision)).toEqual([v2.revision, v1!.revision]);

      const back = await owner.post(`${base}/demo/rollback`, { revision: v1!.revision });
      expect(back.status).toBe(200);
      expect(((await back.json()) as { workbench: WorkbenchInfo }).workbench.revision).toBe(
        v1!.revision,
      );
      expect(pageAsWritten(await (await owner.get(`${base}/demo/ui/index.html`)).text())).toBe(
        "<h1>demo v1</h1>",
      );
      // Exactly that version: the page added since is gone, the workbench's state is not.
      await expect(fs.stat(path.join(dir, "ui", "extra.html"))).rejects.toMatchObject({
        code: "ENOENT",
      });
      expect(await fs.readFile(path.join(dir, "state.json"), "utf8")).toBe('{"count":5}');
      // Only the serving revision keeps its emitted code.
      expect((await fs.readdir(path.join(dir, ".build"))).sort()).toEqual(
        [v1!.revision, "status.json"].sort(),
      );
      expect(
        (await (await owner.get(`${base}/demo/api/`)).json()) as { greeting: string },
      ).toMatchObject({
        greeting: "hello",
      });
      // A rollback is a load like any other: the newest version, in a commit of its own.
      const after = await versions();
      expect(after.map((v) => v.revision)).toEqual([v1!.revision, v2.revision, v1!.revision]);
      expect(after[0]!.commit).not.toBe(after[2]!.commit);
      expect((await owner.post(`${base}/demo/rollback`, { revision: "000000000000" })).status).toBe(
        404,
      );
    },
  );

  it(
    "a file under a name git refuses loads, is named in the log, and stays out of the versions",
    { skip: liveEngine === null },
    async () => {
      await fs.writeFile(path.join(dir, "git~1"), "kept on disk, not in history");

      const [listed] = await list();

      expect(listed!.error).toBe(null);
      expect(logged.some((line) => line.includes("git refuses the name: git~1"))).toBe(true);
      expect((await versions()).map((v) => v.revision)).toEqual([listed!.revision]);
    },
  );

  it("a repository it cannot read never stops a load: the version is not recorded, history is an error", async () => {
    const repo = path.join(agentDir(t.root, PROJECT, agentId), "agent_state.git");
    await fs.mkdir(repo, { recursive: true });
    await fs.writeFile(path.join(repo, "HEAD"), "garbage\n");

    const [listed] = await list();
    expect(listed!.error).toBe(null);
    expect(await (await owner.get(`${base}/demo/api/`)).json()).toMatchObject({
      greeting: "hello",
    });
    expect(
      logged.some((line) =>
        line.includes(`${agentId}/demo@${listed!.revision}: version not recorded`),
      ),
    ).toBe(true);
    const history = await owner.get(`${base}/demo/history`);
    expect(history.status).toBe(500);
    expect(((await history.json()) as { error: { code: string } }).error.code).toBe(
      "workbench_history_unreadable",
    );
  });

  it("keeps the previous instance serving when an edit does not load, and names the problem", async () => {
    const [loaded] = await list();
    await fs.writeFile(
      path.join(dir, "package.json"),
      packageJson([
        {
          ...MANIFEST,
          requires: { host: { iface: "penguin#Workbenches", from: "Host" } },
        },
      ]),
    );
    const res = await owner.post(`${base}/demo/reload`);
    const broken = ((await res.json()) as { workbench: WorkbenchInfo }).workbench;
    // Named before anything runs: the host gave this workbench no types for that interface.
    expect(broken.error).toContain(
      "requires.host 'penguin#Workbenches': not among the types this workbench was written against",
    );
    expect(broken.pageId).toBe(loaded!.pageId);
    expect(await (await owner.get(`${base}/demo/api/`)).json()).toMatchObject({
      greeting: "hello",
    });
    // Only what loaded is a version.
    if (liveEngine !== null) {
      expect((await versions()).map((v) => v.revision)).toEqual([loaded!.revision]);
    }
  });

  it("refuses source that does not type-check, with the compiler's file, line and reason", async () => {
    await list();
    await fs.writeFile(
      path.join(dir, "index.ts"),
      indexSource("hello")
        .replace("await host.setState({ count: n });", "await host.setStat({ count: n });")
        .replace("return { body: { count: n } };", 'return "text";'),
    );
    const error = await reloadError();
    expect(error).toMatch(
      /index\.ts:\d+:\d+ TS2551 Property 'setStat' does not exist on type 'WorkbenchHost'/,
    );
    expect(error).toContain("TS2322");
    // The same words reach the Agent through its files.
    expect(
      JSON.parse(await fs.readFile(path.join(dir, ".build", "status.json"), "utf8")),
    ).toMatchObject({ ok: false, error });
    // Said once, by the author's own file; the server's copy of the same question is left out.
    expect(error).not.toContain("default export");
    expect(error.match(/TS2322/g)).toHaveLength(1);
  });

  it("accepts a null JSON response body", async () => {
    // A JSON body may be null: an optional `unknown` member stays `unknown` in the table.
    await fs.writeFile(
      path.join(dir, "index.ts"),
      indexSource("hello").replace("return { body: { count: n } };", "return { body: null };"),
    );
    const [loaded] = await list();
    expect(loaded!.error).toBeNull();
    const response = await owner.post(`${base}/demo/api/count`, {});
    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
  });

  it("refuses untyped handler parameters and keeps the previous instance serving", async () => {
    await list();
    // Untyped is refused too: `strict` leaves no implicit any to slip through.
    await fs.writeFile(
      path.join(dir, "index.ts"),
      indexSource("hello").replace(" satisfies WorkbenchPackage", ""),
    );
    expect(await reloadError()).toContain("TS7031");
  });

  it("refuses a required host method removed since authoring and keeps serving", async () => {
    await list();
    // requires: it was written when the host had a method this platform lacks.
    await writtenAgainst(dir, (t) => {
      t.ifaces[HOST_KEY]!.methods["removedSince"] = { params: [], returns: { void: true } };
    });
    const error = await reloadError();
    expect(error).toContain(`Workbench: requires.host '${HOST_KEY}'`);
    expect(error).toContain("removedSince");
  });

  it("refuses an incompatible provided handler and keeps the previous instance serving", async () => {
    await list();
    // provides: the handler it was written against answers with something else.
    await writtenAgainst(dir, (t) => {
      t.ifaces[MAIN_KEY]!.methods["handle"]!.returns = { promise: { data: "string" } };
    });
    const error = await reloadError();
    expect(error).toContain(`Workbench: provides.main '${MAIN_KEY}'`);
    expect(error).toContain("TS2322");
  });

  it("accepts a platform with a host method added since authoring", async () => {
    await list();
    // An addition on the platform's side breaks nothing.
    await writtenAgainst(dir, (t) => {
      delete t.ifaces[HOST_KEY]!.methods["log"];
    });
    expect((await reload()).error).toBeNull();
  });

  it("refuses an unreadable type table and recovers after installing fresh types", async () => {
    await list();
    // A table that cannot be read is a problem, never a pass against the platform's own;
    // deleting the directory is how a workbench takes this harness's types afresh.
    await fs.writeFile(path.join(dir, ".harness", "ifaces.json"), "{");
    expect(await reloadError()).toContain(".harness/ifaces.json cannot be read");
    await fs.rm(path.join(dir, ".harness"), { recursive: true });
    expect((await reload()).error).toBeNull();
  });

  const writeContributions = (contributes: Record<string, unknown[]>) =>
    fs.writeFile(path.join(dir, "package.json"), packageJson([{ ...MANIFEST, contributes }]));

  it("exposes several contributed tabs in order", async () => {
    const stats = {
      ...TAB,
      id: "demo.stats",
      key: "stats",
      title: "Stats",
      renderer: { iframe: { src: "ui/stats.html" } },
    };
    await writeContributions({ "WebModule.sessionTabs": [TAB, stats] });
    const [two] = await list();
    expect(two!.error).toBeNull();
    expect(two!.tabs.map((tab) => tab.key)).toEqual(["board", "stats"]);
  });

  it("refuses a tab pointing outside ui/ and keeps the previous instance serving", async () => {
    await list();
    await writeContributions({
      "WebModule.sessionTabs": [{ ...TAB, renderer: { iframe: { src: "index.ts" } } }],
    });
    expect(await reloadError()).toContain("renderer.iframe.src must be a file under ui/");
  });

  it("refuses a tab whose renderer is not an iframe, naming it, and keeps the previous instance serving", async () => {
    await list();
    await writeContributions({
      "WebModule.sessionTabs": [
        TAB,
        {
          ...TAB,
          id: "demo.evaluation",
          key: "evaluation",
          renderer: { builtin: "SelfEvolutionWorkbench" },
        },
      ],
    });
    const error = await reloadError();
    expect(error).toContain("contribution 'demo.evaluation'");
    expect(error).toContain("renderer must be");
  });

  it("refuses a closed contribution slot and keeps the previous instance serving", async () => {
    await list();
    await writeContributions({
      "WebModule.pages": [
        {
          id: "demo.page",
          key: "p",
          path: "/p",
          nav: "main",
          admin: false,
          renderer: { iframe: { src: "/p.html", namespace: "demo" } },
        },
      ],
    });
    expect(await reloadError()).toContain("WebModule.pages");
  });

  it("refuses a malformed tab and keeps the previous instance serving", async () => {
    await list();
    await writeContributions({ "WebModule.sessionTabs": [{ ...TAB, title: 7 }] });
    expect(await reloadError()).toContain("module tree rejected");
  });

  it("carries a tab's icon through as data, though the strip draws no icon", async () => {
    // The icon is the app's icon for installing (the manifest takes the first tab that
    // names one); it rides on the resolved tab as data, whatever the strip shows.
    await list();
    const icon = { kind: "svg", data: '<svg xmlns="http://www.w3.org/2000/svg"/>' };
    await writeContributions({ "WebModule.sessionTabs": [{ ...TAB, icon }] });
    const reloaded = await reload();
    expect(reloaded.error).toBeNull();
    expect(reloaded.tabs[0]).toMatchObject({ key: TAB.key, icon });
  });

  it("carries a tab's declared shortName, blank or absent meaning the title", async () => {
    // The launcher label when the tab installs as its own app: declared it overrides the
    // title for short_name; blank or of another type it means nothing, never an empty label.
    await list();
    await writeContributions({
      "WebModule.sessionTabs": [
        { ...TAB, shortName: "Brd" },
        { ...TAB, id: "demo.stats", key: "stats", title: "Stats", shortName: "  " },
      ],
    });
    const reloaded = await reload();
    expect(reloaded.error).toBeNull();
    const tabs = reloaded.tabs as { key: string; shortName?: string }[];
    expect(tabs.find((t) => t.key === "board")!.shortName).toBe("Brd");
    expect(tabs.find((t) => t.key === "stats")).not.toHaveProperty("shortName");
    // And of another type it is dropped, not carried as a wrong-typed field.
    await writeContributions({ "WebModule.sessionTabs": [{ ...TAB, shortName: 7 }] });
    const typed = await reload();
    expect(typed.error).toBeNull();
    expect(typed.tabs[0]).not.toHaveProperty("shortName");
  });

  it("hints at pages with no tab and clears the hint when a tab is added", async () => {
    // A workbench with no contribution is server-side only — and since this one has pages, the
    // load says that nothing shows them, with the entry to add, in the API and in the status
    // file alike (the Agent that wrote it may have only the file).
    await writeContributions({});
    const [bare] = (await list()) as [WorkbenchInfo];
    expect(bare).toMatchObject({ error: null, tabs: [] });
    expect(bare.hints).toHaveLength(1);
    expect(bare.hints[0]).toContain('"WebModule.sessionTabs"');
    expect(bare.hints[0]).toContain("ui/index.html");
    const status = JSON.parse(await fs.readFile(path.join(dir, ".build", "status.json"), "utf8"));
    expect(status).toMatchObject({ ok: true, tabs: [], hints: bare.hints });
    // The harness describes its own contract beside the types it wrote.
    expect(await fs.readFile(path.join(dir, ".harness", "README.md"), "utf8")).toContain(
      "A page shows only if a tab is contributed for it",
    );
    // With the tab back there is nothing to hint at.
    await writeContributions({ "WebModule.sessionTabs": [TAB] });
    expect(((await reload()) as { hints: string[] }).hints).toEqual([]);
  });

  it("keeps its files at the agent level by default; installed from a plugin it also has a server and a machine level, which every copy shares and no removal takes", async () => {
    const machineHome = path.join(t.root, "machine-home");
    const before = process.env.PENGUIN_MACHINE_HOME;
    process.env.PENGUIN_MACHINE_HOME = machineHome;
    try {
      // Two Agents with the same plugin's workbench, installed before their first load.
      const receipt = JSON.stringify({
        name: "demo",
        plugin: "demo-plugin",
        version: "2026.11.19.1",
        files: [],
      });
      await fs.writeFile(path.join(dir, ".plugin.json"), receipt);
      const twin = `${agentId}_twin`;
      expect((await owner.post(`/api/projects/${PROJECT}/agents`, { agentId: twin })).status).toBe(
        201,
      );
      const twinDir = path.join(agentStateDir(t.root, PROJECT, twin), "workbenches", "demo");
      await writeDemo(twinDir);
      await fs.writeFile(path.join(twinDir, ".plugin.json"), receipt);
      type Levels = Record<"default" | "agent" | "server" | "machine", Record<string, string>>;
      const levelsOf = async (agent: string): Promise<Levels> => {
        const res = await owner.get(
          `/api/projects/${PROJECT}/agents/${agent}/workbenches/demo/api/levels`,
        );
        expect(res.status, await res.clone().text()).toBe(200);
        return (await res.json()) as Levels;
      };
      const mine = await levelsOf(agentId);
      const theirs = await levelsOf(twin);

      const agentLevel = path.join(agentDir(t.root, PROJECT, agentId), "app");
      expect(mine.default).toEqual(mine.agent);
      expect(mine.agent).toEqual({
        dataDir: path.join(agentLevel, "data", "demo"),
        cacheDir: path.join(agentLevel, "cache", "demo"),
        stateDir: workbenchStateDir(t.root, PROJECT, agentId, "demo"),
      });
      expect(mine.server).toEqual(
        sharedWorkbenchDirs(
          serverAppDir(t.root),
          path.join(runDir(t.root), "server"),
          "demo-plugin",
          "demo",
        ),
      );
      expect(mine.machine).toEqual(
        sharedWorkbenchDirs(machineHome, path.join(machineHome, "run"), "demo-plugin", "demo"),
      );
      // The other copy of the app has its own agent level and the same shared ones.
      expect(theirs.agent.dataDir).not.toBe(mine.agent.dataDir);
      expect(theirs.server).toEqual(mine.server);
      expect(theirs.machine).toEqual(mine.machine);
      for (const level of [mine.agent, mine.server, mine.machine]) {
        for (const folder of Object.values(level)) {
          expect((await fs.stat(folder)).isDirectory()).toBe(true);
        }
      }

      // A local socket at the server level, where the path is short enough to hold one.
      const serverSocket = path.join(mine.server.stateDir!, "t.sock");
      if (process.platform !== "win32" && Buffer.byteLength(serverSocket) <= 103) {
        const res = await owner.get(`${base}/demo/api/socket?level=server`);
        expect(await res.json()).toMatchObject({ at: serverSocket, reply: "pong" });
      }

      // Removing one copy takes its agent level and leaves what every copy shares.
      await fs.writeFile(path.join(mine.server.dataDir!, "weights.bin"), "w");
      await fs.writeFile(path.join(mine.machine.dataDir!, "server.bin"), "m");
      expect((await owner.delete(`${base}/demo`)).status).toBe(204);
      await expect(fs.stat(mine.agent.dataDir!)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await fs.readFile(path.join(mine.server.dataDir!, "weights.bin"), "utf8")).toBe("w");
      expect(await fs.readFile(path.join(mine.machine.dataDir!, "server.bin"), "utf8")).toBe("m");
      expect((await fs.stat(mine.server.stateDir!)).isDirectory()).toBe(true);
    } finally {
      if (before === undefined) delete process.env.PENGUIN_MACHINE_HOME;
      else process.env.PENGUIN_MACHINE_HOME = before;
    }
  });

  it("made in place, it has the agent level only: a shared level is refused, naming the agent level", async () => {
    const res = await owner.get(`${base}/demo/api/levels`);
    expect(res.status, await res.clone().text()).toBe(200);
    const levels = (await res.json()) as Record<string, unknown>;
    expect(levels.default).toEqual(levels.agent);
    for (const shared of ["server", "machine"]) {
      expect(levels[shared]).toMatch(/was made in place: keep its files at the agent level/);
    }
  });

  it("removes the folder and its data on request, and its versions are no longer listed", async () => {
    const app = path.join(agentDir(t.root, PROJECT, agentId), "app");
    // What the workbench and its Agent wrote beside the State, and another workbench's data.
    for (const rel of ["data/demo/decks/a.json", "cache/demo/thumb.png", "data/other/keep.md"]) {
      await fs.mkdir(path.dirname(path.join(app, rel)), { recursive: true });
      await fs.writeFile(path.join(app, rel), "x");
    }
    const state = workbenchStateDir(t.root, PROJECT, agentId, "demo");
    await fs.mkdir(state, { recursive: true });
    await fs.writeFile(path.join(state, "dev.lock"), "x");
    const count = async () => {
      const response = (await (
        await owner.get(`/api/projects/${PROJECT}/agents`)
      ).json()) as AgentsResponse;
      return response.agents.find((a: { agentId: string }) => a.agentId === agentId)
        ?.workbenchCount;
    };
    expect(await count()).toBe(1);
    await list();
    expect((await owner.delete(`${base}/demo`)).status).toBe(204);
    expect(await count()).toBe(0);
    expect(await list()).toEqual([]);
    await expect(fs.stat(dir)).rejects.toThrow();
    // Its data, cache and state went with it, so a workbench made again under this id starts empty.
    await expect(fs.stat(path.join(app, "data", "demo"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(fs.stat(path.join(app, "cache", "demo"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expect(fs.stat(state)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await fs.readFile(path.join(app, "data", "other", "keep.md"), "utf8")).toBe("x");
    expect((await owner.get(`${base}/demo/api/`)).status).toBe(404);
    expect((await owner.delete(`${base}/demo`)).status).toBe(404);
    // The removal is a commit of its own: the history walk stops there.
    if (liveEngine !== null) expect(await versions()).toEqual([]);
  });
});
