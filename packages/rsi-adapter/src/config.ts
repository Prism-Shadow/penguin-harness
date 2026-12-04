/**
 * Process configuration. Explicit options win over the environment, and the environment wins
 * over the defaults. Paths stay absolute so a later cwd change cannot move the database.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  PROOF_KEY_ID_PATTERN,
  type AccessLevel,
  type ConnectionMode,
  type ProofPublicKeyInput,
  type VisibilityMap,
} from "@prismshadow/rsi-protocol";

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

const PROFILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ADAPTER_DRIVERS = ["penguin", "codex"] as const;
export type AdapterDriverKind = (typeof ADAPTER_DRIVERS)[number];

export interface AdapterOptions {
  driver?: AdapterDriverKind;
  profile?: string;
  codexHome?: string;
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
  connectionModes?: readonly ConnectionMode[];
  trustedProofKeys?: Readonly<Record<string, ProofPublicKeyInput>>;
  trustedProofKeysFile?: string;
  requireProofSignature?: boolean;
  evalImage?: string;
}

export interface AdapterConfig {
  driver: AdapterDriverKind;
  profile?: string;
  codexHome: string;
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
  trustedProofKeys?: Readonly<Record<string, ProofPublicKeyInput>>;
  requireProofSignature?: boolean;
  evalImage?: string;
}

export function resolveConfig(
  options: AdapterOptions = {},
  env: NodeJS.ProcessEnv = process.env,
): AdapterConfig {
  const driver = parseDriverKind(options.driver ?? env.RSI_ADAPTER_DRIVER);
  const profile = validateProfile(blankToUndefined(options.profile ?? env.RSI_ADAPTER_PROFILE));
  const host =
    blankToUndefined(options.host) ?? blankToUndefined(env.RSI_ADAPTER_HOST) ?? "127.0.0.1";
  const port = options.port ?? readPort(env.RSI_ADAPTER_PORT) ?? 7374;
  const baseStateDir = path.resolve(
    blankToUndefined(options.stateDir) ??
      blankToUndefined(env.RSI_ADAPTER_HOME) ??
      defaultStateDir(),
  );
  const stateDir = profile !== undefined ? path.join(baseStateDir, profile) : baseStateDir;
  const penguinDataDir = path.resolve(
    blankToUndefined(options.penguinDataDir) ??
      blankToUndefined(env.PENGUIN_HOME) ??
      defaultPenguinDataDir(),
  );
  const codexHome = path.resolve(
    blankToUndefined(options.codexHome) ??
      blankToUndefined(env.RSI_ADAPTER_CODEX_HOME) ??
      blankToUndefined(env.CODEX_HOME) ??
      defaultCodexHome(),
  );
  const penguinServerUrl = blankToUndefined(options.penguinServerUrl ?? env.PENGUIN_SERVER_URL);
  const controlTokens =
    options.controlTokens ??
    (env.RSI_CONTROL_TOKEN !== undefined && env.RSI_CONTROL_TOKEN !== ""
      ? [{ token: env.RSI_CONTROL_TOKEN, scopes: CONTROL_SCOPES }]
      : []);
  const trustedProofKeys = resolveTrustedProofKeys(options, env);
  const requireProofSignature =
    options.requireProofSignature ??
    readStrictBoolean(
      env.RSI_ADAPTER_REQUIRE_PROOF_SIGNATURE,
      "RSI_ADAPTER_REQUIRE_PROOF_SIGNATURE",
    );
  const connectionModes = options.connectionModes ??
    parseConnectionModes(blankToUndefined(env.RSI_ADAPTER_CONNECTION_MODES)) ?? ["push", "pull"];
  const defaultSource =
    driver === "codex"
      ? defaultCodexSourceId(codexHome, profile)
      : defaultSourceId(penguinDataDir, profile);
  return {
    driver,
    ...(profile !== undefined ? { profile } : {}),
    codexHome,
    host,
    port,
    stateDir,
    penguinDataDir,
    sourceId: blankToUndefined(options.sourceId) ?? defaultSource,
    projectId: options.projectId ?? "default_project",
    agentId: blankToUndefined(options.agentId),
    rsiServerUrl: blankToUndefined(options.rsiServerUrl ?? env.RSI_SERVER_URL),
    penguinServerUrl,
    controlTokens,
    ingestToken: blankToUndefined(options.ingestToken ?? env.RSI_INGEST_TOKEN),
    visibility: options.visibility ?? FULL_VISIBILITY,
    statusOverlay: options.statusOverlay ?? penguinServerUrl !== undefined,
    connectionModes,
    accessLevel: "white_box",
    harnessVersion: options.harnessVersion,
    ...(trustedProofKeys !== undefined ? { trustedProofKeys } : {}),
    ...(requireProofSignature !== undefined ? { requireProofSignature } : {}),
    evalImage: blankToUndefined(options.evalImage ?? env.RSI_EVAL_IMAGE),
  };
}

function normalizePathForHash(dirPath: string): string {
  const resolved = path.resolve(dirPath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function defaultCodexHome(): string {
  return path.join(os.homedir(), ".codex");
}

function defaultCodexSourceId(codexHome: string, profile?: string): string {
  const digest = createHash("sha256")
    .update(`codex\0${os.hostname()}\0${normalizePathForHash(codexHome)}\0${profile ?? ""}`)
    .digest("hex");
  return `codex-${digest.slice(0, 16)}`;
}

function parseConnectionModes(raw: string | undefined): readonly ConnectionMode[] | undefined {
  if (raw === undefined) return undefined;
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p !== "");
  if (parts.length === 0) return undefined;
  const valid: ConnectionMode[] = [];
  for (const part of parts) {
    if (part !== "push" && part !== "pull") {
      throw new Error(
        `RSI_ADAPTER_CONNECTION_MODES must contain "push" or "pull", got ${JSON.stringify(raw)}.`,
      );
    }
    if (!valid.includes(part)) valid.push(part);
  }
  return valid;
}

function parseDriverKind(raw: string | undefined): AdapterDriverKind {
  if (raw === undefined || raw === "") return "penguin";
  if (raw === "penguin" || raw === "codex") return raw;
  throw new Error(`RSI_ADAPTER_DRIVER must be "penguin" or "codex", got ${JSON.stringify(raw)}.`);
}

function validateProfile(profile: string | undefined): string | undefined {
  if (profile === undefined) return undefined;
  if (!PROFILE_PATTERN.test(profile)) {
    throw new Error(`Invalid adapter profile name ${JSON.stringify(profile)}.`);
  }
  return profile;
}

const BASE64URL_32_BYTES = /^[A-Za-z0-9_-]{43}$/;
const PUBLIC_PEM_PREFIX = "-----BEGIN PUBLIC KEY-----";

export function parseStrictBoolean(value: string, label: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new Error(`${label} must be true, false, 1, or 0, got ${JSON.stringify(value)}.`);
}

export function parseTrustedProofKeysJson(
  raw: string,
  sourceLabel = "trusted_proof_keys",
): Record<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${sourceLabel} is not valid JSON: ${message}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${sourceLabel} must be a JSON object.`);
  }
  const obj = parsed as Record<string, unknown>;
  const out = Object.create(null) as Record<string, string>;

  const recordKey = (keyId: unknown, publicKey: unknown): void => {
    if (typeof keyId !== "string" || !PROOF_KEY_ID_PATTERN.test(keyId)) {
      throw new Error(`${sourceLabel} contains an invalid key_id: ${JSON.stringify(keyId)}.`);
    }
    if (
      typeof publicKey !== "string" ||
      publicKey === "" ||
      (!BASE64URL_32_BYTES.test(publicKey) && !publicKey.trimStart().startsWith(PUBLIC_PEM_PREFIX))
    ) {
      throw new Error(
        `${sourceLabel} entry ${keyId} must be a 43-char base64url key or SPKI PEM public key.`,
      );
    }
    if (Object.hasOwn(out, keyId)) {
      throw new Error(`${sourceLabel} contains duplicate key_id ${JSON.stringify(keyId)}.`);
    }
    Object.defineProperty(out, keyId, {
      value: publicKey,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  };

  if (Object.hasOwn(obj, "keys") && typeof obj.keys !== "string") {
    const keysField = obj.keys;
    if (!Array.isArray(keysField) || Object.keys(obj).length !== 1) {
      throw new Error(
        `${sourceLabel} using { "keys": [...] } format must only contain an array of key entries.`,
      );
    }
    for (const item of keysField) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        throw new Error(`${sourceLabel}.keys items must be objects with key_id and public_key.`);
      }
      const entry = item as Record<string, unknown>;
      recordKey(entry.key_id, entry.public_key);
    }
    return out;
  }

  for (const [keyId, publicKey] of Object.entries(obj)) {
    recordKey(keyId, publicKey);
  }
  return out;
}

function resolveTrustedProofKeys(
  options: AdapterOptions,
  env: NodeJS.ProcessEnv,
): Readonly<Record<string, ProofPublicKeyInput>> | undefined {
  if (options.trustedProofKeys !== undefined) return options.trustedProofKeys;
  const optionFile = blankToUndefined(options.trustedProofKeysFile);
  if (optionFile !== undefined) {
    return loadTrustedProofKeysFile(optionFile, "trustedProofKeysFile");
  }
  const inline = blankToUndefined(env.RSI_ADAPTER_TRUSTED_PROOF_KEYS);
  if (inline !== undefined) {
    return parseTrustedProofKeysJson(inline, "RSI_ADAPTER_TRUSTED_PROOF_KEYS");
  }
  const file = blankToUndefined(env.RSI_ADAPTER_TRUSTED_PROOF_KEYS_FILE);
  if (file !== undefined) {
    return loadTrustedProofKeysFile(file, "RSI_ADAPTER_TRUSTED_PROOF_KEYS_FILE");
  }
  return undefined;
}

function loadTrustedProofKeysFile(filePath: string, sourceLabel: string): Record<string, string> {
  const resolved = path.resolve(filePath);
  let raw: string;
  try {
    raw = readFileSync(resolved, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read ${sourceLabel} (${resolved}): ${message}`);
  }
  return parseTrustedProofKeysJson(raw, `${sourceLabel} (${resolved})`);
}

function readStrictBoolean(value: string | undefined, label: string): boolean | undefined {
  if (value === undefined || value === "") return undefined;
  return parseStrictBoolean(value, label);
}

function defaultStateDir(): string {
  return path.join(os.homedir(), ".penguin", "rsi-adapter");
}

function defaultPenguinDataDir(): string {
  return path.join(os.homedir(), ".penguin", "data");
}

/** Stable across restarts: host name plus normalized data directory (and profile when set), never cwd. */
function defaultSourceId(penguinDataDir: string, profile?: string): string {
  const key =
    profile === undefined
      ? `penguin\0${os.hostname()}\0${normalizePathForHash(penguinDataDir)}`
      : `penguin\0${os.hostname()}\0${normalizePathForHash(penguinDataDir)}\0${profile}`;
  const digest = createHash("sha256").update(key).digest("hex");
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
