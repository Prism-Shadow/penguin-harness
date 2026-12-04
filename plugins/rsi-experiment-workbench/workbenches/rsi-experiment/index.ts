import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  WorkbenchPackage,
  WorkbenchRequest,
  WorkbenchResponse,
} from "@prismshadow/penguin-server/plugin";

interface L3Config {
  l3_url: string;
  console_token: string;
}

interface UiSelection {
  selected_source_id?: string | null;
  selected_benchmark_id?: string | null;
  selected_exp_id?: string | null;
  selected_stage?: number | null;
}

interface ResolvedConfig {
  config: L3Config | null;
  source: "saved" | "env" | "local_handoff" | null;
  error: string | null;
  disconnected?: boolean;
  handoff_available?: boolean;
}

const STATE_TIMEOUT_MS = 12_000;

export function resolveLocalHandoffPath(): string {
  const envFile = process.env.PENGUIN_RSI_HANDOFF_FILE?.trim();
  if (envFile) return envFile;
  const home =
    process.env.RSI_SERVER_HOME?.trim() || path.join(os.homedir(), ".penguin", "rsi-server");
  return path.join(home, "workbench-handoff.json");
}

function parseRecentSessions(payload: unknown): Array<Record<string, unknown>> {
  if (isPlainObject(payload) && Array.isArray(payload.sessions)) {
    return payload.sessions as Array<Record<string, unknown>>;
  }
  return [];
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (
    isPlainObject(payload) &&
    isPlainObject(payload.error) &&
    typeof payload.error.message === "string" &&
    payload.error.message.trim() !== ""
  ) {
    return payload.error.message;
  }
  return fallback;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const STAGES = new Set(["diagnose_eval", "diagnose", "propose", "holdout_eval", "auto"]);

function errorResponse(status: number, code: string, message: string): WorkbenchResponse {
  return { status, body: { error: { code, message } } };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateL3Url(
  raw: string,
): { ok: true; url: string } | { ok: false; message: string } {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (trimmed === "") {
    return { ok: false, message: "L3 Server URL cannot be empty." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      message: "L3 Server URL must be a valid URL (e.g. http://127.0.0.1:7373).",
    };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, message: "L3 Server URL must use http:// or https://." };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, message: "L3 Server URL must not embed credentials." };
  }
  const host = parsed.hostname.toLowerCase();
  if (!LOOPBACK_HOSTS.has(host) && parsed.protocol !== "https:") {
    return { ok: false, message: "Non-loopback L3 Server URLs must use https://." };
  }
  return { ok: true, url: parsed.origin + parsed.pathname.replace(/\/+$/, "") };
}

async function readSafeJsonFile(filePath: string): Promise<unknown> {
  try {
    const st = await lstat(filePath);
    if (st.isSymbolicLink() || !st.isFile()) return null;
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

async function writeAtomicJsonFile(filePath: string, value: unknown, mode = 0o600): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode });
  await rename(tmp, filePath);
}

async function probeLocalHandoff(): Promise<{
  present: boolean;
  config: L3Config | null;
  error: string | null;
}> {
  const handoffPath = resolveLocalHandoffPath();
  const handoff = await readSafeJsonFile(handoffPath);
  if (!isPlainObject(handoff)) {
    return { present: false, config: null, error: null };
  }
  const rawUrl = typeof handoff.l3_url === "string" ? handoff.l3_url : "";
  const rawToken = typeof handoff.console_token === "string" ? handoff.console_token.trim() : "";
  const checked = validateL3Url(rawUrl);
  if (!checked.ok) {
    return { present: true, config: null, error: checked.message };
  }
  let hostname: string;
  try {
    hostname = new URL(checked.url).hostname.toLowerCase();
  } catch {
    return { present: true, config: null, error: "Invalid handoff L3 URL." };
  }
  if (!LOOPBACK_HOSTS.has(hostname)) {
    return {
      present: true,
      config: null,
      error: "Local handoff l3_url must use a loopback host (127.0.0.1, localhost, or ::1).",
    };
  }
  if (rawToken === "") {
    return {
      present: true,
      config: null,
      error: "Local handoff console token is empty.",
    };
  }
  return {
    present: true,
    config: { l3_url: checked.url, console_token: rawToken },
    error: null,
  };
}

