/**
 * A command a person runs where the Agent of a conversation runs its own
 * (`/api/terminals/commands`, PRFC-0060), with real ptys and the real Session.
 *
 * - It runs in the Session's folder and inside its sandbox, and refuses to run when the sandbox
 *   cannot be kept.
 * - Only a person starts one: not the local API token, here or on a machine; not a look at it.
 * - What is read is what is run: a command with characters that cannot be seen is refused.
 * - It is its owner's: another member of the Project neither sees it nor types into it.
 * - How it ended is known after its screen is gone; what it printed is not kept.
 * - Of a conversation on a machine it runs there, through the server that fronts the machine.
 * - An archived conversation runs nothing, and one place runs one command at a time.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import type { ModuleDef } from "@prismshadow/penguin-core/kernel";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { SandboxService } from "@prismshadow/penguin-library-sandbox/service";
import { fakeMachinesNode } from "./fixtures/machines.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, tokenClient } from "./helpers.js";
import type { TestApp } from "./helpers.js";

/** Real ptys only on POSIX — see terminal-stream.test.ts for the Windows CI rationale. */
const describePty = describe.skipIf(process.platform === "win32");

const COMMANDS = "/api/terminals/commands";

interface Command {
  id: string;
  cwd: string;
  command: string;
  alive: boolean;
  exit: { exitCode: number; signal: number | null; lastOutputLines: string[] } | null;
}

/** A sandbox that lets everything through and leaves a mark on what ran in it. */
function markingSandbox(): PluginHost {
  const module: ModuleDef = {
    manifest: parseManifest({
      name: "MarkingSandbox",
      requires: {},
      provides: {},
      contributes: {
        "SandboxModule.providers": [
          { id: "marking.provider", name: "marking", dimensions: ["fs-write"] },
        ],
      },
      children: [],
    }),
    create: () => ({
      api: {},
      bind: {
        "marking.provider": {
          dimensions: ["fs-write"],
          confine: (argv: readonly string[]) => ({
            argv: ["env", "IN_SANDBOX=yes", ...argv],
            enforcement: "full" as const,
            denialSignatures: [],
            runnerFailureRules: [],
          }),
        },
      },
    }),
  };
  const host = new PluginHost();
  host.use({ specifier: "marking-sandbox", modules: [module], replaces: [] });
  return host;
}

