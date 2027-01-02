/**
 * Post-Deployment Evolution Freeze (PRFC-0033): canonical integrity sealing, fail-closed
 * verification, append-only audit logging, and frozen-surface path containment for an Agent.
 *
 * Freezing an Agent locks its Frozen State Surface (`agent_state/`, the seal file
 * `evolution_freeze.json`, and the append-only audit log `evolution_freeze_audit.jsonl`) while
 * keeping Writable Runtime Ephemera (`traces/`, `scratchpad/`, `app/`, `workspaces/`,
 * `snapshots/`) writable.
 *
 * The seal lives beside `agent_state/` rather than inside it so hashing the directory has no
 * circular dependency and an out-of-band edit to `system_config.yaml` cannot silently clear the
 * freeze flag.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { atomicWriteFile } from "../internal/atomic-write.js";
import {
  EVOLUTION_FREEZE_AUDIT_FILENAME,
  EVOLUTION_FREEZE_SEAL_FILENAME,
  agentDir,
  agentStateDirFrom,
  evolutionFreezeRegistryPath,
} from "./paths.js";

/** Current schema version of `evolution_freeze.json`. */
export const EVOLUTION_FREEZE_SCHEMA_VERSION = 1 as const;

/** How Memory behaves while an Agent is frozen. */
export type EvolutionFreezeMemoryMode = "read_only" | "disabled";

/** How installed hooks under `agent_state/hooks/` behave while an Agent is frozen. */
export type EvolutionFreezeHooksPolicy = "disabled" | "read_only_verified";

/** Enforcement policy recorded inside a Freeze Seal. */
export interface EvolutionFreezePolicy {
  /** Whether existing Memory indexes stay readable (`read_only`) or are omitted (`disabled`). */
  memory_mode: EvolutionFreezeMemoryMode;
  /** Whether installed hooks are skipped (`disabled`) or allowed only under verified read-only mode. */
  hooks_policy: EvolutionFreezeHooksPolicy;
  /** Mandatory in v1: frozen Agents refuse unconfined Sessions. */
  require_sandbox: true;
  /**
   * When false (default), `.vault.toml` is hashed into the seal. Setting true excludes
   * `.vault.toml` from the manifest so operators can rotate Agent secrets without unfreezing,
   * while runtime file tools remain blocked from writing inside `agent_state/`.
   */
  allow_vault_updates: boolean;
}

/** Default strict policy for newly frozen Agents. */
export const DEFAULT_EVOLUTION_FREEZE_POLICY: Readonly<EvolutionFreezePolicy> = {
  memory_mode: "read_only",
  hooks_policy: "disabled",
  require_sandbox: true,
  allow_vault_updates: false,
};

/** One regular file recorded in the canonical Frozen State Surface manifest. */
export interface EvolutionFreezeEntry {
  /** Relative POSIX path inside `agent_state/` (using `/` separators, never starting with `/`). */
  path: string;
  /** Lowercase hex SHA-256 digest of the file's raw bytes. */
  sha256: string;
  /** Exact file size in bytes. */
  size: number;
}

/** Optional detached enterprise signature envelope over the canonical seal payload. */
export interface EvolutionFreezeSignature {
  key_id: string;
  algorithm: string;
  value: string;
}

/** On-disk canonical Freeze Seal stored at `<agentDir>/evolution_freeze.json`. */
export interface EvolutionFreezeSeal {
  schema_version: typeof EVOLUTION_FREEZE_SCHEMA_VERSION;
  project_id: string;
  agent_id: string;
  frozen_at: string;
  frozen_by: string;
  reason: string;
  source_snapshot_ref?: string;
  policy: EvolutionFreezePolicy;
  hash_algorithm: "sha256";
  surface_root_digest: string;
  entries: EvolutionFreezeEntry[];
  signature?: EvolutionFreezeSignature;
}

/** Coordinates identifying one Agent on disk. */
export interface EvolutionFreezeAgentCoords {
  root: string;
  projectId: string;
  agentId: string;
  /**
   * Optional authoritative Agent directory on disk (e.g. when opened via `Agent.openAtDirectory`
   * against an independent directory copy). When provided, seal, audit log, and `agent_state/`
   * resolve under `agentDir`; the Project-level registry is consulted only when `agentDir`
   * matches the canonical `agentDir(root, projectId, agentId)`.
   */
  agentDir?: string;
}

/** File-level drift detected when verifying a frozen Agent against its seal. */
export interface EvolutionFreezeDrift {
  added: string[];
  removed: string[];
  modified: string[];
  symlinks: string[];
}

/** Result of computing the canonical manifest for `agent_state/`. */
export interface FrozenSurfaceManifest {
  entries: EvolutionFreezeEntry[];
  surfaceRootDigest: string;
  symlinks: string[];
}

/** Audit event types recorded in `<agentDir>/evolution_freeze_audit.jsonl`. */
export type EvolutionFreezeAuditEventType =
  "freeze" | "unfreeze" | "verify_ok" | "verify_failed" | "write_denied" | "unconfined_refused";

/** One line of `<agentDir>/evolution_freeze_audit.jsonl`. */
export interface EvolutionFreezeAuditEvent {
  timestamp: string;
  event: EvolutionFreezeAuditEventType;
  project_id: string;
  agent_id: string;
  actor: string;
  surface_root_digest?: string;
  detail?: Record<string, unknown>;
}

/** Verification outcome when an Agent is checked before context open or on demand. */
export type EvolutionFreezeVerificationResult =
  { frozen: false } | { frozen: true; seal: EvolutionFreezeSeal };

/** Options for {@link freezeAgentEvolution}. */
export interface FreezeAgentEvolutionOptions extends EvolutionFreezeAgentCoords {
  /** Authenticated human administrator identifier; non-human actors are rejected. */
  frozenBy: string;
  /** Non-empty change-control reason (release ticket, audit ID, etc.). */
  reason: string;
  /** Optional snapshot ID or `agent_state.git` commit SHA. */
  sourceSnapshotRef?: string;
  /** Optional policy overrides merged onto {@link DEFAULT_EVOLUTION_FREEZE_POLICY}. */
  policy?: Partial<Omit<EvolutionFreezePolicy, "require_sandbox">>;
  /** Optional file permission mode for `evolution_freeze.json` (default `0o644`). */
  mode?: number;
  /** Optional detached signature envelope attached by an external signer. */
  signature?: EvolutionFreezeSignature;
  /** Optional clock override for deterministic testing. */
  now?: () => Date;
}