async function resolveL3Config(stateDir: string): Promise<ResolvedConfig> {
  const savedPath = path.join(stateDir, "l3-config.json");
  const saved = await readSafeJsonFile(savedPath);
  if (isPlainObject(saved)) {
    if (saved.disconnected === true) {
      const handoff = await probeLocalHandoff();
      return {
        config: null,
        source: null,
        error: null,
        disconnected: true,
        handoff_available: handoff.config !== null,
      };
    }
    const rawUrl = typeof saved.l3_url === "string" ? saved.l3_url : "";
    const rawToken = typeof saved.console_token === "string" ? saved.console_token.trim() : "";
    const checked = validateL3Url(rawUrl);
    if (!checked.ok) {
      return { config: null, source: "saved", error: checked.message };
    }
    if (rawToken === "") {
      return { config: null, source: "saved", error: "Saved console token is empty." };
    }
    return {
      config: { l3_url: checked.url, console_token: rawToken },
      source: "saved",
      error: null,
    };
  }

  const envUrl = process.env.PENGUIN_RSI_L3_URL?.trim() ?? "";
  const envToken = process.env.PENGUIN_RSI_CONSOLE_TOKEN?.trim() ?? "";
  if (envUrl !== "" || envToken !== "") {
    if (envUrl === "" || envToken === "") {
      return {
        config: null,
        source: "env",
        error: "Both PENGUIN_RSI_L3_URL and PENGUIN_RSI_CONSOLE_TOKEN must be set together.",
      };
    }
    const checked = validateL3Url(envUrl);
    if (!checked.ok) {
      return { config: null, source: "env", error: checked.message };
    }
    return {
      config: { l3_url: checked.url, console_token: envToken },
      source: "env",
      error: null,
    };
  }

  const handoff = await probeLocalHandoff();
  if (handoff.present) {
    return {
      config: handoff.config,
      source: "local_handoff",
      error: handoff.error,
      handoff_available: handoff.config !== null,
    };
  }

  return { config: null, source: null, error: null, handoff_available: false };
}

function normalizeRoute(rawPath: string): string {
  return rawPath.replace(/^\/(?:main\/)?workbench(?=\/|$)/, "") || "/";
}

function encodeSeg(raw: string): string | null {
  if (!SAFE_SEGMENT.test(raw)) return null;
  return encodeURIComponent(raw);
}

async function callL3Json(
  cfg: L3Config,
  method: string,
  consolePath: string,
  opts: {
    query?: Record<string, string>;
    body?: unknown;
    timeoutMs?: number;
  } = {},
): Promise<{ status: number; payload: unknown }> {
  const url = new URL(`${cfg.l3_url}/console/v1${consolePath}`);
  if (opts.query) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query)) {
      if (v !== "") params.set(k, v);
    }
    url.search = params.toString();
  }
  const headers: Record<string, string> = {
    authorization: `Bearer ${cfg.console_token}`,
    accept: "application/json",
  };
  let bodyStr: string | undefined;
  if (method !== "GET" && method !== "HEAD" && method !== "DELETE") {
    headers["content-type"] = "application/json";
    bodyStr = JSON.stringify(opts.body ?? {});
  }
  const res = await fetch(url, {
    method,
    headers,
    ...(bodyStr !== undefined ? { body: bodyStr } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(opts.timeoutMs ?? 90_000),
  });
  if (res.status === 204) {
    return { status: 204, payload: null };
  }
  const text = await res.text();
  if (text === "") return { status: res.status, payload: null };
  try {
    return { status: res.status, payload: JSON.parse(text) as unknown };
  } catch {
    return {
      status: res.status,
      payload: { error: { code: "bad_gateway", message: text.slice(0, 500) } },
    };
  }
}

async function forwardL3(
  cfg: L3Config,
  method: string,
  consolePath: string,
  opts: { query?: Record<string, string>; body?: unknown; timeoutMs?: number } = {},
): Promise<WorkbenchResponse> {
  try {
    const res = await callL3Json(cfg, method, consolePath, opts);
    return { status: res.status, body: res.payload };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return errorResponse(502, "l3_unreachable", `L3 RSI Server request failed: ${msg}`);
  }
}

function publicConnectionView(resolved: ResolvedConfig) {
  return {
    configured: resolved.config !== null,
    l3_url: resolved.config?.l3_url ?? null,
    has_token: resolved.config !== null,
    source: resolved.source,
    error: resolved.error,
    disconnected: Boolean(resolved.disconnected),
    handoff_available: Boolean(resolved.handoff_available),
  };
}

