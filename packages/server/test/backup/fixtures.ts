/**
 * What the Backup & move suites put in an install, and how they read a backup back: through the
 * App's routes where a person would, on disk where only a file would do (a conversation's Trace,
 * an Agent's vault).
 */
import { openAsBlob } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect } from "vitest";
import { agentVaultPath, tracesDir } from "@prismshadow/penguin-core";
import { apiClient, loginAdmin } from "../helpers.js";
import type { TestApp } from "../helpers.js";
import { readTarGz, restoreApi } from "./plugin.js";
import type { RestoreApi } from "./plugin.js";

export type Client = ReturnType<typeof apiClient>;

export const PROJECT = "alpha";
export const AGENT = "helper";
export const SESSION = "session-2026-12-01-09-00-00-aaaa0001";
export const MODEL_KEY = "sk-model-secret-0001";
export const GROUP_KEY = "sk-group-secret-0002";
export const VAULT_SECRET = "vault-secret-0003";

export const admin = async (t: TestApp): Promise<Client> =>
  apiClient(t.app, (await loginAdmin(t.app)).cookie);

export async function ok<T>(pending: Response | Promise<Response>, status = 200): Promise<T> {
  const res = await pending;
  expect(res.status, await res.clone().text()).toBe(status);
  return (await res.json()) as T;
}

export async function code(pending: Response | Promise<Response>, status: number): Promise<string> {
  const res = await pending;
  expect(res.status, await res.clone().text()).toBe(status);
  return ((await res.json()) as { error: { code: string } }).error.code;
}

/** One Trace file: its session_meta, then a user prompt that is the conversation's title. */
function trace(sessionId: string, prompt: string): string {
  const meta = {
    session_id: sessionId,
    provider: "custom",
    model_id: "m1",
    model_context_window: 1000,
    system_prompt: "",
    agent_state: "/a",
    workspace: "/w",
    source: "web",
  };
  const records = [
    { type: "session_meta", payload: meta },
    { type: "model_msg", payload: { type: "text", role: "user", text: prompt } },
  ];
  const at = "2026-12-01T09:00:00.000Z";
  return records.map((r) => JSON.stringify({ timestamp: at, ...r })).join("\n") + "\n";
}

/**
 * Install A: Project `alpha` with a key on a group and on a model row, Agent `helper` in it with a
 * vault value and a scheduled task switched on, and one conversation.
 */
export async function seedInstall(t: TestApp, client: Client): Promise<void> {
  await ok(client.post("/api/projects", { projectId: PROJECT, name: "Alpha" }), 201);
  const raw = await t.deps.projectConfigService.readRaw(PROJECT);
  await t.deps.projectConfigService.writeRaw(PROJECT, {
    ...raw,
    providers: { deepseek: { api_key: GROUP_KEY } },
    models: [
      {
        provider: "custom",
        model_id: "m1",
        context_window: 200_000,
        api_key: MODEL_KEY,
        base_url: "http://localhost:9/v1",
      },
    ],
  });
  await ok(client.post(`/api/projects/${PROJECT}/agents`, { agentId: AGENT }), 201);
  const vault = agentVaultPath(t.root, PROJECT, AGENT);
  await fs.mkdir(path.dirname(vault), { recursive: true });
  await fs.writeFile(vault, `TOKEN = "${VAULT_SECRET}"\n`, { mode: 0o600 });
  await ok(
    client.post(`/api/projects/${PROJECT}/agents/${AGENT}/schedules`, {
      name: "daily",
      prompt: "Write the report",
      enabled: true,
      startAt: "2099-01-01T09:00:00.000Z",
      provider: "custom",
      modelId: "m1",
    }),
    201,
  );
  await writeTrace(t, PROJECT, AGENT, SESSION, "Plan the launch");
}

export async function writeTrace(
  t: TestApp,
  projectId: string,
  agentId: string,
  sessionId: string,
  prompt: string,
): Promise<void> {
  const dir = path.join(tracesDir(t.root, projectId, agentId), "2026-12-01");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${sessionId}_001.jsonl`), trace(sessionId, prompt));
}

/** Downloads a part's backup into a temp file. */
export async function download(client: Client, scope: string): Promise<string> {
  const res = await client.get(`/api/admin/backup/${scope}`);
  expect(res.status, res.status === 200 ? "" : await res.clone().text()).toBe(200);
  expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="PenguinHarness-/);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-file-"));
  const file = path.join(dir, `${scope}.tar.gz`);
  await fs.writeFile(file, new Uint8Array(await res.arrayBuffer()));
  return file;
}

export const opener = (file: string) => async () => (await openAsBlob(file)).stream();

/** Every entry of a backup file, by name. */
export async function entriesOf(file: string): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  for await (const entry of readTarGz(await opener(file)()))
    out.set(entry.name, await entry.bytes());
  return out;
}

/** The restore calls over an App's routes, as the page makes them. */
export function routesOf(client: Client): RestoreApi {
  return restoreApi(async <T>(_method: "POST", apiPath: string, body: unknown): Promise<T> => {
    const res = await client.post(apiPath, body);
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  });
}

/** Every archived Session the admin sees, as Settings › Archived chats lists them: group by group. */
export async function archivedSessions(
  client: Client,
): Promise<Array<{ sessionId: string; projectId: string; agentId: string; title: string | null }>> {
  const { groups } = await ok<{ groups: Array<{ projectId: string; workspace: string }> }>(
    client.get("/api/me/archived-sessions/groups"),
  );
  const rows = [];
  for (const g of groups) {
    const q = new URLSearchParams({ projectId: g.projectId, workspace: g.workspace, limit: "100" });
    const page = await ok<{
      sessions: Array<{
        sessionId: string;
        projectId: string;
        agentId: string;
        title: string | null;
      }>;
    }>(client.get(`/api/me/archived-sessions?${q}`));
    rows.push(...page.sessions);
  }
  return rows;
}