/** Computes a canonical SHA-256 digest over the administrator-approved freeze policy. */
export function computeEvolutionFreezePolicyDigest(policy: EvolutionFreezePolicy): string {
  const canonical = JSON.stringify({
    allow_vault_updates: policy.allow_vault_updates,
    hooks_policy: policy.hooks_policy,
    memory_mode: policy.memory_mode,
    require_sandbox: policy.require_sandbox,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function parseFreezePolicyObject(
  rawPolicy: unknown,
  invalid: (detail: string) => EvolutionFreezeInvalidSealError,
): EvolutionFreezePolicy {
  if (rawPolicy === null || typeof rawPolicy !== "object" || Array.isArray(rawPolicy)) {
    throw invalid("missing policy object.");
  }
  const pol = rawPolicy as Record<string, unknown>;
  const memoryMode = pol["memory_mode"];
  if (memoryMode !== "read_only" && memoryMode !== "disabled") {
    throw invalid(`invalid policy.memory_mode "${String(memoryMode)}".`);
  }
  const hooksPolicy = pol["hooks_policy"];
  if (hooksPolicy !== "disabled" && hooksPolicy !== "read_only_verified") {
    throw invalid(`invalid policy.hooks_policy "${String(hooksPolicy)}".`);
  }
  if (pol["require_sandbox"] !== true) {
    throw invalid("policy.require_sandbox must be true in schema v1.");
  }
  const allowVaultUpdates = pol["allow_vault_updates"];
  if (typeof allowVaultUpdates !== "boolean") {
    throw invalid("policy.allow_vault_updates must be a boolean.");
  }
  return {
    memory_mode: memoryMode,
    hooks_policy: hooksPolicy,
    require_sandbox: true,
    allow_vault_updates: allowVaultUpdates,
  };
}

/** Durable per-Agent freeze commitment persisted in `<projectDir>/evolution_freeze_registry.json`. */
export interface EvolutionFreezeCommitment {
  frozen: true;
  surface_root_digest: string;
  policy: EvolutionFreezePolicy;
  policy_digest: string;
  frozen_at: string;
  frozen_by: string;
  reason: string;
}

/** On-disk Project-level durable freeze registry at `<projectDir>/evolution_freeze_registry.json`. */
export interface EvolutionFreezeRegistry {
  schema_version: typeof EVOLUTION_FREEZE_SCHEMA_VERSION;
  project_id: string;
  agents: Record<string, EvolutionFreezeCommitment>;
}

/** Options for {@link unfreezeAgentEvolution}. */
export interface UnfreezeAgentEvolutionOptions extends EvolutionFreezeAgentCoords {
  /** Authenticated human administrator identifier; non-human actors are rejected. */
  unfrozenBy: string;
  /** Non-empty change-control reason recorded before removing the seal. */
  reason: string;
  /**
   * When true, allows an authenticated human administrator to clear an active durable freeze
   * commitment even if `evolution_freeze.json` is missing or corrupted (incident recovery).
   */
  allowMissingSealRecovery?: boolean;
  /** Optional clock override for deterministic testing. */
  now?: () => Date;
}

/** Options for {@link verifyAgentEvolutionFreeze}. */
export interface VerifyAgentEvolutionFreezeOptions {
  /** When true, a missing seal fails closed with {@link EvolutionFreezeMissingSealError}. */
  requireFrozen?: boolean;
  /** Record `verify_failed` events into the audit log (default `true`). */
  recordAuditFailures?: boolean;
  /** Record `verify_ok` events into the audit log (default `false`). */
  recordAuditOk?: boolean;
  /** Actor label for audit records (default `"runtime"`). */
  actor?: string;
}

/** Prompt guidance injected when a frozen Agent opens a model context with read-only Memory. */
export const FROZEN_READ_ONLY_PROMPT_NOTICE =
  "This Agent is running under Post-Deployment Evolution Freeze. Its configuration, instructions " +
  "(AGENTS.md), Memory, Skills, Hooks, Schedules, and attached Workbenches under agent_state/ are " +
  "sealed read-only. Do not attempt to create, edit, or delete files in agent_state/ or its " +
  "freeze metadata; use the Session scratchpad, workbench app data, or task Workspace instead.";

/** Non-human actor names that may never authorize freeze or unfreeze transitions. */
const FORBIDDEN_HUMAN_ACTORS = new Set([
  "agent",
  "api-token",
  "api_token",
  "hook",
  "runtime",
  "subagent",
  "system",
]);

/** Vault filename inside `agent_state/` excluded only when `allow_vault_updates` is true. */
const VAULT_REL_PATH = ".vault.toml";

/**
 * Matches host-staged atomic write temp files created by `writeState` (`library/workbench/src/store.ts`):
 * `state.json.penguin-tmp<random>`. Fixed-name `state.json.tmp` can be a workbench source file and is NOT matched.
 */
const WORKBENCH_STATE_TMP_RE = /^state\.json\.penguin-tmp[A-Za-z0-9_-]+$/;

/**
 * Returns true for host-managed runtime artifacts under `agent_state/workbenches/<id>/` that sit
 * alongside sealed workbench source files (aligned with PRFC-0033 and `library/workbench/src/store.ts`):
 * - `.build/**` (compiled JS and `.build/status.json` updated by `writeLoadStatus`)
 * - `.harness/**` (server-generated harness type declarations on first load / TSX compile)
 * - `state.json` and transient `state.json.penguin-tmp<random>` (written by `writeState`)
 *
 * Symlinks anywhere under `agent_state/` (including these paths) are checked before this predicate
 * and remain forbidden / treated as tampering.
 */
/**
 * Returns true ONLY for transient host staging files written by `writeState`
 * (`workbenches/<id>/state.json.penguin-tmp<random>`). Used to tolerate benign `ENOENT`
 * when `writeState` atomically renames its staging file into `state.json` between `readdir`
 * and `lstat`, while keeping sealed source files and fixed-name `state.json.tmp` fail-closed.
 */
function isExcludedWorkbenchStagingTempFile(relPath: string): boolean {
  const parts = relPath.split("/");
  return (
    parts.length === 3 &&
    parts[0] === "workbenches" &&
    Boolean(parts[1]) &&
    WORKBENCH_STATE_TMP_RE.test(parts[2]!)
  );
}

function isExcludedWorkbenchRuntimePath(relPath: string): boolean {
  const parts = relPath.split("/");
  if (parts.length < 3 || parts[0] !== "workbenches" || !parts[1]) {
    return false;
  }
  const entry = parts[2]!;
  if (entry === ".build" || entry === ".harness") {
    return true;
  }
  if (parts.length === 3 && (entry === "state.json" || WORKBENCH_STATE_TMP_RE.test(entry))) {
    return true;
  }
  return false;
}

/**
 * Deterministic Unicode code-point (UTF-8 byte-order equivalent) comparison, independent of OS
 * locale and UTF-16 surrogate pair ordering (e.g. U+FF21 `Ａ` < U+1F4DD `📝`).
 */
export function compareCodePoints(a: string, b: string): number {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const cpA = a.codePointAt(i)!;
    const cpB = b.codePointAt(j)!;
    if (cpA !== cpB) return cpA < cpB ? -1 : 1;
    i += cpA > 0xffff ? 2 : 1;
    j += cpB > 0xffff ? 2 : 1;
  }
  return i < a.length ? 1 : j < b.length ? -1 : 0;
}

function resolveFreezeAgentDir(coords: EvolutionFreezeAgentCoords): string {
  return coords.agentDir !== undefined
    ? path.resolve(coords.agentDir)
    : path.resolve(agentDir(coords.root, coords.projectId, coords.agentId));
}

function usesCanonicalRegistry(coords: EvolutionFreezeAgentCoords): boolean {
  if (coords.agentDir === undefined) return true;
  if (!coords.root || !coords.projectId || !coords.agentId) return false;
  return (
    path.resolve(coords.agentDir) ===
    path.resolve(agentDir(coords.root, coords.projectId, coords.agentId))
  );
}

function sealPathFor(coords: EvolutionFreezeAgentCoords): string {
  return path.join(resolveFreezeAgentDir(coords), EVOLUTION_FREEZE_SEAL_FILENAME);
}

function auditPathFor(coords: EvolutionFreezeAgentCoords): string {
  return path.join(resolveFreezeAgentDir(coords), EVOLUTION_FREEZE_AUDIT_FILENAME);
}

function stateDirFor(coords: EvolutionFreezeAgentCoords): string {
  return agentStateDirFrom(resolveFreezeAgentDir(coords));
}

/** Base class for every typed fail-closed Evolution Freeze error. */
export class EvolutionFreezeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "EvolutionFreezeError";
    this.code = code;
  }
}