describePty("a command run from a conversation", () => {
  let t: TestApp;
  let projectId: string;
  let owner: ReturnType<typeof apiClient>;
  let sessionId: string;
  let workspace: string;

  const json = async <T>(res: Response | Promise<Response>): Promise<T> =>
    (await (await res).json()) as T;
  const start = (command: string, key = "r1#0", by = owner) =>
    by.post(COMMANDS, { sessionId, key, command, cols: 80, rows: 24 });
  const find = (key = "r1#0", by = owner) =>
    json<{ terminal: Command | null; screen: boolean }>(
      by.get(`${COMMANDS}?${new URLSearchParams({ sessionId, key })}`),
    );
  const ended = (key?: string) =>
    vi.waitFor(
      async () => {
        const { terminal } = await find(key);
        expect(terminal?.exit).toBeTruthy();
        return terminal!;
      },
      { timeout: 15_000, interval: 50 },
    );
  const sandbox = (mode: string) =>
    owner.patch(`/api/sessions/${sessionId}`, { sandbox: { mode, network: "open" } });

  beforeEach(async () => {
    t = await createTestApp({ plugins: markingSandbox(), machines: fakeMachinesNode(() => []) });
    await t.deps.tree.api<SandboxService>("SandboxModule", "sandbox").whenReady();
    owner = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    projectId = (
      await json<{ project: { projectId: string } }>(
        owner.post("/api/projects", { projectId: "signin", name: "project" }),
      )
    ).project.projectId;
    const model = { provider: "anthropic", modelId: "claude-sonnet-4-6" };
    await owner.put(`/api/projects/${projectId}/models`, {
      defaultModel: model,
      models: [{ ...model, contextWindow: 128000 }],
    });
    const { session } = await json<{ session: { sessionId: string; workspace: string } }>(
      owner.post(`/api/projects/${projectId}/agents/default_agent/sessions`, {}),
    );
    ({ sessionId, workspace } = session);
  });
  afterEach(async () => {
    await t.cleanup();
  });

  it("runs in the Session's folder and sandbox, in a real terminal", async () => {
    await sandbox("workspace-write");
    const command = 'test -t 0 && echo "$IN_SANDBOX $PENGUIN_SESSION_ID $PWD"\nexit 3';
    const res = await start(command);
    expect(res.status).toBe(201);
    expect(await json<Command>(res)).toMatchObject({ command, cwd: workspace, alive: true });
    const { exit } = await ended();
    expect(exit).toMatchObject({ exitCode: 3 });
    expect(exit!.lastOutputLines.join("")).toBe(`yes ${sessionId} ${workspace}`);
  });

  it("does not run outside a sandbox that cannot be kept", async () => {
    await owner.patch(`/api/sessions/${sessionId}`, {
      sandbox: { mode: "workspace-write", network: "none" },
    });
    const res = await start("echo out");
    expect(res.status).toBe(409);
    expect(await json(res)).toMatchObject({ error: { code: "command_not_startable" } });
    expect(await find()).toEqual({ terminal: null, screen: false });
  });

  it("takes a person's sign-in and not the API token, here or on a machine", async () => {
    const agent = tokenClient(t.app, t.deps.authService.localApiToken()!);
    expect((await start("echo no", "r1#0", agent)).status).toBe(401);
    const there = { sessionId, key: "r1#0", command: "echo no" };
    expect((await agent.post(`/server/m1${COMMANDS}`, there)).status).toBe(403);
    expect((await agent.get("/server/m1/api/terminals/some-id/capture")).status).toBe(403);
    expect((await agent.post("/server/m1/api/%74erminals/commands", there)).status).toBe(403);
    expect((await owner.post(`/server/m1${COMMANDS}`, there)).status).toBe(503);
    expect(await find()).toEqual({ terminal: null, screen: false });
  });

  it("runs on the machine the conversation is on, for an admin and not for the API token", async () => {
    const machine = serve({ fetch: t.app.fetch, port: 0, hostname: "127.0.0.1" });
    await new Promise((resolve) => machine.once("listening", resolve));
    const link = {
      agent: new http.Agent(),
      port: (machine.address() as AddressInfo).port,
      cookie: (await loginAdmin(t.app)).cookie,
      adoptedAt: null,
      session: 1,
    };
    const hub = await createTestApp({
      machines: fakeMachinesNode(
        () => [],
        () => link,
      ),
    });
    try {
      const there = { sessionId, key: "r1#0", command: 'echo "$PWD"' };
      const agent = tokenClient(hub.app, hub.deps.authService.localApiToken()!);
      expect((await agent.post(`/server/m1${COMMANDS}`, there)).status).toBe(403);
      expect(await find()).toEqual({ terminal: null, screen: false });
      const admin = apiClient(hub.app, (await loginAdmin(hub.app)).cookie);
      expect((await admin.post(`/server/m1${COMMANDS}`, there)).status).toBe(201);
      expect((await ended()).exit!.lastOutputLines.join("")).toBe(workspace);
    } finally {
      await hub.cleanup();
      link.agent.destroy();
      machine.close();
    }
  });

  it.each([
    ["a zero-width space", "echo a\u200bb"],
    ["a turned direction", "echo \u202egnp.exe"],
    ["an escape sequence", "echo \u001b[8mhidden"],
    ["a carriage return", "rm x\recho harmless"],
    ["an invisible tag", "echo \u{e0041}"],
    ["nothing at all", " \n"],
  ])("refuses %s in a command", async (_, command) => {
    expect((await start(command)).status).toBe(400);
    expect(await find()).toEqual({ terminal: null, screen: false });
  });

  it("is its owner's alone in a shared Project", async () => {
    const other = apiClient(t.app, (await provisionUser(t.app, "other")).cookie);
    expect((await start("echo mine", "r1#0", other)).status).toBe(404);
    await owner.post(`/api/projects/${projectId}/members`, { userId: "other" });
    const { id } = await json<Command>(start("read -r word; echo got $word"));
    expect(await find("r1#0", other)).toEqual({ terminal: null, screen: false });
    for (const res of [
      await other.get(`/api/terminals/${id}/capture`),
      await other.post(`/api/terminals/${id}/keys`, { keys: "x\n", literal: true }),
      await other.delete(`/api/terminals/${id}`),
    ]) {
      expect(res.status).toBe(404);
    }
    await owner.post(`/api/terminals/${id}/keys`, { keys: "yes\n", literal: true });
    expect((await ended()).exit!.lastOutputLines).toContain("got yes");
  });

  it("runs one command at a time in one place, and says how the last one ended", async () => {
    const { id } = await json<Command>(start("sleep 60"));
    expect((await start("echo second")).status).toBe(409);
    expect((await start("echo elsewhere", "r1#1")).status).toBe(201);
    await owner.delete(`/api/terminals/${id}`);
    expect((await ended()).exit!.signal).toBeGreaterThan(0);
    expect((await start("exit 4")).status).toBe(201);
    await vi.waitFor(async () => expect((await find()).terminal!.exit?.exitCode).toBe(4), {
      timeout: 15_000,
    });
  });

  it("runs nothing in an archived conversation", async () => {
    await owner.patch(`/api/sessions/${sessionId}`, { archived: true });
    const res = await start("echo late");
    expect(res.status).toBe(409);
    expect(await json(res)).toMatchObject({ error: { code: "session_archived" } });
  });
});
