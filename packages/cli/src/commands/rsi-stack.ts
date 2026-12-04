/**
 * Local RSI stack orchestration for `penguin rsi up|status|down`.
 * Pure orchestration with injectable effects; no workspace package imports.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface LocalRsiHandoff {
  version: 1;
  l3_url: string;
  console_token: string;
  project_id: string;
  agent_id: string | null;
  source_id: string;
  driver: "codex" | "penguin";
  updated_at: string;
}

interface LocalL2Credentials {
  version: 1;
  source_id: string;
  ingest_token: string;
  control_token: string;
  updated_at: string;
}

interface RsiServerLock {
  pid: number;
  port: number;
  host: string;
  startedAt: string;
}

export interface RsiUpOptions {
  driver?: "codex" | "penguin";
  projectId?: string;
  agentId?: string;
  sourceId?: string;
  l3Port?: number;
  l2Port?: number;
  l3DataDir?: string;
  l2StateDir?: string;
  codexHome?: string;
  installHooks?: boolean;
  handoffFile?: string;
}

export interface RsiStackEffects {
  fetch: typeof fetch;
  spawnDetached: (req: {
    command: string;
    args: string[];
    env: NodeJS.ProcessEnv;
    logFile: string;
    shell?: boolean;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  killPid: (pid: number, signal?: NodeJS.Signals | 0) => void;
  isPidAlive: (pid: number) => boolean;
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
  resolveBinary: (kind: "server" | "adapter") => { command: string; prefixArgs: string[] };
  env: NodeJS.ProcessEnv;
  homedir: () => string;
  platform: NodeJS.Platform;
  readTextFile: (filePath: string) => Promise<string | null>;
  writeFileAtomic: (filePath: string, content: string) => Promise<void>;
  mkdir: (dir: string) => Promise<void>;
}

export interface RsiUpResult {
  ok: boolean;
  l3_url: string;
  l2_url: string;
  project_id: string;
  source_id: string;
  agent_id: string | null;
  driver: "codex" | "penguin";
  handoff_file: string;
  l3: { status: "already_running" | "started" | "not_started"; healthy: boolean };
  l2: { status: "already_running" | "started" | "not_started"; healthy: boolean };
  hooks?: { status: "installed" | "skipped" | "failed"; detail?: string };
  active_skills?: number;
  detail?: string;
}

export interface RsiStatusResult {
  l3: { healthy: boolean; pid: number | null; port: number | null };
  l2: { healthy: boolean; pid: number | null; port: number | null };
  handoff: { present: boolean; valid: boolean };
  l3_url: string;
  l2_url: string;
  source_id: string;
  project_id: string;
  agent_id: string | null;
  driver: "codex" | "penguin";
  active_skills?: number;
  session_count?: number;
}

export interface RsiDownResult {
  ok: boolean;
  l3_stopped: boolean;
  l2_stopped: boolean;
  detail?: string;
}

const HEALTH_TIMEOUT_MS = 15_000;
const STOP_TIMEOUT_MS = 15_000;
const CONSOLE_SCOPES = [
  "experiment:read",
  "experiment:run",
  "sources:manage",
  "skills:deploy_approved",
  "skills:rollback",
] as const;

const CONTROL_SCOPES = [
  "control:read",
  "skills:write",
  "hooks:read",
  "hooks:manage",
  "eval:run",
] as const;

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

export function resolveRsiBinary(kind: "server" | "adapter"): {
  command: string;
  prefixArgs: string[];
} {
  const envKey = kind === "server" ? "PENGUIN_RSI_SERVER_BIN" : "PENGUIN_RSI_ADAPTER_BIN";
  const envOverride = process.env[envKey]?.trim();
  if (envOverride) {
    return scriptOrExecutable(envOverride);
  }
  const pkg = kind === "server" ? "rsi-server" : "rsi-adapter";
  const candidates = [
    path.join(moduleDir, "..", "..", "..", pkg, "dist", "bin.js"),
    path.join(moduleDir, "..", "..", pkg, "dist", "bin.js"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return { command: process.execPath, prefixArgs: [candidate] };
    }
  }
  const name = kind === "server" ? "penguin-rsi-server" : "penguin-rsi-adapter";
  return { command: name, prefixArgs: [] };
}

function scriptOrExecutable(target: string): { command: string; prefixArgs: string[] } {
  if (target.endsWith(".js") || target.endsWith(".mjs") || target.endsWith(".cjs")) {
    return { command: process.execPath, prefixArgs: [target] };
  }
  return { command: target, prefixArgs: [] };
}

function defaultL3DataDir(fx: RsiStackEffects): string {
  const fromEnv = fx.env.RSI_SERVER_HOME?.trim();
  if (fromEnv) return fromEnv;
  return path.join(fx.homedir(), ".penguin", "rsi-server");
}

function resolveHandoffFile(
  l3DataDir: string,
  handoffFile: string | undefined,
  env: NodeJS.ProcessEnv,
): string {
  if (handoffFile?.trim()) return handoffFile.trim();
  const fromEnv = env.PENGUIN_RSI_HANDOFF_FILE?.trim();
  if (fromEnv) return fromEnv;
  return path.join(l3DataDir, "workbench-handoff.json");
}

function loopbackL3Url(port: number): string {
  return `http://127.0.0.1:${port}`;
}

function loopbackL2Url(port: number): string {
  return `http://127.0.0.1:${port}`;
}

function parseServerLock(text: string): RsiServerLock | null {
  try {
    const parsed = JSON.parse(text) as Partial<RsiServerLock>;
    if (
      typeof parsed.pid !== "number" ||
      typeof parsed.port !== "number" ||
      typeof parsed.host !== "string"
    ) {
      return null;
    }
    return {
      pid: parsed.pid,
      port: parsed.port,
      host: parsed.host,
      startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : "",
    };
  } catch {
    return null;
  }
}

function readAdapterLockPid(text: string): number | null {
  const pid = Number(text.trim());
  if (!Number.isInteger(pid) || pid <= 0) return null;
  return pid;
}

type ExpectedServiceHealth =
  { service: "rsi-server" } | { service: "rsi-adapter"; harnessType?: "codex" | "penguin" };

const DEFAULT_HOOK_INSTALLS = [
  { hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" as const } },
  { hook_id: "session-end", event: "SessionEnd", delivery: { mode: "local_buffer" as const } },
] as const;

async function probeServiceHealth(
  url: string,
  expected: ExpectedServiceHealth,
  fx: RsiStackEffects,
): Promise<"healthy" | "wrong_service" | "down"> {
  try {
    const res = await fx.fetch(url, { signal: AbortSignal.timeout(2_000) });
    if (!res.ok) return "down";
    const body = (await res.json()) as {
      ok?: boolean;
      service?: string;
      harness_type?: string;
    };
    if (body.ok !== true) return "down";
    if (body.service !== expected.service) return "wrong_service";
    if (expected.service === "rsi-adapter" && expected.harnessType !== undefined) {
      if (body.harness_type !== expected.harnessType) return "wrong_service";
    }
    return "healthy";
  } catch {
    return "down";
  }
}

async function waitForServiceHealth(
  url: string,
  expected: ExpectedServiceHealth,
  fx: RsiStackEffects,
): Promise<boolean> {
  const deadline = fx.now().getTime() + HEALTH_TIMEOUT_MS;
  while (fx.now().getTime() < deadline) {
    if ((await probeServiceHealth(url, expected, fx)) === "healthy") return true;
    await fx.sleep(250);
  }
  return false;
}

async function adminFetch(
  fx: RsiStackEffects,
  url: string,
  adminToken: string,
  init: RequestInit,
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${adminToken}`);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fx.fetch(url, { ...init, headers });
}

async function consoleFetch(
  fx: RsiStackEffects,
  url: string,
  consoleToken: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${consoleToken}`);
  return fx.fetch(url, { ...init, headers });
}

async function controlFetch(
  fx: RsiStackEffects,
  url: string,
  controlToken: string,
  init: RequestInit,
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${controlToken}`);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fx.fetch(url, { ...init, headers });
}

async function installDefaultHooks(
  fx: RsiStackEffects,
  l2Url: string,
  controlToken: string,
): Promise<{ status: "installed" } | { status: "failed"; detail: string }> {
  const errors: string[] = [];
  for (const body of DEFAULT_HOOK_INSTALLS) {
    try {
      const res = await controlFetch(fx, `${l2Url}/v1/hooks`, controlToken, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await res.text();
        errors.push(`${body.hook_id}: HTTP ${res.status} ${text.trim()}`);
      }
    } catch (err) {
      errors.push(`${body.hook_id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (errors.length === 0) return { status: "installed" };
  return { status: "failed", detail: errors.join("; ") };
}

function buildSpawnArgs(
  binary: { command: string; prefixArgs: string[] },
  args: string[],
): string[] {
  return [...binary.prefixArgs, ...args];
}

async function ensureL3Running(
  l3Url: string,
  l3Port: number,
  l3DataDir: string,
  fx: RsiStackEffects,
): Promise<{
  ok: boolean;
  status: "already_running" | "started" | "not_started";
  detail?: string;
}> {
  const healthUrl = `${l3Url}/healthz`;
  const expected = { service: "rsi-server" as const };
  const initial = await probeServiceHealth(healthUrl, expected, fx);
  if (initial === "healthy") {
    return { ok: true, status: "already_running" };
  }
  if (initial === "wrong_service") {
    return {
      ok: false,
      status: "not_started",
      detail: `Port ${l3Port} is in use by another service (expected rsi-server)`,
    };
  }
  const lockPath = path.join(l3DataDir, "server.lock");
  const lockText = await fx.readTextFile(lockPath);
  const lock = lockText === null ? null : parseServerLock(lockText);
  if (lock !== null && fx.isPidAlive(lock.pid)) {
    const ready = await waitForServiceHealth(healthUrl, expected, fx);
    return ready
      ? { ok: true, status: "already_running" }
      : {
          ok: false,
          status: "started",
          detail: "rsi-server lock is live but /healthz did not become ready",
        };
  }
  await fx.mkdir(l3DataDir);
  const binary = fx.resolveBinary("server");
  const logFile = path.join(l3DataDir, "rsi-server.log");
  const spawned = await fx.spawnDetached({
    command: binary.command,
    args: buildSpawnArgs(binary, [
      "serve",
      "--host",
      "127.0.0.1",
      "--port",
      String(l3Port),
      "--data-dir",
      l3DataDir,
    ]),
    env: { ...fx.env },
    logFile,
    shell: binary.prefixArgs.length === 0 && fx.platform === "win32",
  });
  if (!spawned.ok) {
    return { ok: false, status: "not_started", detail: spawned.error };
  }
  const ready = await waitForServiceHealth(healthUrl, expected, fx);
  return ready
    ? { ok: true, status: "started" }
    : { ok: false, status: "started", detail: "timed out waiting for rsi-server /healthz" };
}

async function ensureL2Running(
  opts: {
    l2Url: string;
    l2Port: number;
    l2StateDir: string;
    driver: "codex" | "penguin";
    sourceId: string;
    projectId: string;
    agentId: string | null;
    l3Url: string;
    codexHome?: string;
    trustedKeysPath?: string;
    ingestToken: string;
    controlToken: string;
  },
  fx: RsiStackEffects,
): Promise<{
  ok: boolean;
  status: "already_running" | "started" | "not_started";
  detail?: string;
}> {
  const healthUrl = `${opts.l2Url}/healthz`;
  const expected = { service: "rsi-adapter" as const, harnessType: opts.driver };
  const initial = await probeServiceHealth(healthUrl, expected, fx);
  if (initial === "healthy") {
    return { ok: true, status: "already_running" };
  }
  if (initial === "wrong_service") {
    return {
      ok: false,
      status: "not_started",
      detail: `Port ${opts.l2Port} is in use by another service (expected rsi-adapter)`,
    };
  }
  const lockPath = path.join(opts.l2StateDir, "adapter.lock");
  const lockText = await fx.readTextFile(lockPath);
  const pid = lockText === null ? null : readAdapterLockPid(lockText);
  if (pid !== null && fx.isPidAlive(pid)) {
    const ready = await waitForServiceHealth(healthUrl, expected, fx);
    return ready
      ? { ok: true, status: "already_running" }
      : {
          ok: false,
          status: "started",
          detail: "rsi-adapter lock is live but /healthz did not become ready",
        };
  }
  await fx.mkdir(opts.l2StateDir);
  const binary = fx.resolveBinary("adapter");
  const serveArgs = [
    "serve",
    "--driver",
    opts.driver,
    "--host",
    "127.0.0.1",
    "--port",
    String(opts.l2Port),
    "--state-dir",
    opts.l2StateDir,
    "--source-id",
    opts.sourceId,
    "--project",
    opts.projectId,
    "--server-url",
    opts.l3Url,
  ];
  serveArgs.push("--agent", opts.agentId ?? "default_agent");
  if (opts.codexHome) {
    serveArgs.push("--codex-home", opts.codexHome);
  }
  if (opts.trustedKeysPath) {
    serveArgs.push("--trusted-proof-keys-file", opts.trustedKeysPath);
  }
  const logFile = path.join(opts.l2StateDir, "rsi-adapter.log");
  const spawned = await fx.spawnDetached({
    command: binary.command,
    args: buildSpawnArgs(binary, serveArgs),
    env: {
      ...fx.env,
      RSI_INGEST_TOKEN: opts.ingestToken,
      RSI_CONTROL_TOKEN: opts.controlToken,
    },
    logFile,
    shell: binary.prefixArgs.length === 0 && fx.platform === "win32",
  });
  if (!spawned.ok) {
    return { ok: false, status: "not_started", detail: spawned.error };
  }
  const ready = await waitForServiceHealth(healthUrl, expected, fx);
  return ready
    ? { ok: true, status: "started" }
    : { ok: false, status: "started", detail: "timed out waiting for rsi-adapter /healthz" };
}

async function readLocalCredentials(
  l2StateDir: string,
  sourceId: string,
  fx: RsiStackEffects,
): Promise<LocalL2Credentials | null> {
  const text = await fx.readTextFile(path.join(l2StateDir, "local-credentials.json"));
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text) as Partial<LocalL2Credentials>;
    if (
      parsed.version !== 1 ||
      parsed.source_id !== sourceId ||
      typeof parsed.ingest_token !== "string" ||
      typeof parsed.control_token !== "string"
    ) {
      return null;
    }
    return parsed as LocalL2Credentials;
  } catch {
    return null;
  }
}

async function saveLocalCredentials(
  l2StateDir: string,
  creds: LocalL2Credentials,
  fx: RsiStackEffects,
): Promise<void> {
  await fx.mkdir(l2StateDir);
  await fx.writeFileAtomic(
    path.join(l2StateDir, "local-credentials.json"),
    `${JSON.stringify(creds)}\n`,
  );
}

async function upsertSource(
  fx: RsiStackEffects,
  l3Url: string,
  adminToken: string,
  fields: {
    sourceId: string;
    projectId: string;
    agentId: string | null;
    driver: "codex" | "penguin";
    l2Url: string;
    controlToken?: string;
  },
): Promise<void> {
  const body: Record<string, unknown> = {
    source_id: fields.sourceId,
    project_id: fields.projectId,
    agent_id: fields.agentId,
    harness_type: fields.driver,
    access_level: "black_box",
    connection_modes: ["push", "pull"],
    endpoint_url: fields.l2Url,
  };
  if (fields.controlToken !== undefined) {
    body.control_token = fields.controlToken;
  }
  const res = await adminFetch(fx, `${l3Url}/admin/v1/sources`, adminToken, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`source upsert failed (${res.status}): ${text}`);
  }
}

async function mintSourceToken(
  fx: RsiStackEffects,
  l3Url: string,
  adminToken: string,
  sourceId: string,
  role: "ingest" | "control",
  scopes: readonly string[],
): Promise<string> {
  const res = await adminFetch(fx, `${l3Url}/admin/v1/sources/${sourceId}/tokens`, adminToken, {
    method: "POST",
    body: JSON.stringify({
      role,
      name: `penguin-cli-${role}`,
      scopes: [...scopes],
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`mint ${role} token failed (${res.status}): ${text}`);
  }
  const body = (await res.json()) as { secret?: string };
  if (typeof body.secret !== "string" || body.secret === "") {
    throw new Error(`mint ${role} token returned no secret`);
  }
  return body.secret;
}

async function ensureSourceTokens(
  fx: RsiStackEffects,
  l3Url: string,
  adminToken: string,
  l2StateDir: string,
  sourceId: string,
  projectId: string,
  agentId: string | null,
  driver: "codex" | "penguin",
  l2Url: string,
): Promise<{ ingestToken: string; controlToken: string }> {
  let creds = await readLocalCredentials(l2StateDir, sourceId, fx);
  let ingestToken = creds?.ingest_token ?? "";
  let controlToken = creds?.control_token ?? "";
  let changed = false;

  await upsertSource(fx, l3Url, adminToken, { sourceId, projectId, agentId, driver, l2Url });

  if (!ingestToken) {
    ingestToken = await mintSourceToken(fx, l3Url, adminToken, sourceId, "ingest", ["traces:push"]);
    changed = true;
  }
  if (!controlToken) {
    controlToken = await mintSourceToken(
      fx,
      l3Url,
      adminToken,
      sourceId,
      "control",
      CONTROL_SCOPES,
    );
    changed = true;
  }

  if (changed || creds === null) {
    await saveLocalCredentials(
      l2StateDir,
      {
        version: 1,
        source_id: sourceId,
        ingest_token: ingestToken,
        control_token: controlToken,
        updated_at: fx.now().toISOString(),
      },
      fx,
    );
  }

  await upsertSource(fx, l3Url, adminToken, {
    sourceId,
    projectId,
    agentId,
    driver,
    l2Url,
    controlToken,
  });

  return { ingestToken, controlToken };
}

function handoffMatches(
  handoff: LocalRsiHandoff,
  l3Url: string,
  projectId: string,
  agentId: string | null,
): boolean {
  return (
    handoff.l3_url === l3Url &&
    handoff.project_id === projectId &&
    handoff.agent_id === agentId &&
    handoff.version === 1
  );
}

async function verifyConsoleToken(
  fx: RsiStackEffects,
  l3Url: string,
  consoleToken: string,
): Promise<boolean> {
  try {
    const res = await consoleFetch(fx, `${l3Url}/console/v1/session`, consoleToken);
    return res.ok;
  } catch {
    return false;
  }
}

async function mintConsoleToken(
  fx: RsiStackEffects,
  l3Url: string,
  adminToken: string,
  projectId: string,
  agentId: string | null,
): Promise<string> {
  const res = await adminFetch(fx, `${l3Url}/admin/v1/console-tokens`, adminToken, {
    method: "POST",
    body: JSON.stringify({
      project_id: projectId,
      agent_id: agentId,
      name: "penguin-cli-local",
      scopes: [...CONSOLE_SCOPES],
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`mint console token failed (${res.status}): ${text}`);
  }
  const body = (await res.json()) as { secret?: string };
  if (typeof body.secret !== "string" || body.secret === "") {
    throw new Error("mint console token returned no secret");
  }
  return body.secret;
}

async function fetchProofKeys(
  fx: RsiStackEffects,
  l3Url: string,
  consoleToken: string,
): Promise<unknown[]> {
  const res = await consoleFetch(fx, `${l3Url}/console/v1/session`, consoleToken);
  if (!res.ok) return [];
  const body = (await res.json()) as { proof_keys?: unknown };
  if (!Array.isArray(body.proof_keys)) return [];
  return body.proof_keys;
}

async function ensureHandoff(
  fx: RsiStackEffects,
  opts: {
    handoffFile: string;
    l3Url: string;
    projectId: string;
    agentId: string | null;
    sourceId: string;
    driver: "codex" | "penguin";
    adminToken: string;
    l2StateDir: string;
  },
): Promise<{ trustedKeysPath?: string }> {
  let consoleToken = "";
  const existingText = await fx.readTextFile(opts.handoffFile);
  if (existingText !== null) {
    try {
      const existing = JSON.parse(existingText) as LocalRsiHandoff;
      if (
        handoffMatches(existing, opts.l3Url, opts.projectId, opts.agentId) &&
        typeof existing.console_token === "string" &&
        existing.console_token !== ""
      ) {
        if (await verifyConsoleToken(fx, opts.l3Url, existing.console_token)) {
          consoleToken = existing.console_token;
        }
      }
    } catch {
      // Treat corrupt handoff as missing.
    }
  }

  if (!consoleToken) {
    consoleToken = await mintConsoleToken(
      fx,
      opts.l3Url,
      opts.adminToken,
      opts.projectId,
      opts.agentId,
    );
  }

  const proofKeys = await fetchProofKeys(fx, opts.l3Url, consoleToken);
  let trustedKeysPath: string | undefined;
  if (proofKeys.length > 0) {
    trustedKeysPath = path.join(opts.l2StateDir, "trusted-proof-keys.json");
    await fx.mkdir(opts.l2StateDir);
    await fx.writeFileAtomic(trustedKeysPath, `${JSON.stringify({ keys: proofKeys })}\n`);
  }

  const handoff: LocalRsiHandoff = {
    version: 1,
    l3_url: opts.l3Url,
    console_token: consoleToken,
    project_id: opts.projectId,
    agent_id: opts.agentId,
    source_id: opts.sourceId,
    driver: opts.driver,
    updated_at: fx.now().toISOString(),
  };
  await fx.mkdir(path.dirname(opts.handoffFile));
  await fx.writeFileAtomic(opts.handoffFile, `${JSON.stringify(handoff)}\n`);

  return { trustedKeysPath };
}

async function fetchActiveSkills(
  fx: RsiStackEffects,
  l3Url: string,
  consoleToken: string,
  sourceId: string,
): Promise<number | undefined> {
  try {
    const res = await consoleFetch(
      fx,
      `${l3Url}/console/v1/sources/${encodeURIComponent(sourceId)}/health`,
      consoleToken,
    );
    if (!res.ok) return undefined;
    const body = (await res.json()) as { active_skills?: unknown[] };
    return Array.isArray(body.active_skills) ? body.active_skills.length : undefined;
  } catch {
    return undefined;
  }
}

function resolveUpOptions(
  options: RsiUpOptions,
  fx: RsiStackEffects,
): Required<
  Pick<
    RsiUpOptions,
    | "driver"
    | "projectId"
    | "sourceId"
    | "l3Port"
    | "l2Port"
    | "l3DataDir"
    | "l2StateDir"
    | "installHooks"
  >
> & {
  agentId: string | null;
  codexHome?: string;
  handoffFile: string;
} {
  const driver = options.driver ?? "codex";
  const projectId = options.projectId ?? "default_project";
  const sourceId = options.sourceId ?? `${driver}-local`;
  const l3Port = options.l3Port ?? 7373;
  const l2Port = options.l2Port ?? 7374;
  const l3DataDir = options.l3DataDir ?? defaultL3DataDir(fx);
  const l2StateDir =
    options.l2StateDir ?? path.join(fx.homedir(), ".penguin", "rsi-adapter", sourceId);
  const installHooks = options.installHooks ?? driver === "codex";
  const agentId = options.agentId ?? null;
  const handoffFile = resolveHandoffFile(l3DataDir, options.handoffFile, fx.env);
  return {
    driver,
    projectId,
    sourceId,
    l3Port,
    l2Port,
    l3DataDir,
    l2StateDir,
    installHooks,
    agentId,
    codexHome: options.codexHome,
    handoffFile,
  };
}

export async function rsiUp(
  options: RsiUpOptions = {},
  fx: RsiStackEffects = realEffects,
): Promise<RsiUpResult> {
  const resolved = resolveUpOptions(options, fx);
  const l3Url = loopbackL3Url(resolved.l3Port);
  const l2Url = loopbackL2Url(resolved.l2Port);
  const base: Omit<RsiUpResult, "ok" | "l3" | "l2"> = {
    l3_url: l3Url,
    l2_url: l2Url,
    project_id: resolved.projectId,
    source_id: resolved.sourceId,
    agent_id: resolved.agentId,
    driver: resolved.driver,
    handoff_file: resolved.handoffFile,
  };

  const l3 = await ensureL3Running(l3Url, resolved.l3Port, resolved.l3DataDir, fx);
  if (!l3.ok) {
    return {
      ...base,
      ok: false,
      l3: { status: l3.status, healthy: false },
      l2: { status: "not_started", healthy: false },
      detail: l3.detail,
    };
  }

  const adminToken =
    fx.env.RSI_ADMIN_TOKEN?.trim() ||
    (await fx.readTextFile(path.join(resolved.l3DataDir, "admin-token")))?.trim() ||
    "";
  if (adminToken === "") {
    return {
      ...base,
      ok: false,
      l3: { status: l3.status, healthy: true },
      l2: { status: "not_started", healthy: false },
      detail: "admin token file is missing or empty",
    };
  }

  let ingestToken = "";
  let controlToken = "";
  try {
    const tokens = await ensureSourceTokens(
      fx,
      l3Url,
      adminToken,
      resolved.l2StateDir,
      resolved.sourceId,
      resolved.projectId,
      resolved.agentId,
      resolved.driver,
      l2Url,
    );
    ingestToken = tokens.ingestToken;
    controlToken = tokens.controlToken;
  } catch (err) {
    return {
      ...base,
      ok: false,
      l3: { status: l3.status, healthy: true },
      l2: { status: "not_started", healthy: false },
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  let trustedKeysPath: string | undefined;
  try {
    const handoffOut = await ensureHandoff(fx, {
      handoffFile: resolved.handoffFile,
      l3Url,
      projectId: resolved.projectId,
      agentId: resolved.agentId,
      sourceId: resolved.sourceId,
      driver: resolved.driver,
      adminToken,
      l2StateDir: resolved.l2StateDir,
    });
    trustedKeysPath = handoffOut.trustedKeysPath;
  } catch (err) {
    return {
      ...base,
      ok: false,
      l3: { status: l3.status, healthy: true },
      l2: { status: "not_started", healthy: false },
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  const l2 = await ensureL2Running(
    {
      l2Url,
      l2Port: resolved.l2Port,
      l2StateDir: resolved.l2StateDir,
      driver: resolved.driver,
      sourceId: resolved.sourceId,
      projectId: resolved.projectId,
      agentId: resolved.agentId,
      l3Url,
      codexHome: resolved.codexHome,
      trustedKeysPath,
      ingestToken,
      controlToken,
    },
    fx,
  );
  if (!l2.ok) {
    return {
      ...base,
      ok: false,
      l3: { status: l3.status, healthy: true },
      l2: { status: l2.status, healthy: false },
      detail: l2.detail,
    };
  }

  let hooks: RsiUpResult["hooks"];
  if (resolved.driver === "codex" && resolved.installHooks) {
    hooks = await installDefaultHooks(fx, l2Url, controlToken);
  } else if (resolved.driver === "codex" && !resolved.installHooks) {
    hooks = { status: "skipped", detail: "installHooks disabled" };
  }

  const handoffText = await fx.readTextFile(resolved.handoffFile);
  let activeSkills: number | undefined;
  if (handoffText !== null) {
    try {
      const handoff = JSON.parse(handoffText) as LocalRsiHandoff;
      if (typeof handoff.console_token === "string") {
        activeSkills = await fetchActiveSkills(fx, l3Url, handoff.console_token, resolved.sourceId);
      }
    } catch {
      // non-fatal
    }
  }

  return {
    ...base,
    ok: true,
    l3: { status: l3.status, healthy: true },
    l2: { status: l2.status, healthy: true },
    ...(hooks ? { hooks } : {}),
    ...(activeSkills !== undefined ? { active_skills: activeSkills } : {}),
  };
}

export async function rsiStatus(
  options: RsiUpOptions = {},
  fx: RsiStackEffects = realEffects,
): Promise<RsiStatusResult> {
  const resolved = resolveUpOptions(options, fx);
  const l3Url = loopbackL3Url(resolved.l3Port);
  const l2Url = loopbackL2Url(resolved.l2Port);
  const l3Healthy =
    (await probeServiceHealth(`${l3Url}/healthz`, { service: "rsi-server" }, fx)) === "healthy";
  const l2Healthy =
    (await probeServiceHealth(
      `${l2Url}/healthz`,
      { service: "rsi-adapter", harnessType: resolved.driver },
      fx,
    )) === "healthy";

  const l3LockText = await fx.readTextFile(path.join(resolved.l3DataDir, "server.lock"));
  const l3Lock = l3LockText === null ? null : parseServerLock(l3LockText);
  const l2LockText = await fx.readTextFile(path.join(resolved.l2StateDir, "adapter.lock"));
  const l2Pid = l2LockText === null ? null : readAdapterLockPid(l2LockText);

  const handoffText = await fx.readTextFile(resolved.handoffFile);
  let handoffPresent = handoffText !== null;
  let handoffValid = false;
  let consoleToken = "";
  if (handoffText !== null) {
    try {
      const handoff = JSON.parse(handoffText) as LocalRsiHandoff;
      handoffPresent = true;
      if (
        handoffMatches(handoff, l3Url, resolved.projectId, resolved.agentId) &&
        typeof handoff.console_token === "string"
      ) {
        handoffValid = await verifyConsoleToken(fx, l3Url, handoff.console_token);
        if (handoffValid) consoleToken = handoff.console_token;
      }
    } catch {
      handoffPresent = true;
      handoffValid = false;
    }
  }

  let activeSkills: number | undefined;
  let sessionCount: number | undefined;
  if (l3Healthy && handoffValid && consoleToken) {
    activeSkills = await fetchActiveSkills(fx, l3Url, consoleToken, resolved.sourceId);
    try {
      const qs = new URLSearchParams({
        limit: "1",
        source_id: resolved.sourceId,
      });
      const res = await consoleFetch(fx, `${l3Url}/console/v1/sessions?${qs}`, consoleToken);
      if (res.ok) {
        const body = (await res.json()) as { total?: number };
        if (typeof body.total === "number") sessionCount = body.total;
      }
    } catch {
      // non-fatal
    }
  }

  const l3AlivePid = l3Lock !== null && fx.isPidAlive(l3Lock.pid) ? l3Lock.pid : null;
  const l2AlivePid = l2Pid !== null && fx.isPidAlive(l2Pid) ? l2Pid : null;

  return {
    l3: {
      healthy: l3Healthy,
      pid: l3AlivePid,
      port: l3AlivePid !== null ? l3Lock!.port : l3Healthy ? resolved.l3Port : null,
    },
    l2: {
      healthy: l2Healthy,
      pid: l2AlivePid,
      port: l2Healthy ? resolved.l2Port : null,
    },
    handoff: { present: handoffPresent, valid: handoffValid },
    l3_url: l3Url,
    l2_url: l2Url,
    source_id: resolved.sourceId,
    project_id: resolved.projectId,
    agent_id: resolved.agentId,
    driver: resolved.driver,
    ...(activeSkills !== undefined ? { active_skills: activeSkills } : {}),
    ...(sessionCount !== undefined ? { session_count: sessionCount } : {}),
  };
}

async function stopByLockPid(lockPath: string, fx: RsiStackEffects): Promise<boolean> {
  const text = await fx.readTextFile(lockPath);
  if (text === null) return true;
  let pid: number | null = null;
  if (lockPath.endsWith("server.lock")) {
    const lock = parseServerLock(text);
    pid = lock?.pid ?? null;
  } else {
    pid = readAdapterLockPid(text);
  }
  if (pid === null || !fx.isPidAlive(pid)) return true;

  try {
    if (fx.platform === "win32") {
      fx.killPid(pid);
    } else {
      try {
        fx.killPid(-pid, "SIGTERM");
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ESRCH" || code === "EPERM") {
          fx.killPid(pid, "SIGTERM");
        } else {
          throw err;
        }
      }
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return true;
    return false;
  }

  const deadline = fx.now().getTime() + STOP_TIMEOUT_MS;
  while (fx.now().getTime() < deadline) {
    if (!fx.isPidAlive(pid)) return true;
    await fx.sleep(250);
  }
  return !fx.isPidAlive(pid);
}

export async function rsiDown(
  options: RsiUpOptions = {},
  fx: RsiStackEffects = realEffects,
): Promise<RsiDownResult> {
  const resolved = resolveUpOptions(options, fx);
  const l3Url = loopbackL3Url(resolved.l3Port);
  const l2Url = loopbackL2Url(resolved.l2Port);
  let l2Stopped = await stopByLockPid(path.join(resolved.l2StateDir, "adapter.lock"), fx);
  let l3Stopped = await stopByLockPid(path.join(resolved.l3DataDir, "server.lock"), fx);

  if ((await probeServiceHealth(`${l3Url}/healthz`, { service: "rsi-server" }, fx)) === "healthy") {
    l3Stopped = false;
  }
  if (
    (await probeServiceHealth(
      `${l2Url}/healthz`,
      { service: "rsi-adapter", harnessType: resolved.driver },
      fx,
    )) === "healthy"
  ) {
    l2Stopped = false;
  }

  const ok = l2Stopped && l3Stopped;
  let detail: string | undefined;
  if (!ok) {
    const parts: string[] = [];
    if (!l3Stopped) {
      parts.push(`rsi-server still healthy on port ${resolved.l3Port}`);
    }
    if (!l2Stopped) {
      parts.push(`rsi-adapter still healthy on port ${resolved.l2Port}`);
    }
    if (parts.length === 0) {
      detail = "one or more processes did not stop within the timeout";
    } else {
      detail = parts.join("; ");
    }
  }
  return {
    ok,
    l2_stopped: l2Stopped,
    l3_stopped: l3Stopped,
    ...(detail === undefined ? {} : { detail }),
  };
}

function writeOwnerOnlyAtomic(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, content, { mode: 0o600 });
  fs.renameSync(tmp, filePath);
  if (process.platform !== "win32") {
    fs.chmodSync(filePath, 0o600);
  }
}

export const realEffects: RsiStackEffects = {
  fetch: globalThis.fetch.bind(globalThis),
  spawnDetached: ({ command, args, env, logFile, shell }) =>
    new Promise((resolve) => {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      const fd = fs.openSync(logFile, "a");
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (result: { ok: true } | { ok: false; error: string }) => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve(result);
      };
      const child = spawn(command, args, {
        detached: true,
        windowsHide: true,
        stdio: ["ignore", fd, fd],
        env,
        ...(shell ? { shell: true } : {}),
      });
      child.once("error", (err) => finish({ ok: false, error: err.message }));
      child.once("spawn", () => finish({ ok: true }));
      child.on("error", () => {
        // Late errors after settlement must not crash the parent process.
      });
      child.unref();
      try {
        fs.closeSync(fd);
      } catch {
        // The child keeps the log fd open.
      }
      timer = setTimeout(() => finish({ ok: true }), 50);
      timer.unref();
    }),
  killPid: (pid, signal) => {
    if (signal === undefined) {
      process.kill(pid);
      return;
    }
    process.kill(pid, signal);
  },
  isPidAlive: (pid) => {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === "EPERM";
    }
  },
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => new Date(),
  resolveBinary: resolveRsiBinary,
  env: process.env,
  homedir: () => os.homedir(),
  platform: process.platform,
  readTextFile: async (filePath) => {
    try {
      return await fs.promises.readFile(filePath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  },
  writeFileAtomic: async (filePath, content) => {
    writeOwnerOnlyAtomic(filePath, content);
  },
  mkdir: async (dir) => {
    await fs.promises.mkdir(dir, { recursive: true });
  },
};
