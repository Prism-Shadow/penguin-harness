/**
 * Backing up through Settings › Server › Backup & move's routes (`GET /api/admin/backup/:part`),
 * which the backup plugin's server module contributes. The App boots with the plugin loaded from
 * its sources (./plugin.ts).
 *
 * - Given a Project with keys, its backup holds the config with no key in it, and names where the
 *   keys were.
 * - Given the plugin list, its backup names each package with its version, source and Projects.
 * - Given an Agent with a vault value, its backup holds the Agent's package without the value, and
 *   names the vault's keys; the system Agent is not backed up.
 * - Given conversations, their backup holds the Trace files as they are.
 * - Given «all», the file holds the four parts, the manifest first and the summary last.
 * - Given a part the module does not know, the answer is 404.
 * - Given a member, every route is 403 `admin_required`; given the local API token an Agent's
 *   shell holds, every route — the downloads included — is 403 `human_required`.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { agentStateDir } from "@prismshadow/penguin-core";
import { ConsoleLog } from "../../src/hmr/capabilities.js";
import { createTestApp, apiClient, provisionUser, tokenClient } from "../helpers.js";
import type { TestApp } from "../helpers.js";
import { backupPlugin } from "./plugin.js";
import type {
  BackedUpAgent,
  BackedUpPlugins,
  BackedUpProject,
  BackupManifest,
  BackupSummary,
} from "./plugin.js";
import {
  AGENT,
  GROUP_KEY,
  MODEL_KEY,
  PROJECT,
  SESSION,
  VAULT_SECRET,
  admin,
  code,
  download,
  entriesOf,
  seedInstall,
  type Client,
} from "./fixtures.js";

const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);

describe("Backup & move: backing up", () => {
  let t: TestApp;
  let client: Client;
  const files: string[] = [];

  beforeEach(async () => {
    t = await createTestApp({ plugins: backupPlugin() });
    client = await admin(t);
    await seedInstall(t, client);
  });
  afterEach(async () => {
    await t.cleanup();
    for (const f of files.splice(0)) await fs.rm(path.dirname(f), { recursive: true, force: true });
  });

  const backup = async (scope: string) => {
    const file = await download(client, scope);
    files.push(file);
    return entriesOf(file);
  };

  it("backs up a Project's config with no key in it, and names where the keys were", async () => {
    const entries = await backup("projects");
    const config = text(entries.get(`projects/${PROJECT}/config.toml`));
    expect(config).toContain('model_id = "m1"');
    expect(config).not.toContain(MODEL_KEY);
    expect(config).not.toContain(GROUP_KEY);
    expect(config).not.toContain("api_key");
    const project = JSON.parse(
      text(entries.get(`projects/${PROJECT}/project.json`)),
    ) as BackedUpProject;
    expect(project).toMatchObject({ id: PROJECT, name: "Alpha" });
    expect(project.keys.sort()).toEqual(["custom › m1", "deepseek"]);
  });

  it("backs up the plugin list", async () => {
    const entries = await backup("plugins");
    const list = JSON.parse(text(entries.get("plugins/plugins.json"))) as BackedUpPlugins;
    expect(Array.isArray(list.packages)).toBe(true);
    for (const p of list.packages) expect(["registry", "archive", "link"]).toContain(p.source);
  });

  it("backs up an Agent without its vault values, and leaves the system Agent out", async () => {
    const entries = await backup("agent-state");
    const facts = JSON.parse(
      text(entries.get(`agent-state/${PROJECT}/${AGENT}.json`)),
    ) as BackedUpAgent;
    expect(facts.vaultKeys).toEqual(["TOKEN"]);
    const pkg = unzipSync(entries.get(`agent-state/${PROJECT}/${AGENT}.zip`)!);
    expect(Object.keys(pkg).some((n) => n.endsWith("agent_state/schedule/daily.toml"))).toBe(true);
    for (const data of Object.values(pkg)) expect(strFromU8(data)).not.toContain(VAULT_SECRET);
    const agents = [...entries.keys()]
      .filter((n) => n.endsWith(".json"))
      .map((n) => n.slice("agent-state/".length, -".json".length));
    expect(agents).toContain(`${PROJECT}/default_agent`);
    for (const projectId of [PROJECT, "default_project"]) {
      for (const a of await t.deps.agentService.listAgents(projectId)) {
        const system = await t.deps.agentConfigService.isSystemAgent(projectId, a.agentId);
        expect(agents.includes(`${projectId}/${a.agentId}`)).toBe(!system);
      }
    }
  });

  it("backs up conversations as their Trace files", async () => {
    const entries = await backup("traces");
    const names = [...entries.keys()].filter((n) => n.startsWith("traces/"));
    expect(names).toEqual([`traces/${PROJECT}/${AGENT}/${SESSION}/2026-12-01/1.jsonl`]);
    expect(text(entries.get(names[0]!))).toContain("Plan the launch");
  });

  it("backs up all four parts in one file, the manifest first and the summary last", async () => {
    const entries = await backup("all");
    const names = [...entries.keys()];
    expect(names[0]).toBe("backup.json");
    expect(names.at(-1)).toBe("summary.json");
    const manifest = JSON.parse(text(entries.get("backup.json"))) as BackupManifest;
    expect(manifest.parts).toEqual(["projects", "plugins", "agent-state", "traces"]);
    const summary = JSON.parse(text(entries.get("summary.json"))) as BackupSummary;
    expect(summary.leftOut).toEqual([]);
    expect(summary.counts.sessions).toBe(1);
  });

  it("answers a part it does not know with 404", async () => {
    expect(await code(client.get("/api/admin/backup/workspaces"), 404)).toBe("not_found");
  });

  it("is an admin's, and a person's", async () => {
    const member = apiClient(t.app, (await provisionUser(t.app, "member_a")).cookie);
    const token = tokenClient(t.app, t.deps.authService.localApiToken()!);
    for (const who of [member, token]) {
      const expected = who === member ? "admin_required" : "human_required";
      expect(await code(who.get("/api/admin/backup/all"), 403)).toBe(expected);
      expect(await code(who.get("/api/admin/backup/traces"), 403)).toBe(expected);
      expect(await code(who.post("/api/admin/backup/restore/plan", {}), 403)).toBe(expected);
      expect(await code(who.post("/api/admin/backup/restore/projects", {}), 403)).toBe(expected);
      expect(await code(who.post("/api/admin/backup/restore/agent-state", {}), 403)).toBe(expected);
      expect(await code(who.post("/api/admin/backup/restore/traces", {}), 403)).toBe(expected);
    }
  });
});

describe("Backup & move: process log output", () => {
  it("routes backup omission to warn, writer aborts to error, and keeps SPA GET / warning-free", async () => {
    const info: string[] = [];
    const warn: string[] = [];
    const err: string[] = [];
    const logSpy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      info.push(a.map(String).join(" "));
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => {
      warn.push(a.map(String).join(" "));
    });
    const errSpy = vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
      err.push(a.map(String).join(" "));
    });
    let webDist: string | undefined;
    let realApp: TestApp | undefined;
    try {
      webDist = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-web-"));
      await fs.writeFile(path.join(webDist, "index.html"), "<!doctype html><title>ok</title>");
      realApp = await createTestApp({
        plugins: backupPlugin(),
        config: { webDist },
        nodes: [[ConsoleLog, new ConsoleLog({ filter: "info" })]],
      });
      const c = await admin(realApp);
      await seedInstall(realApp, c);
      info.length = 0;
      warn.length = 0;
      err.length = 0;

      // Healthy GET / declines inside HttpModule and finishes as SPA 200 with zero warnings/errors.
      const spa = await realApp.app.request("http://localhost/");
      expect(spa.status).toBe(200);
      await vi.waitFor(() => {
        expect(info.some((l) => l.includes("GET / 200"))).toBe(true);
      });
      expect(warn).toEqual([]);
      expect(err).toEqual([]);

      // Real 404 remains visible in the outer app log.
      expect(await code(c.get("/api/admin/backup/workspaces"), 404)).toBe("not_found");
      await vi.waitFor(() => {
        expect(info.some((l) => l.includes("GET /api/admin/backup/workspaces 404"))).toBe(true);
      });

      // Unreadable Agent omission emits one [backup] prefix at warn severity.
      const marker = path.join(agentStateDir(realApp.root, PROJECT, AGENT), "unreadable.txt");
      await fs.writeFile(marker, "x");
      const realRead = fs.readFile.bind(fs);
      const readSpy = vi
        .spyOn(fs, "readFile")
        .mockImplementation(((
          target: Parameters<typeof fs.readFile>[0],
          opts?: Parameters<typeof fs.readFile>[1],
        ) =>
          String(target) === marker
            ? Promise.reject(new Error("simulated read failure"))
            : realRead(target, opts as never)) as typeof fs.readFile);
      try {
        const res = await c.get("/api/admin/backup/agent-state");
        expect(res.status).toBe(200);
        await res.arrayBuffer();
      } finally {
        readSpy.mockRestore();
      }

      expect(warn.filter((l) => l.includes(`${PROJECT}/${AGENT} could not be read`))).toEqual([
        `WARN  [backup] ${PROJECT}/${AGENT} could not be read: Error: simulated read failure`,
      ]);
      expect(err).toEqual([]);

      // Server-side writer failure aborts the download and logs one [backup] prefix at error severity.
      const projects = realApp.boot.tree.api<{ listAll(): unknown[] }>(
        "ProjectsModule",
        "Projects",
      );
      const listSpy = vi.spyOn(projects, "listAll").mockImplementationOnce(() => {
        throw new Error("simulated projects query failure");
      });
      try {
        const res = await c.get("/api/admin/backup/projects");
        expect(res.status).toBe(200);
        await expect(res.arrayBuffer()).rejects.toThrow();
      } finally {
        listSpy.mockRestore();
      }

      expect(err.filter((l) => l.includes("the projects backup did not finish"))).toEqual([
        "ERROR [backup] the projects backup did not finish: simulated projects query failure",
      ]);
    } finally {
      try {
        await realApp?.cleanup();
      } finally {
        if (webDist !== undefined) {
          await fs.rm(webDist, { recursive: true, force: true });
        }
        logSpy.mockRestore();
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    }
  });
});