/** Thrown when freeze verification requires a seal that is absent or unreadable. */
export class EvolutionFreezeMissingSealError extends EvolutionFreezeError {
  constructor(projectId: string, agentId: string) {
    super(
      "evolution_freeze_missing_seal",
      `Evolution Freeze seal is missing for agent "${projectId}/${agentId}".`,
    );
    this.name = "EvolutionFreezeMissingSealError";
  }
}

/** Thrown when `evolution_freeze.json` is malformed, mismatched, or fails self-consistency checks. */
export class EvolutionFreezeInvalidSealError extends EvolutionFreezeError {
  constructor(projectId: string, agentId: string, reason: string) {
    super(
      "evolution_freeze_invalid_seal",
      `Invalid Evolution Freeze seal for agent "${projectId}/${agentId}": ${reason}`,
    );
    this.name = "EvolutionFreezeInvalidSealError";
  }
}

/** Thrown when `agent_state/` contains symlinks at freeze time. */
export class EvolutionFreezeSymlinkError extends EvolutionFreezeError {
  readonly symlinks: readonly string[];

  constructor(projectId: string, agentId: string, symlinks: readonly string[]) {
    super(
      "evolution_freeze_symlink_forbidden",
      `Cannot freeze agent "${projectId}/${agentId}": agent_state/ contains symbolic link(s): ${symlinks.join(", ")}.`,
    );
    this.name = "EvolutionFreezeSymlinkError";
    this.symlinks = [...symlinks];
  }
}

/** Thrown when `agent_state/` has drifted from its canonical Freeze Seal. */
export class EvolutionFreezeTamperedError extends EvolutionFreezeError {
  readonly drift: Readonly<EvolutionFreezeDrift>;

  constructor(projectId: string, agentId: string, drift: EvolutionFreezeDrift) {
    const parts: string[] = [];
    if (drift.added.length > 0) parts.push(`added=[${drift.added.join(", ")}]`);
    if (drift.removed.length > 0) parts.push(`removed=[${drift.removed.join(", ")}]`);
    if (drift.modified.length > 0) parts.push(`modified=[${drift.modified.join(", ")}]`);
    if (drift.symlinks.length > 0) parts.push(`symlinks=[${drift.symlinks.join(", ")}]`);
    super(
      "evolution_freeze_tampered",
      `Evolution Freeze integrity violation for agent "${projectId}/${agentId}": ${parts.join("; ")}.`,
    );
    this.name = "EvolutionFreezeTamperedError";
    this.drift = {
      added: [...drift.added],
      removed: [...drift.removed],
      modified: [...drift.modified],
      symlinks: [...drift.symlinks],
    };
  }
}

/** Thrown when a frozen Agent is asked to run an unconfined Session without an active sandbox. */
export class EvolutionFreezeUnconfinedSessionError extends EvolutionFreezeError {
  constructor(projectId: string, agentId: string, detail?: string) {
    super(
      "evolution_freeze_unconfined_session",
      `Refused to start unconfined Session for frozen agent "${projectId}/${agentId}"` +
        (detail ? `: ${detail}` : ": an active sandbox backend is required."),
    );
    this.name = "EvolutionFreezeUnconfinedSessionError";
  }
}

/** Thrown before filesystem I/O when a write targets the Frozen State Surface or freeze metadata. */
export class EvolutionFreezeWriteDeniedError extends EvolutionFreezeError {
  readonly targetPath: string;
  readonly resolvedPath: string;
  readonly operation: string;

  constructor(params: {
    projectId: string;
    agentId: string;
    targetPath: string;
    resolvedPath: string;
    operation: string;
  }) {
    super(
      "evolution_freeze_write_denied",
      `Write refused (${params.operation}): "${params.targetPath}" resolves inside the frozen ` +
        `evolution surface for agent "${params.projectId}/${params.agentId}" (evolution_frozen).`,
    );
    this.name = "EvolutionFreezeWriteDeniedError";
    this.targetPath = params.targetPath;
    this.resolvedPath = params.resolvedPath;
    this.operation = params.operation;
  }
}

/** Computes the deterministic SHA-256 root digest over sorted manifest entries. */
export function computeSurfaceRootDigest(entries: readonly EvolutionFreezeEntry[]): string {
  const hash = createHash("sha256");
  for (const entry of entries) {
    hash.update(`${entry.path}\0file\0${entry.size}\0${entry.sha256}\n`, "utf8");
  }
  return hash.digest("hex");
}

function validateHumanActor(actor: string, fieldName: string): string {
  const trimmed = actor.trim();
  if (trimmed.length === 0) {
    throw new EvolutionFreezeError(
      "evolution_freeze_invalid_actor",
      `${fieldName} must be a non-empty authenticated human actor identifier.`,
    );
  }
  if (FORBIDDEN_HUMAN_ACTORS.has(trimmed.toLowerCase())) {
    throw new EvolutionFreezeError(
      "evolution_freeze_human_required",
      `${fieldName} "${trimmed}" is not a human administrator; freeze transitions require human authentication.`,
    );
  }
  return trimmed;
}

function validateReason(reason: string): string {
  const trimmed = reason.trim();
  if (trimmed.length === 0) {
    throw new EvolutionFreezeError(
      "evolution_freeze_invalid_reason",
      "A non-empty audit reason is required for freeze and unfreeze transitions.",
    );
  }
  return trimmed;
}

/**
 * Walks `stateDir` without following symlinks and computes its canonical SHA-256 manifest.
 * Symlinks anywhere under `stateDir` are collected into `symlinks` so callers can reject them
 * at freeze time or flag them as tampering at verification time.
 */
export async function computeFrozenSurfaceManifest(
  stateDir: string,
  opts: { allowVaultUpdates?: boolean } = {},
): Promise<FrozenSurfaceManifest> {
  const allowVaultUpdates = opts.allowVaultUpdates === true;
  const entries: EvolutionFreezeEntry[] = [];
  const symlinks: string[] = [];

  const rootStat = await fs.lstat(stateDir);
  if (rootStat.isSymbolicLink()) {
    return { entries: [], surfaceRootDigest: computeSurfaceRootDigest([]), symlinks: ["."] };
  }
  if (!rootStat.isDirectory()) {
    throw new Error(`Expected agent_state directory at "${stateDir}".`);
  }

  async function walk(absDir: string, relPrefix: string): Promise<void> {
    const names = (await fs.readdir(absDir)).sort(compareCodePoints);
    for (const name of names) {
      const absPath = path.join(absDir, name);
      const relPath = relPrefix === "" ? name : `${relPrefix}/${name}`;
      let st: Awaited<ReturnType<typeof fs.lstat>>;
      try {
        st = await fs.lstat(absPath);
      } catch (err) {
        if (
          (err as NodeJS.ErrnoException | undefined)?.code === "ENOENT" &&
          isExcludedWorkbenchStagingTempFile(relPath)
        ) {
          // Host `writeState` atomically renamed its random-suffix staging file into `state.json`
          // between `readdir` and `lstat`. Ignore only this transient host staging path.
          continue;
        }
        throw err;
      }
      if (st.isSymbolicLink()) {
        symlinks.push(relPath);
        continue;
      }
      if (st.isDirectory()) {
        await walk(absPath, relPath);
        continue;
      }
      if (!st.isFile()) {
        // Non-regular entries (FIFOs, sockets, device nodes) are never valid inside agent_state/.
        symlinks.push(relPath);
        continue;
      }
      if (allowVaultUpdates && relPath === VAULT_REL_PATH) {
        continue;
      }
      if (isExcludedWorkbenchRuntimePath(relPath)) {
        continue;
      }
      const bytes = await fs.readFile(absPath);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      entries.push({ path: relPath, sha256, size: bytes.byteLength });
    }
  }

  await walk(stateDir, "");
  entries.sort((a, b) => compareCodePoints(a.path, b.path));
  symlinks.sort(compareCodePoints);
  return {
    entries,
    surfaceRootDigest: computeSurfaceRootDigest(entries),
    symlinks,
  };
}

