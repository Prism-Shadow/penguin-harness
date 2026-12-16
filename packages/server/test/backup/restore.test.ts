/**
 * Restoring through Settings › Server › Backup & move: a backup downloaded from install A and
 * replayed into install B by the client driver the page and the CLI share, against B's routes
 * (the plugin's restore routes and the host's own Project creation and plugin install).
 *
 * - Given everything restored on a fresh install, the Project arrives with its models and no key,
 *   with a to-do naming where keys go; the Agent is listed without a restart, with its scheduled
 *   task switched off and its vault keys named as a to-do; the conversation opens with its title
 *   from Archived chats.
 * - Given the conversations restored twice, the second adds nothing.
 * - Given Replace on a Project that is here, its models are replaced and the key entered here and
 *   its plugin table stay; a default Workspace folder this computer lacks is dropped as a to-do.
 * - Given Replace on an Agent that is here, its conversations and vault stay, and its State before
 *   is kept as a snapshot.
 * - Given an Agent whose Project is not here, or conversations whose Agent is not, they are
 * skipped and nothing lands.
 * - Given a config the host cannot read, the Project restore is 400 `invalid_config` and nothing
 *   is written.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentVaultPath, snapshotsDir, tracesDir } from "@prismshadow/penguin-core";
import { createTestApp } from "../helpers.js";
import type { TestApp } from "../helpers.js";
import { backupPlugin, planRestore, runRestore, scanBackup } from "./plugin.js";
import type { BackupScope } from "./plugin.js";
import {
  AGENT,
  GROUP_KEY,
  MODEL_KEY,
  PROJECT,
  SESSION,
  admin,
  archivedSessions,
  code,
  download,
  ok,
  opener,
  routesOf,
  seedInstall,
  writeTrace,
  type Client,
} from "./fixtures.js";

type Row = Record<string, unknown>;

describe("Backup & move: restoring", () => {
  let a: TestApp;
  let b: TestApp;
  let fromA: Client;
  let toB: Client;
  const files: string[] = [];

  beforeEach(async () => {
    a = await createTestApp({ plugins: backupPlugin() });
    b = await createTestApp({ plugins: backupPlugin() });
    fromA = await admin(a);
    toB = await admin(b);
    await seedInstall(a, fromA);
  });
  afterEach(async () => {
    await a.cleanup();
    await b.cleanup();
    for (const f of files.splice(0)) await fs.rm(path.dirname(f), { recursive: true, force: true });
  });

  async function restore(scope: BackupScope, opts: { replace?: boolean; into?: Client } = {}) {
    const file = await download(fromA, scope);
    files.push(file);
    const api = routesOf(opts.into ?? toB);
    const scanned = await scanBackup(opener(file), scope);
    const plan = await planRestore(api, scanned);
    const result = await runRestore({
      api,
      open: opener(file),
      scanned,
      plan,
      replace: opts.replace ?? false,
    });
    expect(result.failures).toEqual([]);
    return { plan, result };
  }

  it("restores everything onto a fresh install", async () => {
    const { result } = await restore("all");
    // The created Project's default Agent and helper: the host's fresh default Agent is replaced.
    expect(result.added).toMatchObject({ projects: 1, agents: 2, sessions: 1 });

    const raw = await b.deps.projectConfigService.readRaw(PROJECT);
    expect((raw.models as Row[]).map((m) => m.model_id)).toContain("m1");
    expect(JSON.stringify(raw)).not.toContain(MODEL_KEY);
    expect(JSON.stringify(raw)).not.toContain(GROUP_KEY);
    expect(result.todo).toContainEqual({
      kind: "api_keys",
      projectId: PROJECT,
      keys: expect.arrayContaining(["deepseek", "custom › m1"]),
    });

    const agents = await ok<{ agents: Array<{ agentId: string }> }>(
      toB.get(`/api/projects/${PROJECT}/agents`),
    );
    expect(agents.agents.map((x) => x.agentId)).toContain(AGENT);
    const schedules = await ok<{ schedules: Array<{ name: string; enabled: boolean }> }>(
      toB.get(`/api/projects/${PROJECT}/agents/${AGENT}/schedules`),
    );
    expect(schedules.schedules).toMatchObject([{ name: "daily", enabled: false }]);
    expect(result.todo).toContainEqual({
      kind: "schedules_off",
      projectId: PROJECT,
      agentId: AGENT,
      count: 1,
    });
    expect(result.todo).toContainEqual({
      kind: "vault",
      projectId: PROJECT,
      agentId: AGENT,
      keys: ["TOKEN"],
    });
    await expect(fs.access(agentVaultPath(b.root, PROJECT, AGENT))).rejects.toThrow();

    expect(await archivedSessions(toB)).toMatchObject([
      { sessionId: SESSION, projectId: PROJECT, agentId: AGENT, title: "Plan the launch" },
    ]);
    const messages = await toB.get(`/api/sessions/${SESSION}/messages?tailLimit=20`);
    expect(messages.status).toBe(200);
    expect(await messages.text()).toContain("Plan the launch");
  });

  it("adds nothing when the conversations are restored twice", async () => {
    await restore("projects");
    await restore("agent-state");
    expect((await restore("traces")).result.added.sessions).toBe(1);
    const again = await restore("traces");
    expect(again.result.added.sessions).toBe(0);
    expect(again.result.sessionsPresent).toBe(1);
  });

  it("replaces a Project's models and keeps the key entered here and its plugin table", async () => {
    await restore("projects");
    const here = await b.deps.projectConfigService.readRaw(PROJECT);
    await b.deps.projectConfigService.writeRaw(PROJECT, {
      ...here,
      providers: { deepseek: { api_key: "sk-entered-on-b" } },
      plugins: { shared: { "@acme/tool": "^1.0.0" } },
      default_chat: { workspace: "/no/such/folder/on/this/computer" },
    });
    const backedUp = await a.deps.projectConfigService.readRaw(PROJECT);
    await a.deps.projectConfigService.writeRaw(PROJECT, {
      ...backedUp,
      default_chat: { workspace: "/no/such/folder/on/this/computer" },
      models: [
        ...(backedUp.models as Row[]),
        {
          provider: "custom",
          model_id: "m2",
          context_window: 1000,
          base_url: "http://localhost:9/v1",
        },
      ],
    });

    const kept = await restore("projects");
    expect(kept.result.replaced.projects).toBe(0);
    expect(
      ((await b.deps.projectConfigService.readRaw(PROJECT)).models as Row[]).map((m) => m.model_id),
    ).not.toContain("m2");

    const replaced = await restore("projects", { replace: true });
    // alpha and the default Project, both here.
    expect(replaced.result.replaced.projects).toBe(2);
    const after = await b.deps.projectConfigService.readRaw(PROJECT);
    expect((after.models as Row[]).map((m) => m.model_id)).toContain("m2");
    expect((after.providers as Record<string, Row>).deepseek?.api_key).toBe("sk-entered-on-b");
    expect(after.plugins).toEqual({ shared: { "@acme/tool": "^1.0.0" } });
    expect((after.default_chat as Row | undefined)?.workspace).toBeUndefined();
    expect(replaced.result.todo).toContainEqual({ kind: "default_workspace", projectId: PROJECT });
    expect(JSON.stringify(after)).not.toContain(GROUP_KEY);
  });

  it("replaces an Agent's State and keeps its conversations, its vault and a snapshot", async () => {
    await restore("projects");
    await restore("agent-state");
    const vault = agentVaultPath(b.root, PROJECT, AGENT);
    await fs.mkdir(path.dirname(vault), { recursive: true });
    await fs.writeFile(vault, 'TOKEN = "entered-on-b"\n');
    const local = "session-2026-12-02-09-00-00-bbbb0002";
    await writeTrace(b, PROJECT, AGENT, local, "A conversation on B");

    const { plan, result } = await restore("agent-state", { replace: true });
    expect(result.replaced.agents).toBe(plan.agents!.filter((x) => x.action === "replace").length);
    expect(plan.agents).toContainEqual(
      expect.objectContaining({ agentId: AGENT, action: "replace" }),
    );
    expect(await fs.readFile(vault, "utf8")).toContain("entered-on-b");
    expect((await fs.readdir(snapshotsDir(b.root, PROJECT, AGENT))).length).toBeGreaterThan(0);
    const traceFile = path.join(
      tracesDir(b.root, PROJECT, AGENT),
      "2026-12-01",
      `${local}_001.jsonl`,
    );
    expect(await fs.readFile(traceFile, "utf8")).toContain("A conversation on B");
  });

  it("skips an Agent and conversations whose Project is not here", async () => {
    const agents = await restore("agent-state");
    expect(agents.result.added.agents).toBe(0);
    expect(agents.result.skipped.map((s) => s.reason)).toContain("project_missing");
    const traces = await restore("traces");
    expect(traces.result.added.sessions).toBe(0);
    expect(traces.result.skipped.map((s) => s.reason)).toContain("agent_missing");
    expect(await archivedSessions(toB)).toEqual([]);
  });

  it("refuses a config the host cannot read and writes nothing", async () => {
    await restore("projects");
    const before = await b.deps.projectConfigService.readRaw(PROJECT);
    const refused = await code(
      toB.post("/api/admin/backup/restore/projects", {
        project: { id: PROJECT, name: "Alpha", ownerId: "admin", keys: [] },
        config: "models = [ { provider = 1 } ]\n",
      }),
      400,
    );
    expect(refused).toBe("invalid_config");
    expect(await b.deps.projectConfigService.readRaw(PROJECT)).toEqual(before);
  });
});
