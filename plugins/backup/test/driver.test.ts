/**
 * The restore driver the page and the CLI share, replaying real backup files against one fake: the
 * server's restore calls.
 *
 * - Given an all-parts file, it replays in the file's order: the Project (created first when the
 *   plan adds it), the plugin installs, the Agent, then the conversations. An Agent of a Project
 *   the replay created is sent to replace what the host provisioned there, and counts as added.
 * - Given something already here, it is kept unless Replace is chosen; with Replace, the Project's
 *   config is written and the Agent's State replaced, and nothing is created.
 * - Given conversations the plan says are here, they are not sent.
 * - Given a call that fails, the item is recorded with the server's words and the replay goes on.
 * - Given Stop, nothing further is sent, and the result says it stopped.
 * - Given a per-part restore of an all-parts file, only that part is sent.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RestoreApi } from "../src/restore-api.js";
import { planRestore, runRestore, scanBackup } from "../src/restore-driver.js";
import type { RestorePlan, RestorePlanRequest } from "../src/types.js";
import { backupEntries, opener, tempDir, writeBackupFile } from "./helpers/backup-file.js";

let dir: string;
let file: string;

const trace = (session: string, index: number) => ({
  name: `traces/alpha/helper/${session}/2026-12-01/${index}.jsonl`,
  body: `{"session":"${session}","index":${index}}\n`,
});

beforeEach(async () => {
  dir = await tempDir();
  file = path.join(dir, "PenguinHarness-backup.tar.gz");
  await writeBackupFile(
    file,
    backupEntries(
      ["projects", "plugins", "agent-state", "traces"],
      [
        {
          name: "projects/alpha/project.json",
          body: JSON.stringify({ id: "alpha", name: "Alpha", ownerId: "admin", keys: ["openai"] }),
        },
        { name: "projects/alpha/config.toml", body: 'name = "Alpha"\n' },
        {
          name: "plugins/plugins.json",
          body: JSON.stringify({
            packages: [
              { name: "@acme/tool", version: "1.2.3", source: "registry", projects: ["alpha"] },
            ],
          }),
        },
        {
          name: "agent-state/alpha/helper.json",
          body: JSON.stringify({
            projectId: "alpha",
            agentId: "helper",
            name: "Helper",
            vaultKeys: [],
          }),
        },
        { name: "agent-state/alpha/helper.zip", body: new Uint8Array([0x50, 0x4b, 1, 2, 3]) },
        trace("s-one", 1),
        trace("s-one", 2),
        trace("s-two", 1),
      ],
    ),
  );
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

/** The fake server: what it was asked, in order, and the plan it answers. */
function fakeServer(plan: (req: RestorePlanRequest) => RestorePlan, fail: string[] = []) {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  const answer = async <T>(name: string, body: unknown, value: T): Promise<T> => {
    calls.push(name);
    bodies.push(body);
    if (fail.includes(name)) throw new Error(`${name} refused`);
    return value;
  };
  const api: RestoreApi = {
    plan: async (req) => plan(req),
    createProject: (projectId) => answer(`createProject ${projectId}`, null, {}),
    restoreProject: (body) =>
      answer(`restoreProject ${body.project.id}`, body, { result: "replaced" as const, todo: [] }),
    installPlugin: (projectId, specifier) =>
      answer(`install ${specifier} in ${projectId}`, null, {}),
    restoreAgent: (body) =>
      answer(`restoreAgent ${body.agent.agentId}${body.replace ? " replace" : ""}`, body, {
        result: body.replace ? ("replaced" as const) : ("added" as const),
        todo: [],
      }),
    restoreTraces: (body) =>
      answer(
        `traces ${body.sessions.map((s) => `${s.sessionId}:${s.files.length}`).join(",")}`,
        body,
        {
          imported: body.sessions.length,
          skipped: [],
        },
      ),
  };
  return { api, calls, bodies };
}