/** Appends one JSONL audit event to `<agentDir>/evolution_freeze_audit.jsonl`. */
export async function appendEvolutionFreezeAudit(
  coords: EvolutionFreezeAgentCoords,
  event: Omit<EvolutionFreezeAuditEvent, "project_id" | "agent_id" | "timestamp"> & {
    timestamp?: string;
  },
): Promise<void> {
  const auditFile = auditPathFor(coords);
  await fs.mkdir(path.dirname(auditFile), { recursive: true });
  const record: EvolutionFreezeAuditEvent = {
    timestamp: event.timestamp ?? new Date().toISOString(),
    event: event.event,
    project_id: coords.projectId,
    agent_id: coords.agentId,
    actor: event.actor,
    ...(event.surface_root_digest !== undefined
      ? { surface_root_digest: event.surface_root_digest }
      : {}),
    ...(event.detail !== undefined ? { detail: event.detail } : {}),
  };
  await fs.appendFile(auditFile, `${JSON.stringify(record)}\n`, "utf8");
}

/** Reads every recorded audit event for an Agent, or an empty array if no audit log exists yet. */
export async function readEvolutionFreezeAudit(
  coords: EvolutionFreezeAgentCoords,
): Promise<EvolutionFreezeAuditEvent[]> {
  const auditFile = auditPathFor(coords);
  let raw: string;
  try {
    raw = await fs.readFile(auditFile, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return [];
    throw err;
  }
  const events: EvolutionFreezeAuditEvent[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    events.push(JSON.parse(trimmed) as EvolutionFreezeAuditEvent);
  }
  return events;
}

/**
 * Reads and validates `<projectDir>/evolution_freeze_registry.json`.
 * Returns `null` only when the registry does not exist (`ENOENT`). Any symlink, unreadable file,
 * malformed JSON, or schema mismatch throws {@link EvolutionFreezeInvalidSealError}.
 */
async function readEvolutionFreezeRegistry(
  root: string,
  projectId: string,
  agentIdForError: string,
): Promise<EvolutionFreezeRegistry | null> {
  const regFile = evolutionFreezeRegistryPath(root, projectId);
  let st: Awaited<ReturnType<typeof fs.lstat>>;
  try {
    st = await fs.lstat(regFile);
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return null;
    throw new EvolutionFreezeInvalidSealError(
      projectId,
      agentIdForError,
      `failed to stat freeze registry: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new EvolutionFreezeInvalidSealError(
      projectId,
      agentIdForError,
      "freeze registry path must be a regular file (symbolic links and directories are forbidden).",
    );
  }
  let text: string;
  try {
    text = await fs.readFile(regFile, "utf8");
  } catch (err) {
    throw new EvolutionFreezeInvalidSealError(
      projectId,
      agentIdForError,
      `failed to read freeze registry: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new EvolutionFreezeInvalidSealError(
      projectId,
      agentIdForError,
      `malformed freeze registry JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new EvolutionFreezeInvalidSealError(
      projectId,
      agentIdForError,
      "freeze registry root must be a JSON object.",
    );
  }
  const obj = parsed as Record<string, unknown>;
  if (obj["schema_version"] !== EVOLUTION_FREEZE_SCHEMA_VERSION) {
    throw new EvolutionFreezeInvalidSealError(
      projectId,
      agentIdForError,
      `unsupported freeze registry schema_version "${String(obj["schema_version"])}".`,
    );
  }
  if (obj["project_id"] !== projectId) {
    throw new EvolutionFreezeInvalidSealError(
      projectId,
      agentIdForError,
      `freeze registry project_id "${String(obj["project_id"])}" does not match "${projectId}".`,
    );
  }
  const rawAgents = obj["agents"];
  if (rawAgents === null || typeof rawAgents !== "object" || Array.isArray(rawAgents)) {
    throw new EvolutionFreezeInvalidSealError(
      projectId,
      agentIdForError,
      "freeze registry agents field must be an object.",
    );
  }
  const agents: Record<string, EvolutionFreezeCommitment> = {};
  for (const [aid, rawEntry] of Object.entries(rawAgents as Record<string, unknown>)) {
    if (rawEntry === null || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
      throw new EvolutionFreezeInvalidSealError(
        projectId,
        agentIdForError,
        `invalid freeze registry entry for agent "${aid}".`,
      );
    }
    const rec = rawEntry as Record<string, unknown>;
    if (rec["frozen"] !== true) {
      throw new EvolutionFreezeInvalidSealError(
        projectId,
        agentIdForError,
        `freeze registry entry for agent "${aid}" must have frozen=true.`,
      );
    }
    const digest = rec["surface_root_digest"];
    const frozenAt = rec["frozen_at"];
    const frozenBy = rec["frozen_by"];
    const reason = rec["reason"];
    if (
      typeof digest !== "string" ||
      !SHA256_HEX_PATTERN.test(digest) ||
      typeof frozenAt !== "string" ||
      frozenAt.trim().length === 0 ||
      typeof frozenBy !== "string" ||
      frozenBy.trim().length === 0 ||
      FORBIDDEN_HUMAN_ACTORS.has(frozenBy.trim().toLowerCase()) ||
      typeof reason !== "string" ||
      reason.trim().length === 0
    ) {
      throw new EvolutionFreezeInvalidSealError(
        projectId,
        agentIdForError,
        `malformed freeze registry commitment fields for agent "${aid}".`,
      );
    }
    const policy = parseFreezePolicyObject(
      rec["policy"],
      (detail) =>
        new EvolutionFreezeInvalidSealError(
          projectId,
          agentIdForError,
          `invalid freeze registry policy for agent "${aid}": ${detail}`,
        ),
    );
    const policyDigest = rec["policy_digest"];
    const expectedPolicyDigest = computeEvolutionFreezePolicyDigest(policy);
    if (
      typeof policyDigest !== "string" ||
      !SHA256_HEX_PATTERN.test(policyDigest) ||
      policyDigest !== expectedPolicyDigest
    ) {
      throw new EvolutionFreezeInvalidSealError(
        projectId,
        agentIdForError,
        `freeze registry policy_digest mismatch for agent "${aid}".`,
      );
    }
    agents[aid] = {
      frozen: true,
      surface_root_digest: digest,
      policy,
      policy_digest: policyDigest,
      frozen_at: frozenAt,
      frozen_by: frozenBy,
      reason,
    };
  }
  return {
    schema_version: EVOLUTION_FREEZE_SCHEMA_VERSION,
    project_id: projectId,
    agents,
  };
}

const projectRegistryQueues = new Map<string, Promise<void>>();
const REGISTRY_LOCK_TIMEOUT_MS = 10_000;
const REGISTRY_LOCK_STALE_MS = 30_000;

async function sleepMs(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/**
 * Serializes read-modify-write transitions of `<projectDir>/evolution_freeze_registry.json` per
 * Project across both concurrent async calls in this process and concurrent processes via an
 * exclusive lockfile (`wx`).
 */
async function withProjectFreezeRegistryLock<T>(regFile: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(regFile);
  const prev = projectRegistryQueues.get(key) ?? Promise.resolve();
  let releaseQueue!: () => void;
  const tail = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });
  const chained = prev.then(() => tail);
  projectRegistryQueues.set(key, chained);

  await prev;
  const lockFile = `${key}.lock`;
  await fs.mkdir(path.dirname(key), { recursive: true });

  const deadline = Date.now() + REGISTRY_LOCK_TIMEOUT_MS;
  let fh: Awaited<ReturnType<typeof fs.open>> | null = null;
  let attempt = 0;
  try {
    while (fh === null) {
      try {
        fh = await fs.open(lockFile, "wx", 0o600);
        await fh.writeFile(`${process.pid}:${Date.now()}\n`, "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException | null)?.code !== "EEXIST") {
          throw err;
        }
        try {
          const st = await fs.lstat(lockFile);
          if (Date.now() - st.mtimeMs > REGISTRY_LOCK_STALE_MS) {
            await fs.unlink(lockFile).catch(() => undefined);
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for Evolution Freeze registry lock at "${lockFile}".`);
        }
        attempt += 1;
        await sleepMs(Math.min(50, 5 + attempt * 5));
      }
    }
    return await fn();
  } finally {
    if (fh !== null) {
      await fh.close().catch(() => undefined);
      await fs.unlink(lockFile).catch(() => undefined);
    }
    releaseQueue();
    if (projectRegistryQueues.get(key) === chained) {
      projectRegistryQueues.delete(key);
    }
  }
}

