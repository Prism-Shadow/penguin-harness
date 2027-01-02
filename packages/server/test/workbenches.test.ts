/**
 * Workbenches: an Agent's own plugin package booted as a module tree.
 *
 * A loaded workbench:
 * - Its TypeScript is checked and transpiled into a dot-directory beside a status file the
 *   Agent can read, its types written once from this harness; the tree boots, serves its UI
 *   under ui/ (no default document, nothing outside it) and dispatches to its handler, and its
 *   state persists on disk across a reload.
 * - Its own state write is not an edit: the revision holds and nothing is left staged.
 * - It has three folders of its own — data and cache beside the Agent State, state at a short
 *   path under the data root's `run/` — made when asked for, which its handler reads and writes
 *   with Node's own `fs` (typed for it): what one side writes the other reads, and neither write
 *   reloads it. It listens on a local socket in its state folder, and a socket path past the
 *   103 bytes a Unix socket path holds is refused naming the limit.
 * - An Agent named `aux` and a workbench named `report.v2`, made before such names were refused,
 *   still open; a new Agent under a name Windows reserves is refused, and so is a new Project
 *   named `projects`, the data root's folder of Projects (its other folders' names are free).
 * - With a configured model credential, it opens and runs Sessions the SDK's way, inside
 *   its own Project only, with allow-all: nobody is there to answer an ask. Its Sessions
 *   are archived with workbench provenance, including before their first run after a restart.
 *   The Project's system Agent is neither listed nor opened: it runs no Sessions.
 * - A Session that only talks can select its own model and deny-all: that model's tool call is denied
 *   and the model reads the denial, while one opened without the option still runs its calls;
 *   a mode that would wait for a person is refused by name.
 * - The default Agent serves its preset alongside an authored workbench. Its history only
 *   accepts revisions belonging to the requested workbench.
 * - Agent counts include installed workbenches and follow removal without a compiler load.
 * - A handler takes any body (a form only from the app's own pages) and sends back any
 *   content type, a stream as it is produced and a redirect relative to its mount, never the
 *   app's cookies; JSON stays the default.
 * - It is scoped to the Project's users.
 * - UI images and audio keep their content types and bytes.
 * - Its UI serves no file through a link in ui/, to a file or to a folder outside it.
 * - An Agent's first workbench, made with nothing but file tools, is noticed without a list.
 * - A workbench written in JavaScript is refused with the rename it needs.
 *
 * An edited workbench:
 * - A file that disappears mid-read is a change, not a failed request.
 * - Concurrent first reads share the same loaded instance rather than replacing it for each reader.
 * - Listed by id, one workbench loads alone and the Agent's others are not compiled; an unknown
 *   id lists none.
 * - An edited folder is re-imported and committed once per loaded revision to the Agent State
 *   repository, made beside agent_state/ at the first load; a rollback restores a version's
 *   files exactly, keeps the state, and is itself the newest version.
 * - A repository the server cannot read never stops a load: the version is not recorded and
 *   the history answers an error the page can retry.
 * - A file under a name git refuses never stops a load either: it is named in the log and stays
 *   out of the versions.
 * - An unknown required interface leaves the previous instance serving and names the problem.
 * - A source type error reports the file, line and reason, without duplicate diagnostics.
 * - A JSON response body may be null.
 * - Untyped handler parameters are refused and the previous instance keeps serving.
 * - A host method removed since authoring is refused and the previous instance keeps serving.
 * - An incompatible provided handler is refused and the previous instance keeps serving.
 * - Adding a host method since authoring does not break a workbench.
 * - An unreadable type table is refused; removing it installs fresh types and recovers.
 * - Several contributed tabs are exposed in order.
 * - A tab outside ui/, a tab whose renderer is not an iframe (the retired `builtin` one, say),
 *   a closed contribution slot and a malformed tab are each refused, naming the contribution
 *   where it is the tab's.
 * - Pages with no tab get a hint in the API and status file; adding a tab clears it.
 * - Its folders are at the agent level unless it names another. Installed from a plugin, it also
 *   has a server and a machine level, the same for every copy of the app, and removing one copy
 *   leaves them; made in place, a shared level is refused naming the agent level.
 * - Removing a workbench removes its folder, its data, cache and state folders, and its versions
 *   are no longer listed; another workbench's data stays.
 * - A legacy Workflow package loads through the new route after one-time conversion, with its state intact.
 *
 * With an engine a plugin contributes to `AgentStateHistoryModule.engines`:
 * - A large workbench's load is written by it, and a restore read through it; the restore a
 *   member asked for is authored under their display name.
 *
 * Every load runs the TypeScript compiler, so the loaded-once group shares one app and one
 * compile; each editing scenario gets an Agent of its own within the editing group's one app.
 * Keep independent edits in separate cases: six or seven compiler runs under one deadline
 * raced the coverage runner even though each individual operation completed normally.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import {
  agentDir,
  agentStateDir,
  createAgent,
  runDir,
  serverAppDir,
  sharedWorkbenchDirs,
  workbenchStateDir,
  type PluginTables,
} from "@prismshadow/penguin-core";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import { formatServerPageId, parsePageId, serverIdPath } from "@prismshadow/penguin-library-scope";
import type { IfaceTable, ModuleDef } from "@prismshadow/penguin-core/kernel";
import type {
  WorkbenchInfo,
  WorkbenchVersion,
  SessionResponse,
  SessionsResponse,
  ArchivedSessionsResponse,
  AgentsResponse,
} from "../src/api/types.js";
import nodeFs from "node:fs";
import git from "isomorphic-git";
import type { GitEngine, GitEngineSource } from "@prismshadow/penguin-core/plugin";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { Workbenches } from "@prismshadow/penguin-library-workbench";
import {
  apiClient,
  createTestApp,
  gitEngineForTests,
  testGitEnginePlugins,
  loginAdmin,
  pageAsWritten,
  PRESET_WORKBENCH_HOOK_MS,
  provisionUser,
  restartTestApp,
  waitFor,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";

/** The engine every default test app records versions with (see helpers.ts). */
const liveEngine = await gitEngineForTests();
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";
import {
  AGENT,
  BASE,
  demoOf,
  HOST_KEY,
  indexSource,
  listOf,
  MAIN_KEY,
  MANIFEST,
  packageJson,
  PROJECT,
  TAB,
  workbenchApp,
  writeDemo,
  writtenAgainst,
} from "./helpers/workbench-fixtures.js";

