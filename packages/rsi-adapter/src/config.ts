/**
 * Process configuration. Explicit options win over the environment, and the environment wins
 * over the defaults. Paths stay absolute so a later cwd change cannot move the database.
 */
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import type { AccessLevel, ConnectionMode, VisibilityMap } from "@prismshadow/rsi-protocol";

export const FULL_VISIBILITY: VisibilityMap = {
  messages: "available",
  tool_calls: "available",
  skill_usage: "available",
  subagents: "available",
  raw_log: "available",
};

export const CONTROL_SCOPES = [
  "control:read",
  "skills:write",
  "hooks:read",
  "hooks:manage",
  "eval:run",
] as const;

export type ControlScope = (typeof CONTROL_SCOPES)[number];

export interface ControlTokenInput {
  token: string;
  scopes: readonly string[];
}

export interface AdapterOptions {
  host?: string;
  port?: number;
  stateDir?: string;
  penguinDataDir?: string;
  sourceId?: string;
  projectId?: string;
  agentId?: string;
  rsiServerUrl?: string;
  penguinServerUrl?: string;
  controlTokens?: readonly ControlTokenInput[];
  ingestToken?: string;
  visibility?: VisibilityMap;
  /** When omitted, the overlay is on exactly when a Penguin server URL is set. */
  statusOverlay?: boolean;
  harnessVersion?: string;
}

export interface AdapterConfig {
  host: string;
  port: number;
  stateDir: string;
  penguinDataDir: string;
  sourceId: string;
  projectId: string;
  agentId?: string;
  rsiServerUrl?: string;
  penguinServerUrl?: string;
  controlTokens: readonly ControlTokenInput[];
  ingestToken?: string;
  visibility: VisibilityMap;
  statusOverlay: boolean;
  connectionModes: readonly ConnectionMode[];
  accessLevel: AccessLevel;
  harnessVersion?: string;
}

export function resolveConfig(
  options: AdapterOptions = {},
  env: NodeJS.ProcessEnv = process.env,
): AdapterConfig {
  const host = options.host ?? env.RSI_ADAPTER_HOST ?? "127.0.0.1";
  const port = options.port ?? readPort(env.RSI_ADAPTER_PORT) ?? 7374;
  const stateDir = path.resolve(options.stateDir ?? env.RSI_ADAPTER_HOME ?? defaultStateDir());
  const penguinDataDir = path.resolve(
    options.penguinDataDir ?? env.PENGUIN_HOME ?? defaultPenguinDataDir(),
  );
  const penguinServerUrl = blankToUndefined(options.penguinServerUrl ?? env.PENGUIN_SERVER_URL);
  const controlTokens =
    options.controlTokens ??
    (env.RSI_CONTROL_TOKEN !== undefined && env.RSI_CONTROL_TOKEN !== ""
      ? [{ token: env.RSI_CONTROL_TOKEN, scopes: CONTROL_SCOPES }]
      : []);
  return {
    host,
    port,
    stateDir,
    penguinDataDir,
    sourceId: options.sourceId ?? defaultSourceId(penguinDataDir),
    projectId: options.projectId ?? "default_project",
    agentId: blankToUndefined(options.agentId),
    rsiServerUrl: blankToUndefined(options.rsiServerUrl ?? env.RSI_SERVER_URL),
    penguinServerUrl,
    controlTokens,
    ingestToken: blankToUndefined(options.ingestToken ?? env.RSI_INGEST_TOKEN),
    visibility: options.visibility ?? FULL_VISIBILITY,
    statusOverlay: options.statusOverlay ?? penguinServerUrl !== undefined,
    connectionModes: ["push", "pull"],
    accessLevel: "white_box",
    harnessVersion: options.harnessVersion,
  };
}

function defaultStateDir(): string {
  return path.join(os.homedir(), ".penguin", "rsi-adapter");
}

function defaultPenguinDataDir(): string {
  return path.join(os.homedir(), ".penguin", "data");
}

/** Stable across restarts: host name plus the Penguin data directory, never the cwd. */
function defaultSourceId(penguinDataDir: string): string {
  const digest = createHash("sha256")
    .update(`penguin\0${os.hostname()}\0${penguinDataDir}`)
    .digest("hex");
  return `penguin-${digest.slice(0, 16)}`;
}

function readPort(value: string | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`RSI_ADAPTER_PORT must be an integer from 0 to 65535, got ${value}.`);
  }
  return port;
}

function blankToUndefined(value: string | undefined): string | undefined {
  if (value === undefined || value === "") return undefined;
  return value;
}