/** Reads the durable Project-level freeze commitment for one Agent, or `null` if not committed. */
export async function readEvolutionFreezeCommitment(
  coords: EvolutionFreezeAgentCoords,
): Promise<EvolutionFreezeCommitment | null> {
  if (!usesCanonicalRegistry(coords)) return null;
  const reg = await readEvolutionFreezeRegistry(coords.root, coords.projectId, coords.agentId);
  if (reg === null) return null;
  return reg.agents[coords.agentId] ?? null;
}

async function writeEvolutionFreezeCommitment(
  coords: EvolutionFreezeAgentCoords,
  commitment: EvolutionFreezeCommitment,
): Promise<void> {
  if (!usesCanonicalRegistry(coords)) return;
  const regFile = evolutionFreezeRegistryPath(coords.root, coords.projectId);
  await withProjectFreezeRegistryLock(regFile, async () => {
    const existing = await readEvolutionFreezeRegistry(
      coords.root,
      coords.projectId,
      coords.agentId,
    );
    const next: EvolutionFreezeRegistry = {
      schema_version: EVOLUTION_FREEZE_SCHEMA_VERSION,
      project_id: coords.projectId,
      agents: {
        ...(existing?.agents ?? {}),
        [coords.agentId]: commitment,
      },
    };
    await atomicWriteFile(regFile, `${JSON.stringify(next, null, 2)}\n`, {
      mode: 0o600,
      followSymlinks: false,
    });
  });
}

async function clearEvolutionFreezeCommitment(coords: EvolutionFreezeAgentCoords): Promise<void> {
  if (!usesCanonicalRegistry(coords)) return;
  const regFile = evolutionFreezeRegistryPath(coords.root, coords.projectId);
  await withProjectFreezeRegistryLock(regFile, async () => {
    const existing = await readEvolutionFreezeRegistry(
      coords.root,
      coords.projectId,
      coords.agentId,
    );
    if (existing === null || !(coords.agentId in existing.agents)) return;
    const remaining = { ...existing.agents };
    delete remaining[coords.agentId];
    const next: EvolutionFreezeRegistry = {
      schema_version: EVOLUTION_FREEZE_SCHEMA_VERSION,
      project_id: coords.projectId,
      agents: remaining,
    };
    await atomicWriteFile(regFile, `${JSON.stringify(next, null, 2)}\n`, {
      mode: 0o600,
      followSymlinks: false,
    });
  });
}

/**
 * Inspects `<agentDir>/evolution_freeze_audit.jsonl` for its latest lifecycle transition
 * (`"freeze"` or `"unfreeze"`). Fails closed on symlinks or corrupt JSONL.
 */