// Most of these run the TypeScript compiler, several times each: on a CI runner a single test
// can pass 5s, the default POSIX limit, without anything being wrong.
describe("a loaded workbench", { timeout: 30_000 }, () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let ownerCookie: string;
  let dir: string;
  /** The demo as its one load left it. */
  let wf: WorkbenchInfo;

  // The shared fixture performs the first real compiler load, beside the preset workbench every
  // Project it creates installs: use that budget.
  beforeAll(async () => {
    ({ t, owner, ownerCookie, dir } = await workbenchApp());
    wf = await demoOf(owner);
  }, PRESET_WORKBENCH_HOOK_MS);
  afterAll(async () => {
    await t.cleanup();
  });

  /** The count after one more POST: the handler's state as it now stands. */
  const count = async (): Promise<number> =>
    ((await (await owner.post(`${BASE}/demo/api/count`, {})).json()) as { count: number }).count;

  it("checks and transpiles the TypeScript, boots the tree, serves its UI and dispatches to its handler", async () => {
    expect(wf).toMatchObject({ id: "demo", name: "Demo", version: "1.0.0", error: null });
    expect(wf.uiRev).toMatch(/^[0-9a-f]{12}$/);
    // The tab is the contribution, its page path turned into the URL it is served from.
    expect(wf.tabs).toEqual([
      {
        ...TAB,
        renderer: { iframe: { src: `${BASE}/demo/ui/index.html` } },
      },
    ]);
    // The emitted code lives in a dot-directory: no part of the revision or the versions.
    // Beside it, what the load came to — the Agent's only view of it is its own files.
    expect((await fs.readdir(path.join(dir, ".build"))).sort()).toEqual(
      [wf.revision, "status.json"].sort(),
    );
    expect(JSON.parse(await fs.readFile(path.join(dir, ".build", "status.json"), "utf8"))).toEqual({
      ok: true,
      revision: wf.revision,
      checkedAt: wf.loadedAt,
      error: null,
      tabs: ["board"],
      hints: [],
    });
    // Its types came from this harness, not from a package: written once, then left alone.
    expect((await fs.readdir(path.join(dir, ".harness"))).sort()).toEqual([
      "README.md",
      "harness.json",
      "ifaces.json",
      "plugin.d.ts",
    ]);
    const types = await fs.readFile(path.join(dir, ".harness", "plugin.d.ts"), "utf8");
    expect(types).toContain("export interface WorkbenchHost {");
    expect(types).toContain("export interface WorkbenchPackage {");
    await expect(fs.stat(path.join(dir, "node_modules"))).rejects.toThrow();

    const ui = await owner.get(`${BASE}/demo/ui/index.html`);
    expect(ui.status).toBe(200);
    // No default document: a tab names its page.
    expect((await owner.get(`${BASE}/demo/ui/`)).status).toBe(404);
    expect(ui.headers.get("content-type")).toContain("text/html");
    expect(pageAsWritten(await ui.text())).toBe("<h1>demo v1</h1>");
    expect((await owner.get(`${BASE}/demo/ui/../package.json`)).status).toBe(404);
    expect((await owner.get(`${BASE}/demo/ui/nope.js`)).status).toBe(404);

    const res = await owner.get(`${BASE}/demo/api/greet?x=1`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ greeting: "hello", path: "/greet", q: { x: "1" } });

    // Host state persists on disk across a reload.
    const before = await count();
    expect((await owner.post(`${BASE}/demo/reload`)).status).toBe(200);
    expect(await count()).toBe(before + 1);
    expect(JSON.parse(await fs.readFile(path.join(dir, "state.json"), "utf8"))).toEqual({
      count: before + 1,
    });
  });

  it("lists both workbenches and scopes each history and rollback to its installed id", async () => {
    const installed = await listOf(owner);
    const preset = installed.find((workbench) => workbench.id === "benchmark");
    expect(preset).toMatchObject({ error: null });
    expect(installed.find((workbench) => workbench.id === "demo")).toMatchObject({
      revision: wf.revision,
      error: null,
    });
    if (liveEngine !== null) {
      for (const workbench of [wf, preset!]) {
        const history = await owner.get(`${BASE}/${workbench.id}/history`);
        expect(history.status).toBe(200);
        expect(await history.json()).toMatchObject({
          versions: [{ revision: workbench.revision }],
        });
      }
      const otherRevision = await owner.post(`${BASE}/demo/rollback`, {
        revision: preset!.revision,
      });
      expect(otherRevision.status).toBe(404);
      expect((await demoOf(owner)).revision).toBe(wf.revision);
    }
  });

  it("does not treat its own state write as an edit: the revision holds and nothing is staged", async () => {
    const before = await demoOf(owner);
    // Writing state used to leave a `state.json.tmp` behind, which the watcher read as an
    // edit (recompiling the workbench and tearing down the tree that had just written it) and
    // the revision hash read as content.
    await count();
    const after = await demoOf(owner);
    expect(after.revision).toBe(before.revision);
    expect(after.loadedAt).toBe(before.loadedAt);
    const left = (await fs.readdir(dir)).filter((n) => n.includes("tmp"));
    expect(left).toEqual([]);
  });

  it("has three folders of its own, read and written with Node's fs: the Agent reads what the handler wrote, and neither write is an edit", async () => {
    const before = await demoOf(owner);
    const agent = agentDir(t.root, PROJECT, AGENT);
    const expected = {
      dataDir: path.join(agent, "app", "data", "demo"),
      cacheDir: path.join(agent, "app", "cache", "demo"),
      stateDir: workbenchStateDir(t.root, PROJECT, AGENT, "demo"),
    };

    const saved = await owner.post(`${BASE}/demo/api/files`, { title: "A" });
    expect(saved.status, await saved.clone().text()).toBe(200);
    const { at, size, paths } = (await saved.json()) as {
      at: string;
      size: number;
      paths: typeof expected;
    };
    expect(paths).toEqual(expected);
    for (const dir of Object.values(paths)) expect((await fs.stat(dir)).isDirectory()).toBe(true);
    // The state folder sits at a short path of its own, beside no Agent folder.
    expect(paths.stateDir.startsWith(path.join(t.root, "run") + path.sep)).toBe(true);
    // The path the handler names is where the Agent finds its write.
    expect(at).toBe(path.join(expected.dataDir, "decks", "a.json"));
    expect(size).toBe(13);
    expect(await fs.readFile(at, "utf8")).toBe('{"title":"A"}');

    // The Agent writes a second file with its own file tools; the handler reads it.
    await fs.mkdir(path.join(expected.dataDir, "notes"), { recursive: true });
    await fs.writeFile(path.join(expected.dataDir, "notes", "agent.md"), "from the Agent");
    expect(await (await owner.get(`${BASE}/demo/api/files`)).json()).toEqual({
      notes: "from the Agent",
    });

    // Past the watcher's settle time, the same load still serves: no reload, no new version.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const after = await demoOf(owner);
    expect(after.revision).toBe(before.revision);
    expect(after.loadedAt).toBe(before.loadedAt);
    expect(after.error).toBeNull();
  });

  it.skipIf(process.platform === "win32")(
    "listens on a local socket in its state folder, and a socket path past the limit is refused naming it",
    async (ctx) => {
      const state = workbenchStateDir(t.root, PROJECT, AGENT, "demo");
      // A temp folder as long as macOS's leaves no room: the limit is the case below.
      if (Buffer.byteLength(path.join(state, "t.sock")) > 103) ctx.skip();
      const res = await owner.get(`${BASE}/demo/api/socket`);
      expect(res.status, await res.clone().text()).toBe(200);
      const body = (await res.json()) as { at: string; reply: string; tooLong: string };
      expect(body.at).toBe(path.join(state, "t.sock"));
      expect(body.reply).toBe("pong");
      expect(body.tooLong).toMatch(/a Unix socket path holds at most 103/);
    },
  );

  it("an Agent named aux and a workbench named report.v2, made before such names were refused, still open", async () => {
    // A Project of its own, so the shared Project's Agent list stays as the other cases expect.
    const project = "owner-odd";
    const created = await owner.post("/api/projects", { projectId: project, name: "odd" });
    expect(created.status, await created.text()).toBe(201);
    // Made the way the CLI or an older server made them, straight on disk.
    await createAgent({ root: t.root, projectId: project, agentId: "aux" });
    const old = path.join(agentStateDir(t.root, project, "aux"), "workbenches", "report.v2");
    await writeDemo(old);

    const agents = (await (
      await owner.get(`/api/projects/${project}/agents`)
    ).json()) as AgentsResponse;
    expect(agents.agents.map((a) => a.agentId)).toContain("aux");
    expect((await owner.get(`/api/projects/${project}/agents/aux/config`)).status).toBe(200);
    const route = `/api/projects/${project}/agents/aux/workbenches`;
    const [loaded] = await listOf(owner, route);
    expect(loaded).toMatchObject({ id: "report.v2", error: null });
    const res = await owner.get(`${route}/report.v2/api/greet`);
    expect(await res.json()).toMatchObject({ greeting: "hello", path: "/greet" });
  });

  // Three new Projects, each installing the preset workbench of this suite's app.
  it(
    "takes a new Project named after the data root's own folders, and refuses only projects",
    async () => {
      const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      // Projects are folders of projects/ now: the data root's top level takes no id.
      await fs.mkdir(path.join(t.root, "plugins"), { recursive: true });
      for (const projectId of ["app", "run", "plugins"]) {
        expect((await admin.post("/api/projects", { projectId, name: projectId })).status).toBe(
          201,
        );
      }
      const res = await admin.post("/api/projects", { projectId: "projects", name: "projects" });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "invalid_project_id" } });
    },
    PRESET_WORKBENCH_HOOK_MS,
  );

  it("refuses a new Agent under a name Windows reserves", async () => {
    for (const agentId of ["nul", "com1"]) {
      const res = await owner.post(`/api/projects/${PROJECT}/agents`, { agentId });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "invalid_agent_id" } });
      await expect(fs.stat(agentDir(t.root, PROJECT, agentId))).rejects.toMatchObject({
        code: "ENOENT",
      });
    }
  });

  it("isolates host.createSession when a second app boots in the same process", async () => {
    const other = await createTestApp();
    try {
      const configured = await owner.put(`/api/projects/${PROJECT}/models`, {
        defaultModel: { provider: "custom", modelId: "workbench-iso" },
        models: [
          {
            provider: "custom",
            modelId: "workbench-iso",
            clientType: "openai",
            baseUrl: "https://workbench.invalid/v1",
            apiKey: "sk-workbench-iso",
            contextWindow: 128000,
          },
        ],
      });
      expect(configured.status).toBe(200);
      const res = await owner.get(`${BASE}/demo/api/open`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { opened: { sessionId: string } };
      expect(t.deps.sessionsRepo.findById(body.opened.sessionId)).not.toBeNull();
      expect(other.deps.sessionsRepo.findById(body.opened.sessionId)).toBeNull();
    } finally {
      await other.cleanup();
    }
  });

  it("opens and runs Sessions the SDK's way, inside its own Project only", async () => {
    // Creating a Session builds its model client without making a request. A fixture-owned
    // credential makes this case independent of the developer's provider keys and presets.
    const configured = await owner.put(`/api/projects/${PROJECT}/models`, {
      defaultModel: { provider: "custom", modelId: "workbench-test" },
      models: [
        {
          provider: "custom",
          modelId: "workbench-test",
          clientType: "openai",
          baseUrl: "https://workbench.invalid/v1",
          apiKey: "sk-workbench-test",
          contextWindow: 128000,
        },
      ],
    });
    expect(configured.status).toBe(200);
    const res = await owner.get(`${BASE}/demo/api/open?agent=nobody&session=not-a-session`);
    expect(await res.json()).toEqual({
      opened: "createSession: this Project has no Agent 'nobody'",
      ran: "run: this Project has no Session 'not-a-session'",
      pageId: wf.pageId,
      hostPageId: wf.pageId,
      agents: [AGENT],
    });
    const system = (await (await owner.get(`${BASE}/demo/api/open?agent=system_agent`)).json()) as {
      opened: unknown;
    };
    expect(system.opened).toBe("The system Agent owns the system apps and runs no Sessions.");
    expect(t.deps.sessionsRepo.listByAgent(PROJECT, "system_agent")).toEqual([]);
    const own = (await (await owner.get(`${BASE}/demo/api/open`)).json()) as {
      opened: { sessionId: string };
      pageId: string;
      hostPageId: string;
    };
    // Assert the Session the workbench caller receives, including its unattended approval
    // mode, rather than the arguments of an internal service or a missing ambient key. The
    // source is the page's own id: the page is what opened it, and its id is what tells this
    // page's Sessions from another page's.
    expect(wf.pageId).toMatch(/^page-\d{4}-\d{2}-\d{2}-[1-9A-HJ-NP-Za-km-z]{14}$/);
    const expectedServerId = (await fs.readFile(serverIdPath(t.root), "utf8")).trim();
    expect(parsePageId(wf.pageId!)?.serverId).toBe(expectedServerId);
    expect(own).toMatchObject({
      pageId: wf.pageId,
      hostPageId: wf.pageId,
      opened: {
        sessionId: expect.any(String),
        projectId: PROJECT,
        agentId: AGENT,
        provider: "custom",
        modelId: "workbench-test",
        approvalMode: "allow-all",
        source: wf.pageId,
        archived: true,
      },
    });
    const { sessionId } = own.opened;
    t.deps.sessionSources.delete(sessionId); // The source registry of a fresh process.
    const archived = (await (
      await owner.get(
        `/api/me/archived-sessions?source=workbench&projectId=${PROJECT}&workspace=temp&limit=100`,
      )
    ).json()) as ArchivedSessionsResponse;
    // A Session that never ran records its source in session_meta, which its first run writes:
    // with the in-process registry dropped, what is left is the row's client hint, and that
    // names the kind (`unrunSource`), not the page. A page's id is the archive's `workbench`
    // filter all the same — the page is what opened it.
    expect(archived.sessions).toEqual(
      expect.arrayContaining([expect.objectContaining({ sessionId, source: "workbench" })]),
    );
    const active = (await (
      await owner.get(`/api/projects/${PROJECT}/agents/${AGENT}/sessions?category=active`)
    ).json()) as SessionsResponse;
    expect(active.sessions.map((s: { sessionId: string }) => s.sessionId)).not.toContain(sessionId);
    expect((await owner.patch(`/api/sessions/${sessionId}`, { archived: false })).status).toBe(200);
    const kept = (await (await owner.get(`/api/sessions/${sessionId}`)).json()) as SessionResponse;
    // Same reason as the archive listing above: the registry was dropped and this Session never
    // ran, so the row's client hint is what is left to read — the kind, not the page.
    expect(kept.session).toMatchObject({ source: "workbench", archived: false });
  });

  it("opens a Session that only talks with deny-all: its tool calls are denied, while a Session opened without the option runs them", async () => {
    const probe = path.join(t.root, "approval-probe.txt");
    await fs.writeFile(probe, "the probe was read");
    // The model reads the probe once per Session, then answers; a request that does not come
    // from a Session's turn (a title, say) gets plain text.
    const mock = await startMockLLM((n) => {
      const sent = requestText(mock.requests[n - 1]!);
      const mode = /read the probe: ([a-z-]+)/.exec(sent)?.[1];
      if (mode === undefined) return "A title";
      if (sent.includes('"tool_result"')) return "done";
      return { toolUse: { id: `toolu_${mode}`, name: "read_file", input: { file_path: probe } } };
    });
    try {
      const talkModel = "claude-bento-quiet";
      const configured = await owner.put(`/api/projects/${PROJECT}/models`, {
        defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
        models: [MOCK_MODEL_ID, talkModel].map((modelId) => ({
          provider: "custom",
          modelId,
          apiKey: "sk-mock",
          baseUrl: mock.url,
          contextWindow: 200_000,
        })),
      });
      expect(configured.status).toBe(200);
      /** What the model was told the tool call came to, once the Session's turn has ended. */
      const talk = async (mode?: string, model?: string) => {
        const query = new URLSearchParams({
          ...(mode ? { mode } : {}),
          ...(model ? { model } : {}),
        });
        const res = await owner.get(`${BASE}/demo/api/talk?${query}`);
        const { opened } = (await res.json()) as {
          opened: { sessionId: string; approvalMode: string } | string;
        };
        if (typeof opened === "string") return { opened, toolResult: null };
        await waitFor(() => t.deps.manager.statusOf(opened.sessionId) === "idle", 20_000);
        const answered = mock.requests.find((req) => {
          const text = requestText(req);
          return text.includes('"tool_result"') && text.includes(`toolu_${mode ?? "default"}`);
        });
        return {
          opened,
          model: answered?.model,
          toolResult: answered ? requestText(answered) : null,
        };
      };

      const quiet = await talk("deny-all", talkModel);
      expect(quiet.opened).toMatchObject({
        provider: "custom",
        modelId: talkModel,
        approvalMode: "deny-all",
        source: expect.stringMatching(/^page-/),
      });
      expect(quiet.model).toBe(talkModel);
      expect(quiet.toolResult).toContain("Tool call denied by user.");
      expect(quiet.toolResult).not.toContain("the probe was read");

      const working = await talk();
      expect(working.opened).toMatchObject({
        approvalMode: "allow-all",
        source: expect.stringMatching(/^page-/),
      });
      expect(working.toolResult).toContain("the probe was read");
      expect(working.toolResult).not.toContain("Tool call denied");

      // Nobody watches a workbench Session: a mode that asks a person is refused, by name.
      expect((await talk("always-ask")).opened).toBe(
        'createSession: approvalMode is "allow-all" or "deny-all", not "always-ask"',
      );
    } finally {
      await mock.close();
    }
  });

  it("hands a handler any body and sends back any content type; JSON stays the default", async () => {
    // An upload: not JSON, so the handler gets the bytes as sent — and never the app's cookie.
    const sent = new Uint8Array([0, 1, 2, 250, 251, 255]);
    const upload = await t.app.request(`${BASE}/demo/api/upload`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/x-demo" },
      body: sent,
    });
    expect(upload.status).toBe(201);
    expect(upload.headers.get("content-type")).toBe("application/x-demo");
    expect(upload.headers.get("x-saw-cookie")).toBe("false");
    expect(upload.headers.get("x-json-body")).toBe("null");
    expect(new Uint8Array(await upload.arrayBuffer())).toEqual(sent);
    // A form is what another site can make a browser send with the cookie attached, so on this
    // mount the browser's own account of the request's origin is the defense: a form from one
    // of the app's pages passes, the same form from anywhere else does not.
    const form = (site: string) =>
      t.app.request(`${BASE}/demo/api/upload`, {
        method: "POST",
        headers: {
          cookie: ownerCookie,
          "content-type": "application/x-www-form-urlencoded",
          "sec-fetch-site": site,
        },
        body: "a=1",
      });
    expect((await form("same-origin")).status).toBe(201);
    const forged = await form("cross-site");
    expect(forged.status).toBe(403);
    expect(((await forged.json()) as { error: { code: string } }).error.code).toBe(
      "cross_origin_write",
    );
    // Everywhere else a form is still refused outright.
    const elsewhere = await t.app.request(`${BASE}/demo/reload`, {
      method: "POST",
      headers: {
        cookie: ownerCookie,
        "content-type": "text/plain",
        "sec-fetch-site": "same-origin",
      },
      body: "x",
    });
    expect(elsewhere.status).toBe(415);
    // A page: the handler names the content type, the string goes out as written, and a
    // workbench does not get to set the app's cookies.
    const page = await owner.get(`${BASE}/demo/api/page`);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(page.headers.get("set-cookie")).toBeNull();
    expect(await page.text()).toBe("<h1>proxied</h1>");
    // A stream: the first chunk is in the client's hands while the handler is still producing
    // the second — nothing is held back until the end.
    const events = await owner.get(`${BASE}/demo/api/events`);
    expect(events.headers.get("content-type")).toBe("text/event-stream");
    const reader = events.body!.getReader();
    try {
      const first = await reader.read();
      expect(new TextDecoder().decode(first.value)).toBe("data: one\n\n");
    } finally {
      // The producer cannot finish until the consumer has received the first chunk.
      // This proves streaming without a wall-clock race on a busy runner.
      expect((await owner.post(`${BASE}/demo/api/release-events`, {})).status).toBe(200);
    }
    const second = await reader.read();
    expect(new TextDecoder().decode(second.value)).toBe("data: two\n\n");
    expect((await reader.read()).done).toBe(true);
    // A redirect, relative to the api mount.
    const moved = await owner.get(`${BASE}/demo/api/moved`);
    expect(moved.status).toBe(302);
    expect(moved.headers.get("location")).toBe("page");
    // And what every existing workbench does is unchanged: JSON in, JSON out.
    const json = await owner.post(`${BASE}/demo/api/count`, {});
    expect(json.headers.get("content-type")).toContain("application/json");
    expect(await json.json()).toEqual({ count: expect.any(Number) });
  });

  it("is scoped to the Project's users", async () => {
    const other = apiClient(t.app, (await provisionUser(t.app, "other")).cookie);
    expect((await other.get(BASE)).status).toBe(404);
    expect((await other.get(`${BASE}/demo/ui/index.html`)).status).toBe(404);
    expect((await other.delete(`${BASE}/demo`)).status).toBe(404);
    expect((await owner.get(`${BASE}/demo/ui/index.html`)).status).toBe(200);
    expect((await owner.get(`${BASE}/nope/ui/index.html`)).status).toBe(404);
    expect((await owner.get(`${BASE}/nope/api/`)).status).toBe(404);
  });

  it("serves workbench images and soundtracks with their original bytes", async () => {
    for (const [name, mime] of [
      ["room.png", "image/png"],
      ["cover.webp", "image/webp"],
      ["track.mp3", "audio/mpeg"],
    ] as const) {
      const file = path.join(dir, "ui", name);
      const bytes = Buffer.from([0xff, 0xfb, 0x90, 0x64, 0, 0x80]);
      await fs.writeFile(file, bytes);
      try {
        const response = await owner.get(`${BASE}/demo/ui/${name}`);
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe(mime);
        expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
      } finally {
        await fs.rm(file);
      }
    }
  });

  // skipIf(win32): creating a symlink there needs a privilege the CI user does not hold.
  it.skipIf(process.platform === "win32")(
    "serves no file through a link in ui/, to a file or to a folder outside it",
    async () => {
      const outside = path.join(t.root, "outside-ui");
      await fs.mkdir(outside, { recursive: true });
      await fs.writeFile(path.join(outside, "secret.txt"), "secret");
      const fileLink = path.join(dir, "ui", "leak.txt");
      const folderLink = path.join(dir, "ui", "linked");
      await fs.symlink(path.join(outside, "secret.txt"), fileLink);
      await fs.symlink(outside, folderLink);
      try {
        for (const rel of ["leak.txt", "linked/secret.txt"]) {
          const res = await owner.get(`${BASE}/demo/ui/${rel}`);
          expect(res.status, rel).toBe(404);
          expect(await res.text(), rel).not.toContain("secret");
        }
        // The real files beside them still serve.
        expect((await owner.get(`${BASE}/demo/ui/index.html`)).status).toBe(200);
      } finally {
        await fs.rm(fileLink);
        await fs.rm(folderLink);
      }
    },
  );

  it("notices an Agent's FIRST workbench, made with nothing but its file tools", async () => {
    // Each retry owns its app: beforeAll's shared Project retains a created Agent after
    // a failed assertion, otherwise a retry fails with agent_exists before checking discovery.
    const fresh = await createTestApp();
    try {
      const owner = apiClient(fresh.app, (await provisionUser(fresh.app, "owner")).cookie);
      const project = await owner.post("/api/projects", { projectId: PROJECT, name: "wf" });
      expect(project.status, await project.text()).toBe(201);
      // No workbenches/ folder when its list is first read.
      const made = await owner.post(`/api/projects/${PROJECT}/agents`, { agentId: "builder" });
      expect(made.status, await made.text()).toBe(201);
      const base = `/api/projects/${PROJECT}/agents/builder/workbenches`;
      expect(
        ((await (await owner.get(base)).json()) as { workbenches: unknown[] }).workbenches,
      ).toEqual([]);
      const workbenches = path.join(agentStateDir(fresh.root, PROJECT, "builder"), "workbenches");
      await expect(fs.stat(workbenches)).rejects.toMatchObject({ code: "ENOENT" });

      const first = path.join(workbenches, "first");
      await fs.mkdir(path.join(first, "ui"), { recursive: true });
      await fs.writeFile(path.join(first, "package.json"), packageJson());
      await fs.writeFile(path.join(first, "index.ts"), indexSource("first"));
      await fs.writeFile(path.join(first, "ui", "index.html"), "<h1>first</h1>");

      // Nobody lists again: the server has to see the folder appear and load it on its own.
      const statusFile = path.join(first, ".build", "status.json");
      let status: { ok?: boolean } = {};
      // Discovery also runs the real compiler. Give it the suite's disk/compile budget,
      // not an iteration count whose ten seconds raced the macOS runner.
      const deadline = Date.now() + 20_000;
      while (Date.now() < deadline && status.ok === undefined) {
        await new Promise((r) => setTimeout(r, 100));
        status = await fs.readFile(statusFile, "utf8").then(
          (text) => JSON.parse(text) as { ok: boolean },
          () => ({}),
        );
      }
      expect(status).toMatchObject({ ok: true, error: null, tabs: ["board"] });
    } finally {
      await fresh.cleanup();
    }
  });

  it("loads an existing Workflow through the new route without losing state", async () => {
    const made = await owner.post(`/api/projects/${PROJECT}/agents`, { agentId: "legacy" });
    expect(made.status).toBe(201);
    const legacy = path.join(agentDir(t.root, PROJECT, "legacy"), "workflows/demo");
    await writeDemo(legacy);
    for (const file of ["package.json", "index.ts"]) {
      const target = path.join(legacy, file);
      await fs.writeFile(
        target,
        (await fs.readFile(target, "utf8")).replaceAll("Workbench", "Workflow"),
      );
    }
    await fs.writeFile(path.join(legacy, "state.json"), JSON.stringify({ count: 40 }));
    const route = `/api/projects/${PROJECT}/agents/legacy/workbenches`;
    const [converted] = await listOf(owner, route);
    expect(converted).toMatchObject({ id: "demo", error: null });
    expect(await (await owner.post(`${route}/demo/api/count`, {})).json()).toEqual({ count: 41 });
    await expect(fs.stat(legacy)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses a workbench written in JavaScript, naming the rename it needs", async () => {
    // An Agent of its own, so the demo's list stays the demo alone.
    const made = await owner.post(`/api/projects/${PROJECT}/agents`, { agentId: "scripter" });
    expect(made.status, await made.text()).toBe(201);
    const scripted = path.join(agentStateDir(t.root, PROJECT, "scripter"), "workbenches", "demo");
    await writeDemo(scripted);
    await fs.rename(path.join(scripted, "index.ts"), path.join(scripted, "index.mjs"));
    const [refused] = await listOf(owner, `/api/projects/${PROJECT}/agents/scripter/workbenches`);
    expect(refused!.error).toContain(
      "a workbench is written in TypeScript: rename index.mjs to index.ts",
    );
  });
});