/** Everything is missing here. */
const allNew = (req: RestorePlanRequest): RestorePlan => ({
  projects: req.projects?.map((p) => ({ id: p.id, name: p.name, action: "add" })),
  plugins: req.plugins?.map((p) => ({
    name: p.name,
    version: p.version,
    action: "add",
    installs: [{ projectId: "alpha", specifier: `${p.name}@${p.version}` }],
  })),
  agents: req.agents?.map((a) => ({ ...a, action: "add" })),
  traces: req.traces?.map((t) => ({ ...t, action: "add", present: [] })),
});

/** The Project and the Agent are here, and one conversation. */
const allHere = (req: RestorePlanRequest): RestorePlan => ({
  projects: req.projects?.map((p) => ({ id: p.id, name: p.name, action: "replace" })),
  plugins: [],
  agents: req.agents?.map((a) => ({ ...a, action: "replace" })),
  traces: req.traces?.map((t) => ({ ...t, action: "add", present: ["s-one"] })),
});

async function restore(
  scope: "all" | "traces" | "projects",
  server: ReturnType<typeof fakeServer>,
  opts: { replace?: boolean; signal?: AbortSignal } = {},
) {
  const scanned = await scanBackup(opener(file), scope);
  const plan = await planRestore(server.api, scanned);
  return runRestore({
    api: server.api,
    open: opener(file),
    scanned,
    plan,
    replace: opts.replace ?? false,
    ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
  });
}

describe("the restore driver", () => {
  it("replays a whole backup in the file's order, creating a missing Project first", async () => {
    const server = fakeServer(allNew);
    const result = await restore("all", server);
    expect(server.calls).toEqual([
      "createProject alpha",
      "restoreProject alpha",
      "install @acme/tool@1.2.3 in alpha",
      "restoreAgent helper replace",
      "traces s-one:2,s-two:1",
    ]);
    expect(result.added).toEqual({ projects: 1, plugins: 1, agents: 1, sessions: 2 });
    expect(result.replaced).toEqual({ projects: 0, agents: 0 });
  });

  it("keeps what is already here unless Replace is chosen, and sends no present conversation", async () => {
    const kept = fakeServer(allHere);
    const keptResult = await restore("all", kept);
    expect(kept.calls).toEqual(["traces s-two:1"]);
    expect(keptResult.skipped.map((s) => s.reason)).toEqual(["present", "present"]);
    expect(keptResult.sessionsPresent).toBe(1);

    const replaced = fakeServer(allHere);
    const replacedResult = await restore("all", replaced, { replace: true });
    expect(replaced.calls).toEqual([
      "restoreProject alpha",
      "restoreAgent helper replace",
      "traces s-two:1",
    ]);
    expect(replacedResult.replaced).toEqual({ projects: 1, agents: 1 });
  });

  it("records a failed item with the server's words and goes on", async () => {
    const server = fakeServer(allNew, ["install @acme/tool@1.2.3 in alpha"]);
    const result = await restore("all", server);
    expect(result.failures).toEqual([
      { part: "plugins", name: "@acme/tool", message: "install @acme/tool@1.2.3 in alpha refused" },
    ]);
    expect(server.calls.at(-1)).toBe("traces s-one:2,s-two:1");
    expect(result.added.agents).toBe(1);
  });

  it("sends nothing further once stopped, and says so", async () => {
    const stop = new AbortController();
    const server = fakeServer(allNew);
    const original = server.api.restoreProject;
    server.api.restoreProject = async (body) => {
      const answer = await original(body);
      stop.abort();
      return answer;
    };
    const result = await restore("all", server, { signal: stop.signal });
    expect(server.calls).toEqual(["createProject alpha", "restoreProject alpha"]);
    expect(result.stopped).toBe(true);
    expect(result.added.projects).toBe(1);
  });

  it("sends only the chosen part of an all-parts file", async () => {
    const server = fakeServer(allNew);
    await restore("traces", server);
    expect(server.calls).toEqual(["traces s-one:2,s-two:1"]);
  });
});