export default {
  modules: {
    Workbench: {
      create({ use: { host } }) {
        return {
          api: {
            main: {
              async handle(request: WorkbenchRequest): Promise<WorkbenchResponse> {
                const caller = (request as { caller?: { role?: string; via?: string } }).caller;
                if (caller !== undefined && caller.role !== "owner" && caller.via !== "human") {
                  return errorResponse(
                    403,
                    "permission_denied",
                    "Only human Project owners may operate the RSI Experiment Workbench.",
                  );
                }

                const stateDir = host.dataPaths("agent").stateDir;
                const configFile = path.join(stateDir, "l3-config.json");
                const selectionFile = path.join(stateDir, "ui-state.json");
                const route = normalizeRoute(request.path);

                // Connection management routes (available even before L3 is configured)
                if (request.method === "GET" && route === "/connection") {
                  const resolved = await resolveL3Config(stateDir);
                  return { status: 200, body: publicConnectionView(resolved) };
                }

                if (request.method === "POST" && route === "/connection/remove") {
                  await writeAtomicJsonFile(configFile, { disconnected: true }, 0o600);
                  const resolved = await resolveL3Config(stateDir);
                  return {
                    status: 200,
                    body: { ok: true, connection: publicConnectionView(resolved) },
                  };
                }

                if (request.method === "POST" && route === "/connection/use-local") {
                  await rm(configFile, { force: true });
                  const resolved = await resolveL3Config(stateDir);
                  if (resolved.config === null) {
                    return errorResponse(
                      404,
                      "local_handoff_unavailable",
                      resolved.error ?? "No valid local RSI handoff file was found.",
                    );
                  }
                  return {
                    status: 200,
                    body: { ok: true, connection: publicConnectionView(resolved) },
                  };
                }

                if (request.method === "POST" && route === "/connection/save") {
                  if (!isPlainObject(request.body)) {
                    return errorResponse(
                      400,
                      "invalid_request",
                      "Request body must be a JSON object.",
                    );
                  }
                  const rawUrl = typeof request.body.l3_url === "string" ? request.body.l3_url : "";
                  const checked = validateL3Url(rawUrl);
                  if (!checked.ok) {
                    return errorResponse(400, "invalid_request", checked.message);
                  }
                  let token =
                    typeof request.body.console_token === "string"
                      ? request.body.console_token.trim()
                      : "";
                  if (token === "") {
                    const existing = await resolveL3Config(stateDir);
                    if (existing.config && existing.config.l3_url === checked.url) {
                      token = existing.config.console_token;
                    } else {
                      return errorResponse(400, "invalid_request", "Console token is required.");
                    }
                  }
                  const candidate: L3Config = { l3_url: checked.url, console_token: token };
                  let probe: { status: number; payload: unknown };
                  try {
                    probe = await callL3Json(candidate, "GET", "/session", { timeoutMs: 15_000 });
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    return errorResponse(
                      502,
                      "l3_unreachable",
                      `Unable to reach L3 Server: ${msg}`,
                    );
                  }
                  if (probe.status < 200 || probe.status >= 300) {
                    const msg =
                      isPlainObject(probe.payload) &&
                      isPlainObject(probe.payload.error) &&
                      typeof probe.payload.error.message === "string"
                        ? probe.payload.error.message
                        : `L3 Server rejected the console token (HTTP ${probe.status}).`;
                    return errorResponse(probe.status, "auth_failed", msg);
                  }
                  await writeAtomicJsonFile(configFile, candidate, 0o600);
                  return {
                    status: 200,
                    body: {
                      ok: true,
                      session: probe.payload,
                      connection: publicConnectionView({
                        config: candidate,
                        source: "saved",
                        error: null,
                      }),
                    },
                  };
                }

                if (request.method === "POST" && route === "/selection") {
                  if (!isPlainObject(request.body)) {
                    return errorResponse(
                      400,
                      "invalid_request",
                      "Selection body must be an object.",
                    );
                  }
                  const prevRaw = await readSafeJsonFile(selectionFile);
                  const prev: UiSelection = isPlainObject(prevRaw) ? (prevRaw as UiSelection) : {};
                  const next: UiSelection = {
                    ...prev,
                    ...(request.body.selected_source_id !== undefined
                      ? {
                          selected_source_id:
                            typeof request.body.selected_source_id === "string"
                              ? request.body.selected_source_id
                              : null,
                        }
                      : {}),
                    ...(request.body.selected_benchmark_id !== undefined
                      ? {
                          selected_benchmark_id:
                            typeof request.body.selected_benchmark_id === "string"
                              ? request.body.selected_benchmark_id
                              : null,
                        }
                      : {}),
                    ...(request.body.selected_exp_id !== undefined
                      ? {
                          selected_exp_id:
                            typeof request.body.selected_exp_id === "string"
                              ? request.body.selected_exp_id
                              : null,
                        }
                      : {}),
                    ...(request.body.selected_stage !== undefined
                      ? {
                          selected_stage:
                            typeof request.body.selected_stage === "number"
                              ? request.body.selected_stage
                              : null,
                        }
                      : {}),
                  };
                  await writeAtomicJsonFile(selectionFile, next, 0o600);
                  return { status: 200, body: { ok: true, selection: next } };
                }

                const resolved = await resolveL3Config(stateDir);

                if (request.method === "GET" && route === "/state") {
                  const selRaw = await readSafeJsonFile(selectionFile);
                  const selection: UiSelection = isPlainObject(selRaw)
                    ? (selRaw as UiSelection)
                    : {};
                  const connection = publicConnectionView(resolved);
                  if (resolved.config === null) {
                    return {
                      status: 200,
                      body: {
                        configured: false,
                        connection,
                        selection,
                        session: null,
                        sources: [],
                        benchmarks: [],
                        experiments: [],
                        active_experiment: null,
                        active_benchmark: null,
                        active_source_health: null,
                        recent_sessions: [],
                        recent_sessions_error: null,
                      },
                    };
                  }

                  const cfg = resolved.config;
                  try {
                    const [sessionRes, sourcesRes, benchmarksRes, experimentsRes] =
                      await Promise.all([
                        callL3Json(cfg, "GET", "/session", { timeoutMs: STATE_TIMEOUT_MS }),
                        callL3Json(cfg, "GET", "/sources", { timeoutMs: STATE_TIMEOUT_MS }),
                        callL3Json(cfg, "GET", "/benchmarks", { timeoutMs: STATE_TIMEOUT_MS }),
                        callL3Json(cfg, "GET", "/experiments", { timeoutMs: STATE_TIMEOUT_MS }),
                      ]);

                    if (sessionRes.status < 200 || sessionRes.status >= 300) {
                      const errMsg = extractErrorMessage(
                        sessionRes.payload,
                        `L3 /console/v1/session returned HTTP ${sessionRes.status}.`,
                      );
                      return {
                        status: 200,
                        body: {
                          configured: true,
                          connection: { ...connection, error: errMsg, status: sessionRes.status },
                          selection,
                          session: null,
                          sources: [],
                          benchmarks: [],
                          experiments: [],
                          active_experiment: null,
                          active_benchmark: null,
                          active_source_health: null,
                          recent_sessions: [],
                          recent_sessions_error: null,
                        },
                      };
                    }

                    const sources =
                      isPlainObject(sourcesRes.payload) && Array.isArray(sourcesRes.payload.sources)
                        ? (sourcesRes.payload.sources as Array<Record<string, unknown>>)
                        : [];
                    const benchmarks =
                      isPlainObject(benchmarksRes.payload) &&
                      Array.isArray(benchmarksRes.payload.benchmarks)
                        ? (benchmarksRes.payload.benchmarks as Array<Record<string, unknown>>)
                        : [];
                    const experiments =
                      isPlainObject(experimentsRes.payload) &&
                      Array.isArray(experimentsRes.payload.experiments)
                        ? (experimentsRes.payload.experiments as Array<Record<string, unknown>>)
                        : [];

                    const requestedExpId = request.query.exp_id || selection.selected_exp_id || "";
                    const activeExpSummary =
                      experiments.find((e) => e.exp_id === requestedExpId) ??
                      experiments[0] ??
                      null;
                    const activeExpId =
                      typeof activeExpSummary?.exp_id === "string" ? activeExpSummary.exp_id : null;

                    let activeExperiment: Record<string, unknown> | null = null;
                    if (activeExpId && encodeSeg(activeExpId)) {
                      const expRes = await callL3Json(
                        cfg,
                        "GET",
                        `/experiments/${encodeURIComponent(activeExpId)}`,
                        { timeoutMs: STATE_TIMEOUT_MS },
                      );
                      if (
                        expRes.status === 200 &&
                        isPlainObject(expRes.payload) &&
                        isPlainObject(expRes.payload.experiment)
                      ) {
                        activeExperiment = expRes.payload.experiment;
                      }
                    }

                    const requestedSourceId =
                      request.query.source_id ||
                      (typeof activeExperiment?.source_id === "string"
                        ? activeExperiment.source_id
                        : "") ||
                      selection.selected_source_id ||
                      (typeof sources[0]?.source_id === "string" ? sources[0].source_id : "");

                    const requestedBenchId =
                      request.query.benchmark_id ||
                      (typeof activeExperiment?.benchmark_id === "string"
                        ? activeExperiment.benchmark_id
                        : "") ||
                      selection.selected_benchmark_id ||
                      (typeof benchmarks[0]?.benchmark_id === "string"
                        ? benchmarks[0].benchmark_id
                        : "");

                    const [healthRes, benchRes, sessionsOutcome] = await Promise.all([
                      requestedSourceId && encodeSeg(requestedSourceId)
                        ? callL3Json(
                            cfg,
                            "GET",
                            `/sources/${encodeURIComponent(requestedSourceId)}/health`,
                            { timeoutMs: STATE_TIMEOUT_MS },
                          ).catch(() => null)
                        : Promise.resolve(null),
                      requestedBenchId && encodeSeg(requestedBenchId)
                        ? callL3Json(
                            cfg,
                            "GET",
                            `/benchmarks/${encodeURIComponent(requestedBenchId)}`,
                            { timeoutMs: STATE_TIMEOUT_MS },
                          ).catch(() => null)
                        : Promise.resolve(null),
                      callL3Json(cfg, "GET", "/sessions", {
                        query: {
                          limit: "30",
                          ...(requestedSourceId ? { source_id: requestedSourceId } : {}),
                        },
                        timeoutMs: STATE_TIMEOUT_MS,
                      })
                        .then((res) => ({ ok: true as const, res }))
                        .catch((err) => ({
                          ok: false as const,
                          message: err instanceof Error ? err.message : String(err),
                        })),
                    ]);

                    const activeSourceHealth =
                      healthRes && healthRes.status === 200 ? healthRes.payload : null;
                    const activeBenchmark =
                      benchRes &&
                      benchRes.status === 200 &&
                      isPlainObject(benchRes.payload) &&
                      isPlainObject(benchRes.payload.benchmark)
                        ? benchRes.payload.benchmark
                        : null;

                    let recent_sessions: Array<Record<string, unknown>> = [];
                    let recent_sessions_error: string | null = null;
                    if (!sessionsOutcome.ok) {
                      recent_sessions_error = `Failed to load sessions: ${sessionsOutcome.message}`;
                    } else if (
                      sessionsOutcome.res.status < 200 ||
                      sessionsOutcome.res.status >= 300
                    ) {
                      recent_sessions_error = extractErrorMessage(
                        sessionsOutcome.res.payload,
                        `L3 /console/v1/sessions returned HTTP ${sessionsOutcome.res.status}.`,
                      );
                    } else {
                      recent_sessions = parseRecentSessions(sessionsOutcome.res.payload);
                    }

                    return {
                      status: 200,
                      body: {
                        configured: true,
                        connection,
                        selection: {
                          ...selection,
                          selected_source_id: requestedSourceId || null,
                          selected_benchmark_id: requestedBenchId || null,
                          selected_exp_id: activeExpId,
                        },
                        session: sessionRes.payload,
                        sources,
                        benchmarks,
                        experiments,
                        active_experiment: activeExperiment,
                        active_benchmark: activeBenchmark,
                        active_source_health: activeSourceHealth,
                        recent_sessions,
                        recent_sessions_error,
                      },
                    };
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    return {
                      status: 200,
                      body: {
                        configured: true,
                        connection: { ...connection, error: `L3 unreachable: ${msg}` },
                        selection,
                        session: null,
                        sources: [],
                        benchmarks: [],
                        experiments: [],
                        active_experiment: null,
                        active_benchmark: null,
                        active_source_health: null,
                        recent_sessions: [],
                        recent_sessions_error: null,
                      },
                    };
                  }
                }

                // All routes below fail closed when L3 is not configured.
                if (resolved.config === null) {
                  return errorResponse(
                    503,
                    "l3_not_configured",
                    resolved.error ?? "Configure L3 Server URL and Console Token first.",
                  );
                }
                const cfg = resolved.config;

                // Sources
                let match: RegExpMatchArray | null;
                if (
                  (request.method === "PUT" || request.method === "DELETE") &&
                  (match = route.match(/^\/sources\/([^/]+)$/)) !== null
                ) {
                  const id = encodeSeg(decodeURIComponent(match[1]!));
                  if (!id) return errorResponse(400, "invalid_request", "Invalid source_id.");
                  return forwardL3(cfg, request.method, `/sources/${id}`, {
                    body: request.body,
                  });
                }

                if (
                  request.method === "GET" &&
                  (match = route.match(/^\/sources\/([^/]+)\/health$/)) !== null
                ) {
                  const id = encodeSeg(decodeURIComponent(match[1]!));
                  if (!id) return errorResponse(400, "invalid_request", "Invalid source_id.");
                  return forwardL3(cfg, "GET", `/sources/${id}/health`);
                }

                if (
                  request.method === "POST" &&
                  (match = route.match(/^\/sources\/([^/]+)\/skills\/rollback$/)) !== null
                ) {
                  const id = encodeSeg(decodeURIComponent(match[1]!));
                  if (!id) return errorResponse(400, "invalid_request", "Invalid source_id.");
                  return forwardL3(cfg, "POST", `/sources/${id}/skills/rollback`, {
                    body: request.body,
                  });
                }

                // Sessions
                if (request.method === "GET" && route === "/sessions") {
                  return forwardL3(cfg, "GET", "/sessions", { query: request.query });
                }

                if (
                  request.method === "GET" &&
                  (match = route.match(/^\/sessions\/([^/]+)\/([^/]+)$/)) !== null
                ) {
                  const sourceId = encodeSeg(decodeURIComponent(match[1]!));
                  const sessionId = encodeSeg(decodeURIComponent(match[2]!));
                  if (!sourceId || !sessionId) {
                    return errorResponse(400, "invalid_request", "Invalid session path.");
                  }
                  return forwardL3(cfg, "GET", `/sessions/${sourceId}/${sessionId}`);
                }

                // Benchmarks
                if (request.method === "POST" && route === "/benchmarks/import") {
                  return forwardL3(cfg, "POST", "/benchmarks/import", {
                    body: request.body,
                    timeoutMs: 120_000,
                  });
                }

                if (
                  request.method === "GET" &&
                  (match = route.match(/^\/benchmarks\/([^/]+)$/)) !== null
                ) {
                  const id = encodeSeg(decodeURIComponent(match[1]!));
                  if (!id) return errorResponse(400, "invalid_request", "Invalid benchmark_id.");
                  return forwardL3(cfg, "GET", `/benchmarks/${id}`);
                }

                if (
                  request.method === "GET" &&
                  (match = route.match(/^\/benchmarks\/([^/]+)\/cases\/([^/]+)$/)) !== null
                ) {
                  const benchId = encodeSeg(decodeURIComponent(match[1]!));
                  const caseId = encodeSeg(decodeURIComponent(match[2]!));
                  if (!benchId || !caseId) {
                    return errorResponse(400, "invalid_request", "Invalid case path.");
                  }
                  return forwardL3(cfg, "GET", `/benchmarks/${benchId}/cases/${caseId}`, {
                    query: request.query,
                  });
                }

                // Experiments
                if (request.method === "POST" && route === "/experiments") {
                  return forwardL3(cfg, "POST", "/experiments", { body: request.body });
                }

                if (
                  request.method === "GET" &&
                  (match = route.match(/^\/experiments\/([^/]+)$/)) !== null
                ) {
                  const expId = encodeSeg(decodeURIComponent(match[1]!));
                  if (!expId) return errorResponse(400, "invalid_request", "Invalid exp_id.");
                  return forwardL3(cfg, "GET", `/experiments/${expId}`);
                }

                if (
                  request.method === "PATCH" &&
                  (match = route.match(/^\/experiments\/([^/]+)\/split$/)) !== null
                ) {
                  const expId = encodeSeg(decodeURIComponent(match[1]!));
                  if (!expId) return errorResponse(400, "invalid_request", "Invalid exp_id.");
                  return forwardL3(cfg, "PATCH", `/experiments/${expId}/split`, {
                    body: request.body,
                  });
                }

                if (
                  request.method === "POST" &&
                  (match = route.match(/^\/experiments\/([^/]+)\/rounds\/next$/)) !== null
                ) {
                  const expId = encodeSeg(decodeURIComponent(match[1]!));
                  if (!expId) return errorResponse(400, "invalid_request", "Invalid exp_id.");
                  return forwardL3(cfg, "POST", `/experiments/${expId}/rounds/next`, {
                    body: request.body,
                  });
                }

                if (
                  request.method === "POST" &&
                  (match = route.match(
                    /^\/experiments\/([^/]+)\/rounds\/(\d+)\/stages\/([^/]+)\/run$/,
                  )) !== null
                ) {
                  const expId = encodeSeg(decodeURIComponent(match[1]!));
                  const round = match[2]!;
                  const stage = decodeURIComponent(match[3]!);
                  if (!expId || !STAGES.has(stage)) {
                    return errorResponse(400, "invalid_request", "Invalid stage run request.");
                  }
                  return forwardL3(
                    cfg,
                    "POST",
                    `/experiments/${expId}/rounds/${round}/stages/${encodeURIComponent(stage)}/run`,
                    { body: request.body },
                  );
                }

                if (
                  request.method === "POST" &&
                  (match = route.match(/^\/experiments\/([^/]+)\/rounds\/(\d+)\/deploy$/)) !== null
                ) {
                  const expId = encodeSeg(decodeURIComponent(match[1]!));
                  const round = match[2]!;
                  if (!expId) return errorResponse(400, "invalid_request", "Invalid exp_id.");
                  return forwardL3(cfg, "POST", `/experiments/${expId}/rounds/${round}/deploy`, {
                    body: request.body,
                  });
                }

                if (
                  request.method === "POST" &&
                  (match = route.match(/^\/experiments\/([^/]+)\/rounds\/(\d+)\/proof-bundle$/)) !==
                    null
                ) {
                  const expId = encodeSeg(decodeURIComponent(match[1]!));
                  const round = match[2]!;
                  if (!expId) return errorResponse(400, "invalid_request", "Invalid exp_id.");
                  return forwardL3(
                    cfg,
                    "POST",
                    `/experiments/${expId}/rounds/${round}/proof-bundle`,
                    { body: request.body },
                  );
                }

                // SSE stream proxy for run events
                if (
                  request.method === "GET" &&
                  (match = route.match(/^\/runs\/([^/]+)\/events$/)) !== null
                ) {
                  const runId = encodeSeg(decodeURIComponent(match[1]!));
                  if (!runId) return errorResponse(400, "invalid_request", "Invalid run_id.");
                  const sseUrl = new URL(`${cfg.l3_url}/console/v1/runs/${runId}/events`);
                  const upstreamHeaders: Record<string, string> = {
                    authorization: `Bearer ${cfg.console_token}`,
                    accept: "text/event-stream",
                  };
                  const lastEventId = request.headers["last-event-id"];
                  if (lastEventId) upstreamHeaders["last-event-id"] = lastEventId;

                  try {
                    const upstream = await fetch(sseUrl, {
                      method: "GET",
                      headers: upstreamHeaders,
                      redirect: "error",
                    });
                    if (!upstream.ok || !upstream.body) {
                      const text = await upstream.text().catch(() => "");
                      return errorResponse(
                        upstream.status || 502,
                        "sse_error",
                        text || `Upstream SSE returned HTTP ${upstream.status}.`,
                      );
                    }
                    const bodyStream = upstream.body;
                    async function* relay(): AsyncGenerator<Uint8Array> {
                      const reader = bodyStream.getReader();
                      try {
                        while (true) {
                          const { done, value } = await reader.read();
                          if (done) break;
                          if (value && value.byteLength > 0) yield value;
                        }
                      } finally {
                        await reader.cancel().catch(() => undefined);
                      }
                    }
                    return {
                      status: 200,
                      headers: {
                        "content-type": "text/event-stream; charset=utf-8",
                        "cache-control": "no-cache",
                      },
                      stream: relay(),
                    };
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    return errorResponse(502, "l3_unreachable", `SSE stream failed: ${msg}`);
                  }
                }

                return errorResponse(404, "not_found", `Unknown RSI workbench route: ${route}`);
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