describe("an engine a plugin contributes", { timeout: 30_000 }, () => {
  it(
    "writes a load's version, reads the history and a restore, and the member's restore is under their name",
    { skip: liveEngine === null },
    async () => {
      const calls: string[] = [];
      const engine: GitEngine = {
        name: "recording",
        open: async (gitdir) => {
          const inner = await liveEngine!.open(gitdir);
          return {
            resolveHead: () => {
              calls.push("resolveHead");
              return inner.resolveHead();
            },
            listTree: (cid, pfx, opts) => {
              calls.push("listTree");
              return inner.listTree(cid, pfx, opts);
            },
            walkHistory: (opts) => {
              calls.push("walkHistory");
              return inner.walkHistory(opts);
            },
            extractTree: (opts) => {
              calls.push("extractTree");
              return inner.extractTree(opts);
            },
            commit: (c) => {
              calls.push("commit");
              return inner.commit(c);
            },
            close: () => inner.close(),
          };
        },
      };
      let cacheDir = "";
      const source: GitEngineSource = (host) => {
        cacheDir = host.cacheDir;
        return engine;
      };
      const module: ModuleDef = {
        manifest: parseManifest({
          name: "RecordingEngine",
          requires: {},
          provides: {},
          contributes: {
            "AgentStateHistoryModule.engines": [{ id: "recording.engine", name: "recording" }],
          },
          children: [],
        }),
        create: () => ({ api: {}, bind: { "recording.engine": source } }),
      };
      const plugins = new PluginHost();
      plugins.use({ specifier: "recording-engine", modules: [module], replaces: [] });
      const logged: string[] = [];
      const t = await createTestApp({ plugins, log: (line) => logged.push(line) });
      try {
        const owner = apiClient(t.app, (await provisionUser(t.app, "owner")).cookie);
        expect((await owner.post("/api/projects", { projectId: PROJECT, name: "wf" })).status).toBe(
          201,
        );
        await t.deps.agentConfigService.requireExists(PROJECT, AGENT);
        const dir = path.join(agentStateDir(t.root, PROJECT, AGENT), "workbenches", "demo");
        await writeDemo(dir);
        expect(cacheDir).toBe(path.join(t.root, "cache", "recording.engine"));
        await waitFor(() => logged.some((line) => line.includes("recording records Agent State")));

        const demo = await demoOf(owner);
        expect(calls.filter((c) => c === "commit")).toEqual(["commit"]);
        await fs.writeFile(path.join(dir, "ui", "index.html"), "<h1>demo v2</h1>");
        await owner.post(`${BASE}/demo/reload`);
        expect(
          (await owner.put("/api/me/profile", { displayName: "Ada Lovelace" })).status,
        ).toBeLessThan(300);
        const back = await owner.post(`${BASE}/demo/rollback`, { revision: demo.revision });
        expect(back.status, await back.text()).toBe(200);

        // Three writes (the load, the reload, the restore), each reading the repository's
        // objects back through the engine; how many reads a write or a walk takes is the
        // repository's business, not the contract.
        expect(calls.filter((c) => c === "commit")).toEqual(["commit", "commit", "commit"]);
        expect(calls[calls.length - 1]).toBe("commit");
        expect(calls).toContain("extractTree");
        expect(calls).toContain("walkHistory");
        const gitdir = path.join(agentDir(t.root, PROJECT, AGENT), "agent_state.git");
        const tip = await git.resolveRef({ fs: nodeFs, gitdir, ref: "HEAD" });
        const { commit } = await git.readCommit({ fs: nodeFs, gitdir, oid: tip });
        expect(commit.author.name).toBe("Ada Lovelace");
        expect(commit.message).toBe(`workbench demo @${demo.revision}\n`);
      } finally {
        await t.cleanup();
      }
    },
  );

  it("drops a workbench's in-memory page id when its Agent is deleted and recreated via HTTP", async () => {
    const t = await createTestApp();
    try {
      const owner = apiClient(t.app, (await provisionUser(t.app, "owner_page_id")).cookie);
      const created = await owner.post("/api/projects", {
        projectId: "owner_page_id-wb",
        name: "owner_page_id-wb",
      });
      expect(created.status).toBe(201);
      const agentCreated = await owner.post("/api/projects/owner_page_id-wb/agents", {
        agentId: "helper",
        name: "Helper",
      });
      expect(agentCreated.status).toBe(201);

      const dir = path.join(
        agentStateDir(t.root, "owner_page_id-wb", "helper"),
        "workbenches",
        "demo",
      );
      const base = "/api/projects/owner_page_id-wb/agents/helper/workbenches";
      await writeDemo(dir);
      const list = async () =>
        ((await (await owner.get(base)).json()) as { workbenches: Array<{ pageId?: string }> })
          .workbenches;

      const expectedServerId = (await fs.readFile(serverIdPath(t.root), "utf8")).trim();
      const [before] = await list();
      expect(before?.pageId).toMatch(/^page-\d{4}-\d{2}-\d{2}-[1-9A-HJ-NP-Za-km-z]{14}$/);
      expect(parsePageId(before!.pageId!)?.serverId).toBe(expectedServerId);
      const firstId = before!.pageId!;

      const delAgent = await owner.delete("/api/projects/owner_page_id-wb/agents/helper");
      expect(delAgent.status).toBe(202);
      const recreatedAgent = await owner.post("/api/projects/owner_page_id-wb/agents", {
        agentId: "helper",
        name: "Helper",
      });
      expect(recreatedAgent.status).toBe(201);
      await writeDemo(dir);

      const [after] = await list();
      expect(after?.pageId).toMatch(/^page-\d{4}-\d{2}-\d{2}-[1-9A-HJ-NP-Za-km-z]{14}$/);
      expect(parsePageId(after!.pageId!)?.serverId).toBe(expectedServerId);
      expect(after?.pageId).not.toBe(firstId);
    } finally {
      await t.cleanup();
    }
  });

  it("reserves Page IDs only on live Page creation, preserves them across reloads while live, and drops bindings on external removal, delete, or restart without recycling", async () => {
    let t = await createTestApp({ durableDatabase: true });
    const wb = (app: TestApp) => app.deps.tree.api<Workbenches>("WorkbenchesModule", "Workbenches");
    const countReservations = (app: TestApp): number =>
      Number(
        (
          app.deps.db.prepare("SELECT COUNT(*) AS n FROM scope_id_reservations").get() as {
            n: number;
          }
        ).n,
      );
    try {
      const login = await provisionUser(t.app, "owner_lifetime");
      let owner = apiClient(t.app, login.cookie);
      expect(
        (
          await owner.post("/api/projects", {
            projectId: "owner_lifetime-wb",
            name: "owner_lifetime-wb",
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await owner.post("/api/projects/owner_lifetime-wb/agents", {
            agentId: "helper",
            name: "Helper",
          })
        ).status,
      ).toBe(201);

      const dir = path.join(
        agentStateDir(t.root, "owner_lifetime-wb", "helper"),
        "workbenches",
        "demo",
      );
      const base = "/api/projects/owner_lifetime-wb/agents/helper/workbenches";
      const expectedServerId = (await fs.readFile(serverIdPath(t.root), "utf8")).trim();

      // 1. Disabled workbench descriptor: list/one/describe must NOT reserve any Page ID.
      await writeDemo(dir);
      await fs.writeFile(path.join(dir, ".disabled"), "");
      const listOf = async (client: ReturnType<typeof apiClient>) =>
        ((await (await client.get(base)).json()) as { workbenches: WorkbenchInfo[] }).workbenches;

      const [idle1] = await listOf(owner);
      expect(idle1?.loadedAt).toBeNull();
      expect(idle1?.pageId).toBeUndefined();
      expect((await wb(t).one("owner_lifetime-wb", "helper", "demo"))?.pageId).toBeUndefined();
      expect((await wb(t).describe("owner_lifetime-wb", "helper", "demo")).pageId).toBeUndefined();
      expect(
        ((await (await owner.get(`${base}?view=sidebar`)).json()) as { apps: unknown[] }).apps,
      ).toEqual([]);
      expect(countReservations(t)).toBe(0);

      // 2. Restart on the same durable web.db: listing/looking up the disabled workbench still writes 0 reservations.
      t = await restartTestApp(t);
      owner = apiClient(t.app, login.cookie);
      const [idleAfterRestart] = await listOf(owner);
      expect(idleAfterRestart?.loadedAt).toBeNull();
      expect(idleAfterRestart?.pageId).toBeUndefined();
      expect((await wb(t).one("owner_lifetime-wb", "helper", "demo"))?.pageId).toBeUndefined();
      expect(countReservations(t)).toBe(0);

      // 3. Enabling creates a live Page: mints 1 durable reservation and keeps the same ID while live
      //    across repeated list/one/describe and reload.
      const enableRes = await owner.put(`${base}/demo/enabled`, { enabled: true });
      expect(enableRes.status, await enableRes.clone().text()).toBe(200);
      const firstId = ((await enableRes.json()) as { workbench: WorkbenchInfo }).workbench.pageId!;
      expect(firstId).toMatch(/^page-\d{4}-\d{2}-\d{2}-[1-9A-HJ-NP-Za-km-z]{14}$/);
      expect(parsePageId(firstId)?.serverId).toBe(expectedServerId);
      expect(countReservations(t)).toBe(1);

      expect((await listOf(owner))[0]?.pageId).toBe(firstId);
      expect((await wb(t).one("owner_lifetime-wb", "helper", "demo"))?.pageId).toBe(firstId);
      expect((await wb(t).describe("owner_lifetime-wb", "helper", "demo")).pageId).toBe(firstId);
      const reloaded = await owner.post(`${base}/demo/reload`);
      expect(reloaded.status, await reloaded.clone().text()).toBe(200);
      expect(((await reloaded.json()) as { workbench: WorkbenchInfo }).workbench.pageId).toBe(
        firstId,
      );
      expect(countReservations(t)).toBe(1);

      // 3b. Reload failing inside create() keeps the serving Page ID in list/shortcuts with 0 new rows.
      const failingSrc = (msg: string) =>
        `/// <reference no-default-lib="true" />\n/// <reference lib="es2022" />\n` +
        `import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";\n` +
        `export default { modules: { Workbench: { create() { throw new Error(${JSON.stringify(msg)}); } } } } satisfies WorkbenchPackage;\n`;
      const demoShortcut = async () =>
        (
          (await (await owner.get("/api/projects/owner_lifetime-wb/app-center")).json()) as {
            shortcuts: Array<{
              agentId: string;
              workbenchId: string;
              build: string;
              error?: string;
              pageId?: string;
            }>;
          }
        ).shortcuts.find((s) => s.agentId === "helper" && s.workbenchId === "demo");
      const sidebarOf = async () =>
        (
          (await (await owner.get(`${base}?view=sidebar`)).json()) as {
            apps: Array<{ workbenchId: string; build: string; error?: string; pageId?: string }>;
          }
        ).apps;
      await fs.writeFile(path.join(dir, "index.ts"), failingSrc("reload boom"));
      const failedReload = (
        (await (await owner.post(`${base}/demo/reload`)).json()) as {
          workbench: WorkbenchInfo;
        }
      ).workbench;
      expect(failedReload.pageId).toBe(firstId);
      expect(failedReload.error).toContain("reload boom");
      expect(countReservations(t)).toBe(1);
      expect((await listOf(owner))[0]).toMatchObject({
        pageId: firstId,
        revision: failedReload.revision,
      });
      expect(await demoShortcut()).toMatchObject({
        workbenchId: "demo",
        build: "failed",
        pageId: firstId,
      });
      expect((await sidebarOf())[0]).toMatchObject({
        workbenchId: "demo",
        build: "failed",
        pageId: firstId,
      });
      expect(await (await owner.get(`${base}/demo/api/`)).json()).toMatchObject({
        greeting: "hello",
      });

      // 3c. Disabling drops firstId; failing initial boot on re-enable burns a new row but omits pageId everywhere.
      expect((await owner.put(`${base}/demo/enabled`, { enabled: false })).status).toBe(200);
      await fs.writeFile(path.join(dir, "index.ts"), failingSrc("boot boom"));
      const reenable = (
        (await (await owner.put(`${base}/demo/enabled`, { enabled: true })).json()) as {
          workbench: WorkbenchInfo;
        }
      ).workbench;
      expect(reenable.pageId).toBeUndefined();
      expect(reenable.tabs).toEqual([]);
      expect(reenable.error).toContain("boot boom");
      expect(countReservations(t)).toBe(2);
      const burnedRow = t.deps.db
        .prepare(
          "SELECT local_date, suffix FROM scope_id_reservations ORDER BY local_date ASC, suffix ASC",
        )
        .all() as Array<{ local_date: string; suffix: string }>;
      const burnedIds = new Set<string>(
        burnedRow.map((r) => formatServerPageId(r.local_date, r.suffix)),
      );
      expect(burnedIds.has(firstId)).toBe(true);
      expect((await listOf(owner))[0]?.pageId).toBeUndefined();
      expect((await wb(t).describe("owner_lifetime-wb", "helper", "demo")).pageId).toBeUndefined();
      const deadShortcut = await demoShortcut();
      expect(deadShortcut).toMatchObject({ workbenchId: "demo", build: "failed" });
      expect(deadShortcut?.pageId).toBeUndefined();
      const [deadSidebar] = await sidebarOf();
      expect(deadSidebar).toMatchObject({ workbenchId: "demo", build: "failed" });
      expect(deadSidebar?.pageId).toBeUndefined();
      expect((await owner.get(`${base}/demo/api/`)).status).toBe(503);
      expect(countReservations(t)).toBe(2);

      // 4. External removal while live drops the binding so recreating mints a fresh ID.
      await fs.rm(dir, { recursive: true, force: true });
      expect(await listOf(owner)).toEqual([]);
      await writeDemo(dir);
      const [afterExternal] = await listOf(owner);
      const secondId = afterExternal!.pageId!;
      expect(secondId).toEqual(expect.any(String));
      expect(secondId).not.toBe(firstId);

      // 5. Explicit uninstall (DELETE) + recreate mints a fresh ID and keeps prior reservations intact.
      expect((await owner.delete(`${base}/demo`)).status).toBe(204);
      await writeDemo(dir);
      const [afterDelete] = await listOf(owner);
      const thirdId = afterDelete!.pageId!;
      expect(thirdId).toEqual(expect.any(String));
      expect(thirdId).not.toBe(firstId);
      expect(thirdId).not.toBe(secondId);

      // 6. Restarting with an enabled workbench: shortcuts omit pageId and never wake it (0 new rows),
      //    then listing mints a fresh ID on its new live load and retains all old reservations.
      t = await restartTestApp(t);
      owner = apiClient(t.app, login.cookie);
      const unopenedShortcut = await demoShortcut();
      expect(unopenedShortcut).toMatchObject({ workbenchId: "demo", build: "ready" });
      expect(unopenedShortcut?.pageId).toBeUndefined();
      expect((await sidebarOf())[0]).toMatchObject({ workbenchId: "demo", build: "ready" });
      expect((await sidebarOf())[0]?.pageId).toBeUndefined();
      expect(countReservations(t)).toBe(4);
      const [afterLiveRestart] = await listOf(owner);
      const fourthId = afterLiveRestart!.pageId!;
      expect(new Set([firstId, secondId, thirdId, fourthId]).size).toBe(4);
      expect(burnedIds.has(secondId)).toBe(false);
      expect(parsePageId(fourthId)?.serverId).toBe(expectedServerId);
      expect(countReservations(t)).toBe(5);
    } finally {
      await t.cleanup();
    }
  }, 60_000);
});
