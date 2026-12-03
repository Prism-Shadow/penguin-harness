import os from "node:os";
import path from "node:path";
import { parseCidrList } from "./client/ssrf.js";

export interface RsiServerConfig {
  host: string;
  port: number;
  dataDir: string;
  /** Set when `RSI_ADMIN_TOKEN` or `opts.adminToken` supplies the token. Absent means load or create the file. */
  adminToken?: string;
  /** Set when `RSI_MASTER_KEY` or `opts.masterKey` supplies the 32-byte key. Absent means load or create `master.key`. */
  masterKey?: string;
  requireHttpsForRemote: boolean;
  allowLoopbackAdapter: boolean;
  allowedAdapterCidrs: readonly string[];
  allowedAdapterHosts: readonly string[];
  adapterCaCertPath?: string;
  gcTtlDays: number;
  gcIntervalMs: number;
  experimentDriversModule?: string;
  experimentModelUrl?: string;
  experimentModelApiKey?: string;
  experimentModel?: string;
  experimentModelTimeoutMs: number;
  /** Docker image for platform-side isolated evaluation; the shared cell's default when absent. */
  experimentEvalImage?: string;
  /** Codex home whose `auth.json` is copied into each platform eval cell. */
  experimentEvalCodexHome?: string;
}

export interface RsiServerOptions {
  host?: string;
  port?: number;
  dataDir?: string;
  adminToken?: string;
  masterKey?: string;
  requireHttpsForRemote?: boolean;
  allowLoopbackAdapter?: boolean;
  allowedAdapterCidrs?: readonly string[];
  allowedAdapterHosts?: readonly string[];
  adapterCaCertPath?: string;
  gcTtlDays?: number;
  gcIntervalMs?: number;
  experimentDriversModule?: string;
  experimentModelUrl?: string;
  experimentModelApiKey?: string;
  experimentModel?: string;
  experimentModelTimeoutMs?: number;
  experimentEvalImage?: string;
  experimentEvalCodexHome?: string;
}

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 7373;
const DEFAULT_GC_TTL_DAYS = 30;
const DEFAULT_GC_INTERVAL_MS = 3_600_000;

function envString(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
}

function parsePort(raw: string | number, label: string): number {
  const port = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`${label} must be an integer from 0 to 65535.`);
  }
  return port;
}

function parseBoolean(raw: string | undefined, label: string, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  const norm = raw.trim().toLowerCase();
  if (norm === "true" || norm === "1") return true;
  if (norm === "false" || norm === "0") return false;
  throw new Error(`${label} must be true, false, 1, or 0.`);
}

function parseIntMin(
  raw: string | number | undefined,
  label: string,
  min: number,
  fallback: number,
): number {
  if (raw === undefined) return fallback;
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(num) || num < min) {
    throw new Error(`${label} must be an integer >= ${min}.`);
  }
  return num;
}