async function readLatestFreezeAuditTransition(
  coords: EvolutionFreezeAgentCoords,
): Promise<"freeze" | "unfreeze" | null> {
  const auditFile = auditPathFor(coords);
  let st: Awaited<ReturnType<typeof fs.lstat>>;
  try {
    st = await fs.lstat(auditFile);
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return null;
    throw new EvolutionFreezeInvalidSealError(
      coords.projectId,
      coords.agentId,
      `failed to stat freeze audit log: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new EvolutionFreezeInvalidSealError(
      coords.projectId,
      coords.agentId,
      "freeze audit log path must be a regular file (symbolic links and directories are forbidden).",
    );
  }
  let raw: string;
  try {
    raw = await fs.readFile(auditFile, "utf8");
  } catch (err) {
    throw new EvolutionFreezeInvalidSealError(
      coords.projectId,
      coords.agentId,
      `failed to read freeze audit log: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  let latest: "freeze" | "unfreeze" | null = null;
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      throw new EvolutionFreezeInvalidSealError(
        coords.projectId,
        coords.agentId,
        `malformed freeze audit log JSONL: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new EvolutionFreezeInvalidSealError(
        coords.projectId,
        coords.agentId,
        "freeze audit log entry must be a JSON object.",
      );
    }
    const ev = (parsed as Record<string, unknown>)["event"];
    if (ev === "freeze" || ev === "unfreeze") {
      latest = ev;
    }
  }
  return latest;
}

/**
 * Checks whether an Agent is frozen or has an active durable freeze commitment (seal on disk,
 * Project freeze registry entry, or unclosed `freeze` audit transition). Fails closed (`true`)
 * on unexpected stat/parse errors so callers such as worktree memory merge never mutate a
 * potentially frozen or compromised Agent.
 */
export async function hasEvolutionFreezeSeal(coords: EvolutionFreezeAgentCoords): Promise<boolean> {
  try {
    await fs.lstat(sealPathFor(coords));
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code !== "ENOENT") return true;
  }
  try {
    const commitment = await readEvolutionFreezeCommitment(coords);
    if (commitment !== null) return true;
    const latestTransition = await readLatestFreezeAuditTransition(coords);
    return latestTransition === "freeze";
  } catch {
    return true;
  }
}

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

function isSafeRelativeEntryPath(relPath: string): boolean {
  if (relPath.length === 0 || relPath.startsWith("/") || relPath.includes("\\")) return false;
  const parts = relPath.split("/");
  return parts.every((seg) => seg.length > 0 && seg !== "." && seg !== "..");
}

function parseAndValidateSeal(
  raw: unknown,
  coords: EvolutionFreezeAgentCoords,
): EvolutionFreezeSeal {
  const invalid = (reason: string): EvolutionFreezeInvalidSealError =>
    new EvolutionFreezeInvalidSealError(coords.projectId, coords.agentId, reason);

  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw invalid("seal root must be a JSON object.");
  }
  const obj = raw as Record<string, unknown>;
  if (obj["schema_version"] !== EVOLUTION_FREEZE_SCHEMA_VERSION) {
    throw invalid(`unsupported schema_version "${String(obj["schema_version"])}".`);
  }
  if (obj["project_id"] !== coords.projectId || obj["agent_id"] !== coords.agentId) {
    throw invalid(
      `seal identity "${String(obj["project_id"])}/${String(obj["agent_id"])}" does not match ` +
        `"${coords.projectId}/${coords.agentId}".`,
    );
  }
  const frozenAt = obj["frozen_at"];
  if (typeof frozenAt !== "string" || frozenAt.trim().length === 0) {
    throw invalid("missing frozen_at timestamp.");
  }
  const frozenBy = obj["frozen_by"];
  if (typeof frozenBy !== "string" || frozenBy.trim().length === 0) {
    throw invalid("missing frozen_by actor.");
  }
  if (FORBIDDEN_HUMAN_ACTORS.has(frozenBy.trim().toLowerCase())) {
    throw invalid(`frozen_by "${frozenBy}" is not an authenticated human actor.`);
  }
  const reason = obj["reason"];
  if (typeof reason !== "string" || reason.trim().length === 0) {
    throw invalid("missing audit reason.");
  }
  if (obj["hash_algorithm"] !== "sha256") {
    throw invalid(`unsupported hash_algorithm "${String(obj["hash_algorithm"])}".`);
  }
  const rawPolicy = obj["policy"];
  if (rawPolicy === null || typeof rawPolicy !== "object" || Array.isArray(rawPolicy)) {
    throw invalid("missing policy object.");
  }
  const pol = rawPolicy as Record<string, unknown>;
  const memoryMode = pol["memory_mode"];
  if (memoryMode !== "read_only" && memoryMode !== "disabled") {
    throw invalid(`invalid policy.memory_mode "${String(memoryMode)}".`);
  }
  const hooksPolicy = pol["hooks_policy"];
  if (hooksPolicy !== "disabled" && hooksPolicy !== "read_only_verified") {
    throw invalid(`invalid policy.hooks_policy "${String(hooksPolicy)}".`);
  }
  if (pol["require_sandbox"] !== true) {
    throw invalid("policy.require_sandbox must be true in schema v1.");
  }
  const allowVaultUpdates = pol["allow_vault_updates"];
  if (typeof allowVaultUpdates !== "boolean") {
    throw invalid("policy.allow_vault_updates must be a boolean.");
  }
  const rawEntries = obj["entries"];
  if (!Array.isArray(rawEntries)) {
    throw invalid("entries must be an array.");
  }
  const entries: EvolutionFreezeEntry[] = [];
  let prevPath: string | null = null;
  for (const item of rawEntries) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw invalid("entry must be an object.");
    }
    const rec = item as Record<string, unknown>;
    const entryPath = rec["path"];
    if (typeof entryPath !== "string" || !isSafeRelativeEntryPath(entryPath)) {
      throw invalid(`invalid entry path "${String(entryPath)}".`);
    }
    if (prevPath !== null && compareCodePoints(prevPath, entryPath) >= 0) {
      throw invalid(`entries must be strictly sorted with unique paths (at "${entryPath}").`);
    }
    prevPath = entryPath;
    const entrySha256 = rec["sha256"];
    if (typeof entrySha256 !== "string" || !SHA256_HEX_PATTERN.test(entrySha256)) {
      throw invalid(`invalid sha256 digest for "${entryPath}".`);
    }
    const entrySize = rec["size"];
    if (typeof entrySize !== "number" || !Number.isInteger(entrySize) || entrySize < 0) {
      throw invalid(`invalid byte size for "${entryPath}".`);
    }
    entries.push({ path: entryPath, sha256: entrySha256, size: entrySize });
  }
  const surfaceRootDigest = obj["surface_root_digest"];
  if (typeof surfaceRootDigest !== "string" || !SHA256_HEX_PATTERN.test(surfaceRootDigest)) {
    throw invalid("invalid surface_root_digest.");
  }
  const expectedRoot = computeSurfaceRootDigest(entries);
  if (surfaceRootDigest !== expectedRoot) {
    throw invalid("surface_root_digest does not match canonical entries.");
  }

  let signature: EvolutionFreezeSignature | undefined;
  if (obj["signature"] !== undefined) {
    const sig = obj["signature"];
    if (sig === null || typeof sig !== "object" || Array.isArray(sig)) {
      throw invalid("signature must be an object when present.");
    }
    const sigRec = sig as Record<string, unknown>;
    const keyId = sigRec["key_id"];
    const algorithm = sigRec["algorithm"];
    const value = sigRec["value"];
    if (
      typeof keyId !== "string" ||
      keyId.trim().length === 0 ||
      typeof algorithm !== "string" ||
      algorithm.trim().length === 0 ||
      typeof value !== "string" ||
      value.trim().length === 0
    ) {
      throw invalid("signature requires non-empty key_id, algorithm, and value.");
    }
    signature = { key_id: keyId, algorithm, value };
  }

  const sourceSnapshotRef = obj["source_snapshot_ref"];
  return {
    schema_version: EVOLUTION_FREEZE_SCHEMA_VERSION,
    project_id: coords.projectId,
    agent_id: coords.agentId,
    frozen_at: frozenAt,
    frozen_by: frozenBy,
    reason,
    ...(typeof sourceSnapshotRef === "string" && sourceSnapshotRef.length > 0
      ? { source_snapshot_ref: sourceSnapshotRef }
      : {}),
    policy: {
      memory_mode: memoryMode,
      hooks_policy: hooksPolicy,
      require_sandbox: true,
      allow_vault_updates: allowVaultUpdates,
    },
    hash_algorithm: "sha256",
    surface_root_digest: surfaceRootDigest,
    entries,
    ...(signature !== undefined ? { signature } : {}),
  };
}

/**
 * Reads and validates `<agentDir>/evolution_freeze.json`.
 * Returns `null` only when the file does not exist (`ENOENT`). Any symlink, unreadable file,
 * invalid JSON, identity mismatch, or broken root digest throws {@link EvolutionFreezeInvalidSealError}.
 */
export async function readEvolutionFreezeSeal(
  coords: EvolutionFreezeAgentCoords,
): Promise<EvolutionFreezeSeal | null> {
  const sealFile = sealPathFor(coords);
  let st: Awaited<ReturnType<typeof fs.lstat>>;
  try {
    st = await fs.lstat(sealFile);
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return null;
    throw new EvolutionFreezeInvalidSealError(
      coords.projectId,
      coords.agentId,
      `failed to stat seal: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new EvolutionFreezeInvalidSealError(
      coords.projectId,
      coords.agentId,
      "seal path must be a regular file (symbolic links and directories are forbidden).",
    );
  }
  let text: string;
  try {
    text = await fs.readFile(sealFile, "utf8");
  } catch (err) {
    throw new EvolutionFreezeInvalidSealError(
      coords.projectId,
      coords.agentId,
      `failed to read seal: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new EvolutionFreezeInvalidSealError(
      coords.projectId,
      coords.agentId,
      `malformed JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return parseAndValidateSeal(parsed, coords);
}

/**
 * Seals an Agent's `agent_state/` into `<agentDir>/evolution_freeze.json` and records a `freeze`
 * audit entry. Refuses non-human actors, empty reasons, or any symlink inside `agent_state/`.
 */
export async function freezeAgentEvolution(
  opts: FreezeAgentEvolutionOptions,
): Promise<EvolutionFreezeSeal> {
  const frozenBy = validateHumanActor(opts.frozenBy, "frozenBy");
  const reason = validateReason(opts.reason);
  const stateDir = stateDirFor(opts);
  const policy: EvolutionFreezePolicy = {
    memory_mode: opts.policy?.memory_mode ?? DEFAULT_EVOLUTION_FREEZE_POLICY.memory_mode,
    hooks_policy: opts.policy?.hooks_policy ?? DEFAULT_EVOLUTION_FREEZE_POLICY.hooks_policy,
    require_sandbox: true,
    allow_vault_updates:
      opts.policy?.allow_vault_updates ?? DEFAULT_EVOLUTION_FREEZE_POLICY.allow_vault_updates,
  };

  const manifest = await computeFrozenSurfaceManifest(stateDir, {
    allowVaultUpdates: policy.allow_vault_updates,
  });
  if (manifest.symlinks.length > 0) {
    throw new EvolutionFreezeSymlinkError(opts.projectId, opts.agentId, manifest.symlinks);
  }

  const nowIso = (opts.now ? opts.now() : new Date()).toISOString();
  const seal: EvolutionFreezeSeal = {
    schema_version: EVOLUTION_FREEZE_SCHEMA_VERSION,
    project_id: opts.projectId,
    agent_id: opts.agentId,
    frozen_at: nowIso,
    frozen_by: frozenBy,
    reason,
    ...(opts.sourceSnapshotRef !== undefined && opts.sourceSnapshotRef.trim().length > 0
      ? { source_snapshot_ref: opts.sourceSnapshotRef.trim() }
      : {}),
    policy,
    hash_algorithm: "sha256",
    surface_root_digest: manifest.surfaceRootDigest,
    entries: manifest.entries,
    ...(opts.signature !== undefined ? { signature: opts.signature } : {}),
  };

  const sealFile = sealPathFor(opts);
  await fs.mkdir(path.dirname(sealFile), { recursive: true });
  await atomicWriteFile(sealFile, `${JSON.stringify(seal, null, 2)}\n`, {
    mode: opts.mode ?? 0o644,
    followSymlinks: false,
  });

  await appendEvolutionFreezeAudit(opts, {
    timestamp: nowIso,
    event: "freeze",
    actor: frozenBy,
    surface_root_digest: seal.surface_root_digest,
    detail: {
      reason,
      entry_count: seal.entries.length,
      policy: seal.policy,
      ...(seal.source_snapshot_ref !== undefined
        ? { source_snapshot_ref: seal.source_snapshot_ref }
        : {}),
    },
  });

  await writeEvolutionFreezeCommitment(opts, {
    frozen: true,
    surface_root_digest: seal.surface_root_digest,
    policy: seal.policy,
    policy_digest: computeEvolutionFreezePolicyDigest(seal.policy),
    frozen_at: nowIso,
    frozen_by: frozenBy,
    reason,
  });

  return seal;
}

/**
 * Verifies an Agent's Freeze Seal against its live `agent_state/` directory fail-closed.
 * Never logs or includes file contents or vault secrets in error messages or audit records.
 */
export async function verifyAgentEvolutionFreeze(
  coords: EvolutionFreezeAgentCoords,
  opts: VerifyAgentEvolutionFreezeOptions = {},
): Promise<EvolutionFreezeVerificationResult> {
  const actor = opts.actor ?? "runtime";
  const recordAuditFailures = opts.recordAuditFailures !== false;

  let commitment: EvolutionFreezeCommitment | null;
  let auditTransition: "freeze" | "unfreeze" | null;
  try {
    commitment = await readEvolutionFreezeCommitment(coords);
    auditTransition = await readLatestFreezeAuditTransition(coords);
  } catch (err) {
    if (recordAuditFailures) {
      await appendEvolutionFreezeAudit(coords, {
        event: "verify_failed",
        actor,
        detail: {
          code: err instanceof EvolutionFreezeError ? err.code : "unknown",
          message: err instanceof Error ? err.message : String(err),
        },
      }).catch(() => undefined);
    }
    throw err;
  }

  let seal: EvolutionFreezeSeal | null;
  try {
    seal = await readEvolutionFreezeSeal(coords);
  } catch (err) {
    if (recordAuditFailures) {
      await appendEvolutionFreezeAudit(coords, {
        event: "verify_failed",
        actor,
        detail: {
          code: err instanceof EvolutionFreezeError ? err.code : "unknown",
          message: err instanceof Error ? err.message : String(err),
        },
      }).catch(() => undefined);
    }
    throw err;
  }

  const mustBeFrozen =
    opts.requireFrozen === true || commitment !== null || auditTransition === "freeze";

  if (seal === null) {
    if (mustBeFrozen) {
      const missingErr = new EvolutionFreezeMissingSealError(coords.projectId, coords.agentId);
      if (recordAuditFailures) {
        await appendEvolutionFreezeAudit(coords, {
          event: "verify_failed",
          actor,
          ...(commitment !== null ? { surface_root_digest: commitment.surface_root_digest } : {}),
          detail: {
            code: missingErr.code,
            expected_by: {
              host_policy: opts.requireFrozen === true,
              registry: commitment !== null,
              audit_log: auditTransition === "freeze",
            },
          },
        }).catch(() => undefined);
      }
      throw missingErr;
    }
    return { frozen: false };
  }

  if (commitment !== null && seal.surface_root_digest !== commitment.surface_root_digest) {
    const mismatchErr = new EvolutionFreezeInvalidSealError(
      coords.projectId,
      coords.agentId,
      "seal surface_root_digest does not match durable project freeze registry commitment.",
    );
    if (recordAuditFailures) {
      await appendEvolutionFreezeAudit(coords, {
        event: "verify_failed",
        actor,
        surface_root_digest: commitment.surface_root_digest,
        detail: {
          code: mismatchErr.code,
          seal_digest: seal.surface_root_digest,
          expected_digest: commitment.surface_root_digest,
        },
      }).catch(() => undefined);
    }
    throw mismatchErr;
  }

  if (commitment !== null) {
    const sealPolicyDigest = computeEvolutionFreezePolicyDigest(seal.policy);
    if (
      sealPolicyDigest !== commitment.policy_digest ||
      seal.policy.memory_mode !== commitment.policy.memory_mode ||
      seal.policy.hooks_policy !== commitment.policy.hooks_policy ||
      seal.policy.require_sandbox !== commitment.policy.require_sandbox ||
      seal.policy.allow_vault_updates !== commitment.policy.allow_vault_updates
    ) {
      const policyErr = new EvolutionFreezeInvalidSealError(
        coords.projectId,
        coords.agentId,
        "seal policy does not match durable project freeze registry commitment.",
      );
      if (recordAuditFailures) {
        await appendEvolutionFreezeAudit(coords, {
          event: "verify_failed",
          actor,
          surface_root_digest: commitment.surface_root_digest,
          detail: {
            code: policyErr.code,
            seal_policy_digest: sealPolicyDigest,
            expected_policy_digest: commitment.policy_digest,
          },
        }).catch(() => undefined);
      }
      throw policyErr;
    }
  }

  const stateDir = stateDirFor(coords);
  let live: FrozenSurfaceManifest;
  try {
    live = await computeFrozenSurfaceManifest(stateDir, {
      allowVaultUpdates: seal.policy.allow_vault_updates,
    });
  } catch (err) {
    const tampered = new EvolutionFreezeTamperedError(coords.projectId, coords.agentId, {
      added: [],
      removed: seal.entries.map((e) => e.path),
      modified: [],
      symlinks: [],
    });
    if (recordAuditFailures) {
      await appendEvolutionFreezeAudit(coords, {
        event: "verify_failed",
        actor,
        surface_root_digest: seal.surface_root_digest,
        detail: {
          code: tampered.code,
          error: err instanceof Error ? err.message : String(err),
        },
      }).catch(() => undefined);
    }
    throw tampered;
  }

  const expectedByPath = new Map(seal.entries.map((e) => [e.path, e]));
  const liveByPath = new Map(live.entries.map((e) => [e.path, e]));
  const added: string[] = [];
  const removed: string[] = [];
  const modified: string[] = [];

  for (const [relPath, liveEntry] of liveByPath) {
    const expected = expectedByPath.get(relPath);
    if (expected === undefined) {
      added.push(relPath);
    } else if (expected.sha256 !== liveEntry.sha256 || expected.size !== liveEntry.size) {
      modified.push(relPath);
    }
  }
  for (const relPath of expectedByPath.keys()) {
    if (!liveByPath.has(relPath)) {
      removed.push(relPath);
    }
  }

  added.sort(compareCodePoints);
  removed.sort(compareCodePoints);
  modified.sort(compareCodePoints);

  if (
    added.length > 0 ||
    removed.length > 0 ||
    modified.length > 0 ||
    live.symlinks.length > 0 ||
    live.surfaceRootDigest !== seal.surface_root_digest
  ) {
    const drift: EvolutionFreezeDrift = {
      added,
      removed,
      modified,
      symlinks: live.symlinks,
    };
    const tampered = new EvolutionFreezeTamperedError(coords.projectId, coords.agentId, drift);
    if (recordAuditFailures) {
      await appendEvolutionFreezeAudit(coords, {
        event: "verify_failed",
        actor,
        surface_root_digest: seal.surface_root_digest,
        detail: {
          code: tampered.code,
          added: drift.added,
          removed: drift.removed,
          modified: drift.modified,
          symlinks: drift.symlinks,
        },
      }).catch(() => undefined);
    }
    throw tampered;
  }

  if (opts.recordAuditOk === true) {
    await appendEvolutionFreezeAudit(coords, {
      event: "verify_ok",
      actor,
      surface_root_digest: seal.surface_root_digest,
      detail: { entry_count: seal.entries.length },
    }).catch(() => undefined);
  }

  return { frozen: true, seal };
}

/**
 * Unfreezes an Agent after validating human administrator identity and recording the mandatory
 * `unfreeze` audit event before removing `evolution_freeze.json`.
 */
export async function unfreezeAgentEvolution(
  opts: UnfreezeAgentEvolutionOptions,
): Promise<{ previousSeal: EvolutionFreezeSeal | null }> {
  const unfrozenBy = validateHumanActor(opts.unfrozenBy, "unfrozenBy");
  const reason = validateReason(opts.reason);
  const commitment = await readEvolutionFreezeCommitment(opts);
  const auditTransition = await readLatestFreezeAuditTransition(opts);

  let previousSeal: EvolutionFreezeSeal | null = null;
  let sealCorruptReason: string | undefined;
  try {
    previousSeal = await readEvolutionFreezeSeal(opts);
  } catch (err) {
    if (
      opts.allowMissingSealRecovery === true &&
      (commitment !== null || auditTransition === "freeze")
    ) {
      sealCorruptReason = err instanceof Error ? err.message : String(err);
    } else {
      throw err;
    }
  }

  const hasDurableFreeze = commitment !== null || auditTransition === "freeze";
  if (previousSeal === null) {
    if (opts.allowMissingSealRecovery !== true || !hasDurableFreeze) {
      throw new EvolutionFreezeMissingSealError(opts.projectId, opts.agentId);
    }
  }

  const nowIso = (opts.now ? opts.now() : new Date()).toISOString();
  const prevDigest = previousSeal?.surface_root_digest ?? commitment?.surface_root_digest;
  await appendEvolutionFreezeAudit(opts, {
    timestamp: nowIso,
    event: "unfreeze",
    actor: unfrozenBy,
    ...(prevDigest !== undefined ? { surface_root_digest: prevDigest } : {}),
    detail: {
      reason,
      ...(previousSeal === null
        ? {
            recovered_missing_seal: true,
            ...(sealCorruptReason !== undefined ? { seal_error: sealCorruptReason } : {}),
          }
        : {}),
    },
  });
  await fs.rm(sealPathFor(opts), {
    force: previousSeal === null,
  });
  await clearEvolutionFreezeCommitment(opts);
  return { previousSeal };
}

/** Returns the lexical protected roots for a frozen Agent (agent_state/, seal, audit log). */
export function frozenProtectedRoots(coords: EvolutionFreezeAgentCoords): string[] {
  const roots = [
    path.resolve(stateDirFor(coords)),
    path.resolve(sealPathFor(coords)),
    path.resolve(auditPathFor(coords)),
  ];
  if (usesCanonicalRegistry(coords)) {
    roots.push(path.resolve(evolutionFreezeRegistryPath(coords.root, coords.projectId)));
  }
  return roots;
}

/**
 * Resolves the canonical filesystem path for `target` even when `target` (or several trailing
 * directories) does not exist yet by walking up to the nearest existing ancestor and calling
 * `realpath`, then re-appending the remaining segments.
 */
export async function resolvePathWithExistingAncestor(
  realpathFn: (p: string) => Promise<string>,
  target: string,
): Promise<string> {
  let cursor = path.resolve(target);
  const tail: string[] = [];
  for (;;) {
    try {
      const resolved = await realpathFn(cursor);
      return tail.length === 0 ? resolved : path.join(resolved, ...tail.reverse());
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        return tail.length === 0 ? cursor : path.join(cursor, ...tail.reverse());
      }
      tail.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

/** True when `candidate` equals `protectedRoot` or lies inside it. */
export function isPathWithinRoot(candidate: string, protectedRoot: string): boolean {
  const normCandidate = path.resolve(candidate);
  const normRoot = path.resolve(protectedRoot);
  if (process.platform === "win32") {
    const rel = path.relative(normRoot.toLowerCase(), normCandidate.toLowerCase());
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  }
  const rel = path.relative(normRoot, normCandidate);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Returns the Agent directory path for convenience in diagnostics. */
export function frozenAgentDirectory(coords: EvolutionFreezeAgentCoords): string {
  return resolveFreezeAgentDir(coords);
}
