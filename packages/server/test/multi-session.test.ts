/**
 * Multi-session mode on the real platform tree: `penguin worker …` as an Agent runs it in its
 * Session, and the board's routes, with a loopback model.
 *
 * - A worker starts with the conversation's Agent, model, approval mode and sandbox, in the folder
 *   named, under its title; it has not run yet, and only the conversation's first brings the board.
 * - A folder that is not there, and a worker that wants workers of its own, are refused, and no
 *   Session is left behind.
 * - What a worker reports is what the board shows; one that ends without a report reads so, and a
 *   refused request reads failed with the model's reason.
 * - One that waits for an approval reads so, and Stop ends its run, not the conversation's.
 * - After a restart in the middle of a run the board still has the worker and says it was cut off.
 * - The user's tick lasts until the worker runs again.
 * - The question offers the folders worked in and not the temporary ones.
 * - A Project whose Agents do not have the mode notices nothing of the plugin: its conversations
 *   run as before, are told nothing about workers, and get no files and no board.
 * - Another person sees none of it, and a Session they may not open reads as absent.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readPluginTable, scratchpadDir } from "@prismshadow/penguin-core";
import { moduleDefOf } from "@prismshadow/penguin-core/kernel";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { MultiSessionModule } from "../../../plugins/multi-session/src/server/module.js";
import type { WorkerView, WorkersResponse } from "../../../plugins/multi-session/src/types.js";
import type { PluginCliCommandRunResponse } from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser, restartTestApp, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM } from "./live-session.js";
import type { MockLLM, MockReply } from "./live-session.js";

const PACKAGE = "@penguinharness/multi-session";
const PLUGIN_DIR = path.resolve(import.meta.dirname, "../../../plugins/multi-session");

function plugin(): PluginHost {
  const table = readPluginTable(PLUGIN_DIR);
  if (table === null) throw new Error(`${PLUGIN_DIR} has no ifaces.json: build the plugin first`);
  const host = new PluginHost();
  host.use({
    specifier: PACKAGE,
    modules: [moduleDefOf(MultiSessionModule, { manifests: table.manifests })],
    replaces: [],
    ifaces: table.ifaces,
  });
  return host;
}

describe("multi-session mode", { timeout: 40_000 }, () => {
  let t: TestApp;
  let mock: MockLLM;
  let cookie: string;
  let stranger: string;
  let projectId: string;
  let folder: string;
  const script: MockReply[] = [];
  /** Held over the next request's answer, when set. */
  let gate: Promise<void> | undefined;

  const boot = () => ({ plugins: plugin(), titles: { maybeGenerate: () => {} } });

  beforeAll(async () => {
    mock = await startMockLLM(
      () => script.shift() ?? "Done.",
      () => {
        const held = gate;
        gate = undefined;
        return held;
      },
    );
    t = await createTestApp({ ...boot(), durableDatabase: true });
    const person = await provisionUser(t.app, "ada");
    cookie = person.cookie;
    stranger = (await provisionUser(t.app, "stranger")).cookie;
    projectId = `${person.user.userId}-default_project`;
    folder = path.join(t.root, "shop");
    await fs.mkdir(folder);
    const models = await api().put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
      models: [
        {
          provider: "custom",
          modelId: MOCK_MODEL_ID,
          apiKey: "sk-mock",
          baseUrl: mock.url,
          contextWindow: 200_000,
        },
      ],
    });
    expect(models.status).toBe(200);
  });
  afterAll(async () => {
    await t.deps.manager.shutdown();
    await t.cleanup();
    await mock.close();
  });

  const api = () => apiClient(t.app, cookie);
  const conversation = async (over: Record<string, unknown> = {}): Promise<string> => {
    const res = await api().post(`/api/projects/${projectId}/agents/default_agent/sessions`, {
      approvalMode: "allow-all",
      ...over,
    });
    expect(res.status, await res.clone().text()).toBeLessThan(300);
    return ((await res.json()) as { session: { sessionId: string } }).session.sessionId;
  };
  const worker = async (sessionId: string, ...args: string[]) => {
    const res = await api().post("/api/cli/commands/run", {
      package: PACKAGE,
      prog: "penguin",
      args: ["worker", ...args],
      language: "en",
      projectId,
      sessionId,
    });
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as PluginCliCommandRunResponse;
  };
  const newWorker = async (sessionId: string, title = "Fix the cart") => {
    const { stdout, stderr } = await worker(
      sessionId,
      "new",
      "--workspace",
      folder,
      "--title",
      title,
    );
    const id = /\/chat\/([^)\s]+)/.exec(stdout)?.[1];
    expect(id, stderr).toBeDefined();
    return { id: id!, stdout };
  };
  const send = async (sessionId: string, text = "Do it.") => {
    const res = await api().post(`/api/sessions/${sessionId}/tasks`, {
      input: [{ type: "text", text }],
    });
    expect(res.status, await res.clone().text()).toBeLessThan(300);
  };
  const board = async (sessionId: string): Promise<WorkerView[]> => {
    const res = await api().get(`/api/sessions/${sessionId}/workers`);
    expect(res.status, await res.clone().text()).toBe(200);
    return ((await res.json()) as WorkersResponse).workers;
  };
  const reaches = (sessionId: string, state: string) =>
    expect.poll(async () => (await board(sessionId))[0]?.state, { timeout: 20_000 }).toBe(state);

  it("starts a worker with the conversation's own rights, in the folder named", async () => {
    const chat = await conversation({ approvalMode: "always-ask" });
    const first = await newWorker(chat);
    const second = await newWorker(chat, "Write the notes");
    const row = t.deps.sessionsRepo.findById(first.id)!;
    const from = t.deps.sessionsRepo.findById(chat)!;
    expect(row).toMatchObject({
      agentId: from.agentId,
      modelId: from.modelId,
      approvalMode: "always-ask",
      title: "Fix the cart",
    });
    expect(row.sandbox).toEqual(from.sandbox);
    expect(row.workspace).toBe(await fs.realpath(folder));
    expect(first.stdout).toContain("<Sessions />");
    expect(second.stdout).not.toContain("<Sessions />");
    expect((await board(chat)).map(({ title, state }) => [title, state])).toEqual([
      ["Fix the cart", "new"],
      ["Write the notes", "new"],
    ]);
  });

  it("refuses a folder that is not there and a worker's own workers, leaving no Session", async () => {
    const chat = await conversation();
    const { id } = await newWorker(chat);
    const before = t.deps.sessionsRepo.listByProject(projectId).length;
    const missing = await worker(
      chat,
      "new",
      "--workspace",
      path.join(folder, "nowhere"),
      "--title",
      "x",
    );
    expect(missing).toMatchObject({ exitCode: 2 });
    expect(missing.stderr).toContain("nowhere");
    const nested = await worker(id, "new", "--workspace", folder, "--title", "x");
    expect(nested).toMatchObject({ exitCode: 1 });
    expect(t.deps.sessionsRepo.listByProject(projectId)).toHaveLength(before);
  });

  it("shows what the worker reports, and says when it reported nothing", async () => {
    const chat = await conversation();
    const { id } = await newWorker(chat);
    await send(id);
    await reaches(chat, "unreported");

    await worker(id, "report", "question", "Round up", "or down?");
    expect(await board(chat)).toMatchObject([{ state: "question", line: "Round up or down?" }]);
    expect((await worker(chat, "report", "done", "x")).exitCode).toBe(1);
  });

  it("shows why a run failed", async () => {
    const chat = await conversation();
    const { id } = await newWorker(chat);
    script.push({ refuse: { message: "No such model here", status: 404 } });
    await send(id);
    await reaches(chat, "failed");
    expect((await board(chat))[0]?.line).toContain("No such model here");
  });

  it("shows a waiting approval, and Stop ends that run", async () => {
    const chat = await conversation({ approvalMode: "always-ask" });
    const { id } = await newWorker(chat);
    script.push({ toolUse: { id: "toolu_ls", name: "exec_command", input: { cmd: "ls" } } });
    await send(id);
    await reaches(chat, "approval");
    expect((await api().post(`/api/sessions/${chat}/workers/${id}/stop`)).status).toBe(204);
    await reaches(chat, "stopped");
    expect(t.deps.manager.pendingApprovalCount(id)).toBe(0);
  });

  it("keeps the user's tick until the worker runs again", async () => {
    const chat = await conversation();
    const { id } = await newWorker(chat);
    await send(id);
    await reaches(chat, "unreported");
    expect((await api().post(`/api/sessions/${chat}/workers/${id}/checked`)).status).toBe(204);
    expect(await board(chat)).toMatchObject([{ state: "checked" }]);
    await send(id, "One more thing.");
    await reaches(chat, "unreported");
  });

  it("offers the folders worked in, and not the temporary ones", async () => {
    const chat = await conversation();
    await newWorker(chat);
    const temporary = t.deps.sessionsRepo.findById(chat)!.workspace;
    const { stdout } = await worker(chat, "ask", "Fix the cart", "Write the notes");
    expect(stdout).toContain(path.basename(folder));
    expect(stdout).not.toContain(path.basename(temporary));
  });

  it("offers no private folder of a background agent", async () => {
    const chat = await conversation();
    const row = t.deps.sessionsRepo.findById(chat)!;
    const mine = path.join(scratchpadDir(t.root, projectId, row.agentId), chat, "workspace-1");
    await fs.mkdir(mine, { recursive: true });
    await conversation({ workspace: mine });
    await conversation({ workspace: folder });
    const { stdout } = await worker(chat, "ask", "Fix the cart");
    expect(stdout).toContain(path.basename(folder));
    expect(stdout).not.toContain("workspace-1");
  });

  it("leaves a Project alone whose Agents do not have the mode", async () => {
    const chat = await conversation();
    const row = t.deps.sessionsRepo.findById(chat)!;
    const asked = mock.requests.length;
    await send(chat, "Hello.");
    await waitFor(
      () => t.deps.manager.statusOf(chat) === "idle" && mock.requests.length > asked,
      20_000,
    );
    expect(mock.requests).toHaveLength(asked + 1);
    expect(JSON.stringify(mock.requests.at(-1))).not.toMatch(/multi-session|penguin worker/);
    expect(await board(chat)).toEqual([]);
    const scratchpad = path.join(scratchpadDir(t.root, projectId, row.agentId), chat);
    expect(await fs.readdir(scratchpad).catch(() => [])).not.toContain("multi-session");
  });

  it("is nobody else's to see", async () => {
    const chat = await conversation();
    const { id } = await newWorker(chat);
    const other = apiClient(t.app, stranger);
    expect((await other.get(`/api/sessions/${chat}/workers`)).status).toBe(404);
    expect((await other.post(`/api/sessions/${chat}/workers/${id}/stop`)).status).toBe(404);
  });

  it("finds a worker after a restart and says that its run was cut off", async () => {
    const chat = await conversation();
    const { id } = await newWorker(chat);
    let release!: () => void;
    gate = new Promise<void>((resolve) => (release = resolve));
    const asked = mock.requests.length;
    await send(id);
    await waitFor(() => mock.requests.length > asked, 20_000);
    await reaches(chat, "working");
    t = await restartTestApp(t, boot());
    release();
    expect(await board(chat)).toMatchObject([{ id, title: "Fix the cart", state: "cut_off" }]);
  });
});