function parseCommaList(raw: string | undefined): string[] {
  if (raw === undefined) return [];
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

/** Options win over the environment, and the environment wins over the defaults. */
export function resolveConfig(opts: RsiServerOptions = {}): RsiServerConfig {
  const host = opts.host ?? envString("RSI_SERVER_HOST") ?? DEFAULT_HOST;
  const port = parsePort(
    opts.port ?? envString("RSI_SERVER_PORT") ?? DEFAULT_PORT,
    opts.port !== undefined ? "port" : "RSI_SERVER_PORT",
  );
  const dataDir = path.resolve(
    opts.dataDir ??
      envString("RSI_SERVER_HOME") ??
      path.join(os.homedir(), ".penguin", "rsi-server"),
  );
  const adminToken = opts.adminToken ?? envString("RSI_ADMIN_TOKEN");
  const masterKey = opts.masterKey ?? envString("RSI_MASTER_KEY");
  const requireHttpsForRemote =
    opts.requireHttpsForRemote ??
    parseBoolean(envString("RSI_REQUIRE_HTTPS_ADAPTER"), "RSI_REQUIRE_HTTPS_ADAPTER", true);
  const allowLoopbackAdapter =
    opts.allowLoopbackAdapter ??
    parseBoolean(envString("RSI_ALLOW_LOOPBACK_ADAPTER"), "RSI_ALLOW_LOOPBACK_ADAPTER", true);
  const allowedAdapterCidrs =
    opts.allowedAdapterCidrs ?? parseCommaList(envString("RSI_ALLOWED_ADAPTER_CIDRS"));
  if (allowedAdapterCidrs.length > 0) parseCidrList(allowedAdapterCidrs);
  const allowedAdapterHosts =
    opts.allowedAdapterHosts ?? parseCommaList(envString("RSI_ALLOWED_ADAPTER_HOSTS"));
  const rawCaPath = opts.adapterCaCertPath ?? envString("RSI_ADAPTER_CA_CERT");
  const adapterCaCertPath = rawCaPath === undefined ? undefined : path.resolve(rawCaPath);
  const gcTtlDays = parseIntMin(
    opts.gcTtlDays ?? envString("RSI_GC_TTL_DAYS"),
    opts.gcTtlDays !== undefined ? "gcTtlDays" : "RSI_GC_TTL_DAYS",
    1,
    DEFAULT_GC_TTL_DAYS,
  );
  const gcIntervalMs = parseIntMin(
    opts.gcIntervalMs ?? envString("RSI_GC_INTERVAL_MS"),
    opts.gcIntervalMs !== undefined ? "gcIntervalMs" : "RSI_GC_INTERVAL_MS",
    0,
    DEFAULT_GC_INTERVAL_MS,
  );
  const rawDriversModule =
    opts.experimentDriversModule ?? envString("RSI_EXPERIMENT_DRIVERS_MODULE");
  const experimentDriversModule =
    rawDriversModule === undefined ? undefined : path.resolve(rawDriversModule);
  const experimentModelUrl = opts.experimentModelUrl ?? envString("RSI_EXPERIMENT_MODEL_URL");
  const experimentModelApiKey =
    opts.experimentModelApiKey ?? envString("RSI_EXPERIMENT_MODEL_API_KEY");
  const experimentModel = opts.experimentModel ?? envString("RSI_EXPERIMENT_MODEL");
  if ((experimentModelUrl === undefined) !== (experimentModel === undefined)) {
    throw new Error(
      "experimentModelUrl and experimentModel must be set together (or RSI_EXPERIMENT_MODEL_URL and RSI_EXPERIMENT_MODEL).",
    );
  }
  const experimentModelTimeoutMs = parseIntMin(
    opts.experimentModelTimeoutMs ?? envString("RSI_EXPERIMENT_MODEL_TIMEOUT_MS"),
    opts.experimentModelTimeoutMs !== undefined
      ? "experimentModelTimeoutMs"
      : "RSI_EXPERIMENT_MODEL_TIMEOUT_MS",
    1_000,
    120_000,
  );
  const experimentEvalImage = opts.experimentEvalImage ?? envString("RSI_EXPERIMENT_EVAL_IMAGE");
  const rawCodexHome =
    opts.experimentEvalCodexHome ??
    envString("RSI_EXPERIMENT_CODEX_HOME") ??
    envString("CODEX_HOME");
  const experimentEvalCodexHome =
    rawCodexHome === undefined ? undefined : path.resolve(rawCodexHome);
  return {
    host,
    port,
    dataDir,
    ...(adminToken !== undefined ? { adminToken } : {}),
    ...(masterKey !== undefined ? { masterKey } : {}),
    requireHttpsForRemote,
    allowLoopbackAdapter,
    allowedAdapterCidrs,
    allowedAdapterHosts,
    ...(adapterCaCertPath !== undefined ? { adapterCaCertPath } : {}),
    gcTtlDays,
    gcIntervalMs,
    ...(experimentDriversModule !== undefined ? { experimentDriversModule } : {}),
    ...(experimentModelUrl !== undefined ? { experimentModelUrl } : {}),
    ...(experimentModelApiKey !== undefined ? { experimentModelApiKey } : {}),
    ...(experimentModel !== undefined ? { experimentModel } : {}),
    experimentModelTimeoutMs,
    ...(experimentEvalImage !== undefined ? { experimentEvalImage } : {}),
    ...(experimentEvalCodexHome !== undefined ? { experimentEvalCodexHome } : {}),
  };
}
