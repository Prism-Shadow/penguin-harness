/**
 * Host-side Skill write-back. Backups and locks live under `<stateDir>` outside the Agent's
 * writable `skillsDir`; only `.rsi-staging` stays on the `skillsDir` volume for atomic `rename`.
 * Push and rollback record a durable intent in SQLite before swapping bytes so a crash mid-swap
 * can be reconciled on restart or before the next operation.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  canonicalize,
  computeSkillBundleSha256,
  relPathProblem,
  RsiError,
  SKILL_LIMITS,
  validateAndDecodeSkillBundle,
  verifyVerificationProof,
  type HarnessType,
  type ProofPublicKeyInput,
  type RsiErrorPhase,
  type SkillBundle,
  type SkillBundleFile,
  type SkillBundleRawFile,
  type SkillDiff,
  type SkillsPullResponse,
  type SkillsPushResponse,
  type SkillsRollbackResponse,
  type VerificationProof,
} from "@prismshadow/rsi-protocol";
import type { AdapterDatabase } from "../db.js";
import type {
  SkillBackup,
  SkillBackupEntry,
  SkillPushIntent,
  SkillRollbackIntent,
} from "./store.js";

const TRUST_STATE = "active" as const;
const STAGING = ".rsi-staging";
const BACKUPS_DIR = "backups";
const LOCKS_DIR = "locks";
const LEGACY_BACKUPS_PREFIX = ".rsi-backups/";
const SKILL_NAME = /^[A-Za-z0-9_-]+$/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

type Obj = Record<string, unknown>;

export interface SkillEngineOptions {
  db: AdapterDatabase;
  sourceId: string;
  harnessType: HarnessType;
  stateDir?: string;
  trustedProofKeys?: Readonly<Record<string, ProofPublicKeyInput>>;
  requireProofSignature?: boolean;
  now?: () => Date;
}

export interface RollbackReconcileResult {
  completed: string[];
  aborted: string[];
  failed: Array<{ intentId: string; backupId: string; reason: string }>;
}

export interface SkillEngine {
  pull(skillsDir: string, body: unknown): Promise<SkillsPullResponse>;
  push(skillsDir: string, agentId: string, body: unknown): Promise<SkillsPushResponse>;
  rollback(
    body: unknown,
    resolveSkillsDir: (agentId: string) => Promise<string>,
    requestedAgentId: string | null,
  ): Promise<SkillsRollbackResponse>;
  reconcile(): Promise<RollbackReconcileResult>;
}

export function createSkillEngine(deps: SkillEngineOptions): SkillEngine {
  const now = deps.now ?? (() => new Date());
  const stateDir = resolveStateDir(deps);
  const ctx: EngineContext = {
    store: deps.db.skills,
    sourceId: deps.sourceId,
    harnessType: deps.harnessType,
    stateDir,
    trustedProofKeys: deps.trustedProofKeys,
    requireProofSignature: deps.requireProofSignature,
    now,
  };
  return {
    pull: (skillsDir, body) => pullSkills(skillsDir, body, now),
    push: (skillsDir, agentId, body) => pushSkills(ctx, skillsDir, agentId, body),
    rollback: (body, resolveSkillsDir, requestedAgentId) =>
      rollbackSkills(ctx, body, resolveSkillsDir, requestedAgentId),
    reconcile: () => reconcileIntents(ctx),
  };
}

function resolveStateDir(deps: SkillEngineOptions): string {
  if (deps.stateDir !== undefined && deps.stateDir !== "") return path.resolve(deps.stateDir);
  if (deps.db.location !== ":memory:") return path.dirname(path.resolve(deps.db.location));
  throw new Error("createSkillEngine requires stateDir when AdapterDatabase is in-memory.");
}

const notFile = (error: unknown): boolean => {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR";
};

const lstatOrNull = (target: string) =>
  lstat(target).catch((error: unknown) => {
    if (notFile(error)) return null;
    throw error;
  });

function textOf(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return Buffer.from(text, "utf8").equals(bytes) ? text : null;
  } catch {
    return null;
  }
}

function frontmatterField(markdown: string, key: "description" | "version"): string | undefined {
  const lines = markdown.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trimEnd() !== "---") return undefined;
  const prefix = `${key}:`;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trimEnd() === "---") return undefined;
    if (!line.startsWith(prefix)) continue;
    let value = line.slice(prefix.length).trim();
    if (value === "" || value.startsWith("#")) return undefined;
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) {
      value = value.slice(1, -1);
    }
    return value === "" ? undefined : value;
  }
  return undefined;
}

export async function readInstalledSkillBundle(
  skillsRoot: string,
  name: string,
  phase: RsiErrorPhase,
): Promise<{ bundle: SkillBundle; files: SkillBundleRawFile[] } | null> {
  const bad = (code: "skill_invalid_format" | "skill_too_large", reason: string, relPath = "") =>
    new RsiError(code, `Skill ${name} cannot be bundled: ${reason}.`, {
      phase,
      details: { name, reason, ...(relPath !== "" ? { rel_path: relPath } : {}) },
    });
  const root = path.join(skillsRoot, name);
  const top = await lstatOrNull(root);
  if (top === null) return null;
  if (top.isSymbolicLink()) throw bad("skill_invalid_format", "symlink");
  if (!top.isDirectory()) throw bad("skill_invalid_format", "not_a_directory");

  const files: SkillBundleRawFile[] = [];
  const folded = new Set<string>();
  let total = 0;
  const visit = async (dir: string, rel: string): Promise<void> => {
    for (const entry of (await readdir(dir)).sort()) {
      const abs = path.join(dir, entry);
      const relPath = (rel === "" ? entry : `${rel}/${entry}`).normalize("NFC");
      const stat = await lstat(abs);
      if (stat.isSymbolicLink()) throw bad("skill_invalid_format", "symlink", relPath);
      if (stat.isDirectory()) {
        await visit(abs, relPath);
        continue;
      }
      if (!stat.isFile()) throw bad("skill_invalid_format", "not_a_regular_file", relPath);
      const problem = relPathProblem(relPath);
      if (problem !== null) throw bad("skill_invalid_format", problem, relPath);
      if (!folded.add(relPath.toLowerCase())) {
        throw bad("skill_invalid_format", "path_case_collision", relPath);
      }
      if (files.length >= SKILL_LIMITS.maxFiles) throw bad("skill_too_large", "too_many_files");
      if (stat.size > SKILL_LIMITS.maxFileBytes) {
        throw bad("skill_too_large", "file_too_large", relPath);
      }
      total += stat.size;
      if (total > SKILL_LIMITS.maxTotalBytes) throw bad("skill_too_large", "bundle_too_large");
      files.push({ rel_path: relPath, bytes: await readFile(abs) });
    }
  };
  await visit(root, "");

  const skillMd = files.find((file) => file.rel_path === "SKILL.md");
  const markdown = skillMd === undefined ? null : textOf(skillMd.bytes);
  const description = markdown === null ? undefined : frontmatterField(markdown, "description");
  const version = markdown === null ? undefined : frontmatterField(markdown, "version");
  const wire = [...files]
    .sort((a, b) => (a.rel_path < b.rel_path ? -1 : a.rel_path > b.rel_path ? 1 : 0))
    .map((file): SkillBundleFile => {
      const text = textOf(file.bytes);
      return text !== null
        ? { rel_path: file.rel_path, encoding: "utf8", content: text }
        : {
            rel_path: file.rel_path,
            encoding: "base64",
            content: Buffer.from(file.bytes).toString("base64"),
          };
    });
  return {
    files,
    bundle: {
      name,
      kind: "skill",
      ...(description !== undefined ? { description } : {}),
      ...(version !== undefined ? { version } : {}),
      content_sha256: computeSkillBundleSha256(files),
      files: wire,
    },
  };
}

async function currentHashOf(
  skillsRoot: string,
  name: string,
  phase: RsiErrorPhase,
): Promise<string> {
  const installed = await readInstalledSkillBundle(skillsRoot, name, phase);
  return installed === null ? "absent" : installed.bundle.content_sha256;
}

async function writeSkillFiles(dir: string, files: readonly SkillBundleRawFile[]): Promise<void> {
  await mkdir(dir, { recursive: true });
  for (const file of files) {
    const dest = path.join(dir, ...file.rel_path.split("/"));
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, file.bytes, { mode: 0o644 });
  }
}

export function diffSkillFiles(
  name: string,
  before: readonly SkillBundleRawFile[],
  after: readonly SkillBundleRawFile[],
): SkillDiff {
  const previous = new Map(before.map((file) => [file.rel_path, file.bytes]));
  const next = new Map(after.map((file) => [file.rel_path, file.bytes]));
  return {
    name,
    added: [...next.keys()].filter((rel) => !previous.has(rel)).sort(),
    modified: [...next.keys()]
      .filter(
        (rel) => previous.has(rel) && Buffer.compare(previous.get(rel)!, next.get(rel)!) !== 0,
      )
      .sort(),
    removed: [...previous.keys()].filter((rel) => !next.has(rel)).sort(),
  };
}

async function pullSkills(
  skillsDir: string,
  body: unknown,
  now: () => Date,
): Promise<SkillsPullResponse> {
  const phase = "skills" as const;
  const record = objectBody(body, phase);
  const wanted = record.names;
  if (
    wanted !== undefined &&
    !(Array.isArray(wanted) && wanted.every((name) => typeof name === "string"))
  ) {
    throw invalidRequest(phase, "names must be an array of strings.");
  }
  const entries = await readdir(skillsDir, { withFileTypes: true }).catch((error: unknown) => {
    if (notFile(error)) return [];
    throw error;
  });
  const names = entries
    .filter(
      (entry) => entry.isDirectory() && !entry.name.startsWith(".") && SKILL_NAME.test(entry.name),
    )
    .map((entry) => entry.name)
    .filter((name) => wanted === undefined || (wanted as string[]).includes(name))
    .sort();
  const skills: SkillBundle[] = [];
  for (const name of names) {
    let installed: Awaited<ReturnType<typeof readInstalledSkillBundle>>;
    try {
      installed = await readInstalledSkillBundle(skillsDir, name, phase);
    } catch (error) {
      if (wanted === undefined && error instanceof RsiError) continue;
      throw error;
    }
    if (installed !== null && installed.files.some((file) => file.rel_path === "SKILL.md")) {
      skills.push(installed.bundle);
    }
  }
  return { pulled_at: now().toISOString(), skills };
}

interface EngineContext {
  store: AdapterDatabase["skills"];
  sourceId: string;
  harnessType: HarnessType;
  stateDir: string;
  trustedProofKeys?: Readonly<Record<string, ProofPublicKeyInput>>;
  requireProofSignature?: boolean;
  now: () => Date;
}

async function pushSkills(
  ctx: EngineContext,
  skillsDir: string,
  agentId: string,
  body: unknown,
): Promise<SkillsPushResponse> {
  const phase = "push" as const;
  const record = objectBody(body, phase);
  if (record.mode !== "merge") throw invalidRequest(phase, 'mode must be "merge".');
  if (record.backup_before_write !== true) {
    throw invalidRequest(phase, "backup_before_write must be true.");
  }
  if (!Array.isArray(record.skills) || record.skills.length !== 1) {
    throw invalidRequest(phase, "skills must hold exactly one Skill.");
  }
  const requestId = requireText(record, "request_id", phase, 256);
  const baseHashes = requireStringMap(record, "base_hashes", phase);
  const rolloutStage = record.rollout_stage;
  if (rolloutStage !== "canary" && rolloutStage !== "full") {
    throw invalidRequest(phase, 'rollout_stage must be "canary" or "full".');
  }
  if (record.verification === undefined) throw invalidRequest(phase, "verification is required.");
  if (record.dry_run !== undefined && typeof record.dry_run !== "boolean") {
    throw invalidRequest(phase, "dry_run must be a boolean.");
  }

  const decoded = validateAndDecodeSkillBundle(record.skills[0]);
  if (!decoded.ok) {
    throw new RsiError(decoded.kind, `The Skill bundle is refused: ${decoded.reason}.`, {
      phase,
      details: {
        reason: decoded.reason,
        ...(decoded.rel_path !== undefined ? { rel_path: decoded.rel_path } : {}),
      },
    });
  }
  const name = decoded.name;
  const candidate = decoded.content_sha256;
  if (WINDOWS_RESERVED.test(name) || /[. ]$/.test(name)) {
    throw new RsiError("skill_invalid_format", "Windows reserves this Skill name.", {
      phase,
      details: { reason: "name_reserved" },
    });
  }
  const verdict = verifyVerificationProof(record.verification, {
    target: { agent_id: agentId, source_id: ctx.sourceId, harness_type: ctx.harnessType },
    skills: [{ name, bundle_sha256: candidate }],
    base_hashes: baseHashes,
    ...(ctx.trustedProofKeys !== undefined ? { trusted_keys: ctx.trustedProofKeys } : {}),
    ...(ctx.requireProofSignature !== undefined
      ? { require_signature: ctx.requireProofSignature }
      : {}),
  });
  if (!verdict.ok) {
    throw new RsiError("verification_gate_failed", "The VerificationProof does not hold.", {
      phase,
      details: { step: String(verdict.step), reason: verdict.reason, ...verdict.details },
    });
  }
  const intent = payloadSha256({
    agent_id: agentId,
    mode: record.mode,
    skills: [{ name, content_sha256: candidate }],
    base_hashes: baseHashes,
    verification_sha256: (record.verification as VerificationProof).proof_sha256,
    rollout_stage: rolloutStage,
  });
  const targetDir = path.join(skillsDir, name);

  await ensureNoPendingRollbacks(ctx, agentId, phase);

  return withSkillLocks(ctx.stateDir, skillsDir, [name], phase, async () => {
    const epoch = ctx.store.epoch(ctx.sourceId, agentId);
    const receipt = ctx.store.receipt(ctx.sourceId, agentId, requestId, epoch);
    if (receipt !== null) {
      if (receipt.payloadSha256 !== intent) {
        throw new RsiError("request_id_conflict", "This request_id carried another payload.", {
          phase,
        });
      }
      return { ...receipt.response, already_applied: true };
    }

    const top = await lstatOrNull(targetDir);
    if (top !== null && (top.isSymbolicLink() || !top.isDirectory())) {
      throw new RsiError("target_write_denied", "The Skill's location is not a directory.", {
        phase,
        details: { name },
      });
    }
    const installed = await readInstalledSkillBundle(skillsDir, name, phase);
    const currentHash = installed === null ? "absent" : installed.bundle.content_sha256;
    const bundleHashes = { [name]: candidate };
    if (currentHash === candidate) {
      // A crash after the rename but before the ledger commit leaves a pending intent whose
      // response (including backup_id) is durable; finalize it instead of reporting a bare
      // already_applied.
      const pending = ctx.store.pushIntentFor(ctx.sourceId, agentId, requestId, epoch);
      if (
        pending !== null &&
        pending.status === "pending" &&
        pending.manifest.some((entry) => entry.name === name && entry.appliedHash === candidate)
      ) {
        const at = ctx.now().toISOString();
        ctx.store.commitPushIntent(
          pending.intentId,
          {
            backupId: pending.backupId,
            sourceId: pending.sourceId,
            agentId: pending.agentId,
            manifest: pending.manifest,
            createdAt: at,
            restoredAt: null,
          },
          {
            sourceId: pending.sourceId,
            agentId: pending.agentId,
            requestId: pending.requestId,
            epoch: pending.epoch,
            payloadSha256: pending.payloadSha256,
            response: pending.response,
            createdAt: at,
          },
          at,
        );
        return { ...pending.response, already_applied: true };
      }
      return {
        applied: [],
        skipped: [name],
        conflicts: [],
        diffs: [],
        bundle_hashes: bundleHashes,
        trust_state: TRUST_STATE,
        already_applied: true,
      };
    }
    if (currentHash !== baseHashes[name]) {
      throw new RsiError("skill_conflict_detected", "The Skill changed since it was pulled.", {
        phase,
        details: { name, expected_base: baseHashes[name] ?? "", actual: currentHash },
      });
    }
    const diffs = [diffSkillFiles(name, installed?.files ?? [], decoded.files)];
    if (record.dry_run === true) {
      return {
        applied: [name],
        skipped: [],
        conflicts: [],
        diffs,
        bundle_hashes: bundleHashes,
        trust_state: TRUST_STATE,
      };
    }

    const backupId = `bak_${randomBytes(12).toString("hex")}`;
    const stagingRoot = path.join(skillsDir, STAGING, backupId);
    const stagingDir = path.join(stagingRoot, name);
    const displacedDir = path.join(stagingRoot, "__displaced__", name);
    const backupDirRel = path.posix.join(BACKUPS_DIR, backupId, name);
    const backupTmpRoot = path.join(ctx.stateDir, BACKUPS_DIR, `.tmp-${backupId}`);
    const backupFinalRoot = path.join(ctx.stateDir, BACKUPS_DIR, backupId);
    const existedBefore = installed !== null;
    const manifest: SkillBackupEntry[] = [
      {
        name,
        existedBefore,
        previousHash: currentHash,
        appliedHash: candidate,
        backupDirRel,
        backupRoot: "state_dir",
      },
    ];
    const response: SkillsPushResponse = {
      backup_id: backupId,
      applied: [name],
      skipped: [],
      conflicts: [],
      diffs,
      bundle_hashes: bundleHashes,
      trust_state: TRUST_STATE,
    };
    let movedToDisplaced = false;
    let movedIn = false;
    let backupCommitted = false;
    let intentId: string | null = null;
    try {
      await writeSkillFiles(stagingDir, decoded.files);
      if (existedBefore) {
        await writeSkillFiles(path.join(backupTmpRoot, name), installed.files);
        await rename(backupTmpRoot, backupFinalRoot);
        backupCommitted = true;
      }
      const again = await currentHashOf(skillsDir, name, phase);
      if (again !== currentHash) {
        throw new RsiError("skill_conflict_detected", "The Skill changed since it was pulled.", {
          phase,
          details: { name, expected_base: currentHash, actual: again },
        });
      }
      intentId = `psi_${randomBytes(12).toString("hex")}`;
      ctx.store.beginPushIntent({
        intentId,
        sourceId: ctx.sourceId,
        agentId,
        requestId,
        epoch,
        payloadSha256: intent,
        skillsDir,
        backupId,
        manifest,
        response,
        createdAt: ctx.now().toISOString(),
      });
      if (existedBefore) {
        await mkdir(path.dirname(displacedDir), { recursive: true });
        await rename(targetDir, displacedDir);
        movedToDisplaced = true;
      }
      await mkdir(skillsDir, { recursive: true });
      await rename(stagingDir, targetDir);
      movedIn = true;
      const at = ctx.now().toISOString();
      ctx.store.commitPushIntent(
        intentId,
        {
          backupId,
          sourceId: ctx.sourceId,
          agentId,
          manifest,
          createdAt: at,
          restoredAt: null,
        },
        {
          sourceId: ctx.sourceId,
          agentId,
          requestId,
          epoch,
          payloadSha256: intent,
          response,
          createdAt: at,
        },
        at,
      );
    } catch (error) {
      // Abort the intent only when the disk is known to be back at its previous state. If a
      // rename-back fails, leave the intent pending so reconcile owns the remains.
      let restored = true;
      if (movedIn) {
        await rename(targetDir, stagingDir).catch(() => {
          restored = false;
        });
      }
      if (movedToDisplaced) {
        await rename(displacedDir, targetDir).catch(() => {
          restored = false;
        });
      }
      // Cleanup and abort only when the disk is known to be back at its previous state. If a
      // rename-back failed, keep the staging and backup bytes so reconcile (or a human) can still
      // finish or undo the swap.
      if (restored) {
        await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
        await rm(backupTmpRoot, { recursive: true, force: true }).catch(() => undefined);
        if (backupCommitted) {
          await rm(backupFinalRoot, { recursive: true, force: true }).catch(() => undefined);
        }
        if (intentId !== null) {
          ctx.store.abortPushIntent(intentId, ctx.now().toISOString());
        }
      }
      throw error;
    }
    await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
    return response;
  });
}

async function resolveBackupDir(
  stateDir: string,
  skillsDir: string,
  entry: SkillBackupEntry,
  phase: RsiErrorPhase,
): Promise<string> {
  const invalid = (reason: string) =>
    new RsiError("rollback_failed", "The backup location is invalid.", {
      phase,
      details: { name: entry.name, reason },
    });
  const rel = entry.backupDirRel;
  if (
    typeof rel !== "string" ||
    rel === "" ||
    rel.includes("\0") ||
    rel.includes("\\") ||
    rel.startsWith("/")
  ) {
    throw invalid("malformed_backup_path");
  }
  const segments = rel.split("/");
  if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
    throw invalid("path_traversal");
  }

  let baseRoot: string;
  if (entry.backupRoot === "state_dir") {
    if (segments[0] !== BACKUPS_DIR) throw invalid("outside_backups_dir");
    baseRoot = path.resolve(stateDir);
  } else if (entry.backupRoot === undefined && rel.startsWith(LEGACY_BACKUPS_PREFIX)) {
    baseRoot = path.resolve(skillsDir);
  } else {
    throw invalid("unsupported_backup_root");
  }

  const resolved = path.resolve(baseRoot, ...segments);
  const relative = path.relative(baseRoot, resolved);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw invalid("path_escape");
  }

  let cursor = baseRoot;
  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    const stat = await lstatOrNull(cursor);
    if (stat !== null && stat.isSymbolicLink()) throw invalid("symlink");
  }
  return resolved;
}

interface VerifiedBackup {
  entry: SkillBackupEntry;
  backupDir: string;
  files: SkillBundleRawFile[];
}

async function verifyBackupForEntry(
  stateDir: string,
  skillsDir: string,
  entry: SkillBackupEntry,
  phase: RsiErrorPhase,
): Promise<VerifiedBackup> {
  const backupDir = await resolveBackupDir(stateDir, skillsDir, entry, phase);
  if (!entry.existedBefore) return { entry, backupDir, files: [] };

  const stat = await lstatOrNull(backupDir);
  if (stat === null) {
    throw new RsiError("rollback_failed", "The backup of this Skill is gone.", {
      phase,
      details: { name: entry.name },
    });
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new RsiError("rollback_failed", "The backup of this Skill is not a directory.", {
      phase,
      details: { name: entry.name },
    });
  }

  let loaded: Awaited<ReturnType<typeof readInstalledSkillBundle>>;
  try {
    loaded = await readInstalledSkillBundle(
      path.dirname(backupDir),
      path.basename(backupDir),
      phase,
    );
  } catch (error) {
    throw new RsiError("rollback_failed", "The backup of this Skill failed integrity checks.", {
      phase,
      details: {
        name: entry.name,
        cause: error instanceof RsiError ? error.code : "unreadable",
      },
    });
  }
  if (loaded === null || loaded.bundle.content_sha256 !== entry.previousHash) {
    throw new RsiError("rollback_failed", "The backup digest does not match previousHash.", {
      phase,
      details: { name: entry.name, expected: entry.previousHash },
    });
  }
  return { entry, backupDir, files: loaded.files };
}

async function cleanupBackupDirs(
  stateDir: string,
  skillsDir: string,
  entries: readonly SkillBackupEntry[],
): Promise<void> {
  const parents = new Set<string>();
  for (const entry of entries) {
    if (!entry.existedBefore) continue;
    try {
      const backupDir = await resolveBackupDir(stateDir, skillsDir, entry, "rollback");
      await rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
      parents.add(path.dirname(backupDir));
    } catch {
      // Best-effort cleanup after rollback commit.
    }
  }
  for (const parent of parents) {
    await rmdir(parent).catch(() => undefined);
  }
}

async function ensureNoPendingRollbacks(
  ctx: EngineContext,
  agentId: string,
  phase: RsiErrorPhase,
): Promise<void> {
  const summary = await reconcileIntents(ctx, agentId);
  if (summary.failed.length > 0) {
    const first = summary.failed[0]!;
    throw new RsiError(
      "rollback_failed",
      "A previous Skill operation failed mid-flight and requires inspection.",
      {
        phase,
        details: { intent_id: first.intentId, backup_id: first.backupId, reason: first.reason },
      },
    );
  }
}

async function rollbackSkills(
  ctx: EngineContext,
  body: unknown,
  resolveSkillsDir: (agentId: string) => Promise<string>,
  requestedAgentId: string | null,
): Promise<SkillsRollbackResponse> {
  const phase = "rollback" as const;
  const record = objectBody(body, phase);
  const backupId = requireText(record, "backup_id", phase);
  const expected = requireStringMap(record, "expected_current_hashes", phase);
  const wanted = record.names;
  if (wanted !== undefined) {
    if (
      !Array.isArray(wanted) ||
      wanted.length === 0 ||
      !wanted.every((name) => typeof name === "string" && name !== "")
    ) {
      throw invalidRequest(phase, "names must be a non-empty array of strings.");
    }
    if (new Set(wanted).size !== wanted.length) {
      throw invalidRequest(phase, "names must not contain duplicates.");
    }
  }
  const backup = ctx.store.backup(backupId);
  if (
    backup === null ||
    backup.sourceId !== ctx.sourceId ||
    (requestedAgentId !== null && backup.agentId !== requestedAgentId)
  ) {
    throw new RsiError("backup_not_found", "This source has no such backup.", { phase });
  }
  const entries: SkillBackupEntry[] =
    wanted === undefined
      ? backup.manifest
      : (wanted as string[]).map((name) => {
          const entry = backup.manifest.find((item) => item.name === name);
          if (entry === undefined) {
            throw invalidRequest(phase, `The backup holds no Skill named ${name}.`);
          }
          return entry;
        });
  for (const entry of entries) {
    if (expected[entry.name] === undefined) {
      throw invalidRequest(phase, `expected_current_hashes must name ${entry.name}.`);
    }
  }

  await ensureNoPendingRollbacks(ctx, backup.agentId, phase);

  const skillsDir = await resolveSkillsDir(backup.agentId);
  return withSkillLocks(
    ctx.stateDir,
    skillsDir,
    entries.map((entry) => entry.name),
    phase,
    async () => {
      const current: Record<string, string> = {};
      for (const entry of entries) {
        current[entry.name] = await currentHashOf(skillsDir, entry.name, phase);
      }
      const answer = (alreadyRestored: boolean): SkillsRollbackResponse => ({
        restored: entries.filter((entry) => entry.existedBefore).map((entry) => entry.name),
        removed: entries.filter((entry) => !entry.existedBefore).map((entry) => entry.name),
        current_hashes: current,
        trust_state: TRUST_STATE,
        ...(alreadyRestored ? { already_restored: true } : {}),
      });
      const latest: SkillBackup | null = ctx.store.backup(backupId);
      if (
        latest !== null &&
        latest.restoredAt !== null &&
        entries.every((entry) => current[entry.name] === targetHashOf(entry))
      ) {
        return answer(true);
      }
      for (const entry of entries) {
        if (current[entry.name] !== expected[entry.name]) {
          throw new RsiError(
            "skill_conflict_detected",
            "The Skill changed since the push; rolling back would overwrite that.",
            {
              phase,
              details: {
                name: entry.name,
                expected: expected[entry.name]!,
                actual: current[entry.name]!,
              },
            },
          );
        }
      }

      const verified: VerifiedBackup[] = [];
      for (const entry of entries) {
        verified.push(await verifyBackupForEntry(ctx.stateDir, skillsDir, entry, phase));
      }

      const intentId = `rbi_${randomBytes(12).toString("hex")}`;
      const parkingRoot = path.join(skillsDir, STAGING, `rb-${intentId}`);
      const parkedOf = (name: string) => path.join(parkingRoot, "__parked__", name);
      const restoreOf = (name: string) => path.join(parkingRoot, "__restore__", name);

      for (const item of verified) {
        if (item.entry.existedBefore) {
          await writeSkillFiles(restoreOf(item.entry.name), item.files);
        }
      }

      const createdAt = ctx.now().toISOString();
      ctx.store.beginRollbackIntent({
        intentId,
        backupId,
        sourceId: ctx.sourceId,
        agentId: backup.agentId,
        skillsDir,
        names: entries.map((entry) => entry.name),
        expectedHashes: Object.fromEntries(
          entries.map((entry) => [entry.name, expected[entry.name]!]),
        ),
        parkingDir: parkingRoot,
        createdAt,
      });

      const undoSwap = async (entry: SkillBackupEntry, hadCurrent: boolean): Promise<boolean> => {
        const targetDir = path.join(skillsDir, entry.name);
        let restored = true;
        if (entry.existedBefore) {
          await rm(targetDir, { recursive: true, force: true }).catch(() => {
            restored = false;
          });
        }
        if (hadCurrent) {
          await mkdir(path.dirname(targetDir), { recursive: true }).catch(() => undefined);
          await rename(parkedOf(entry.name), targetDir).catch(() => {
            restored = false;
          });
        }
        return restored;
      };

      const applied: Array<{ entry: SkillBackupEntry; hadCurrent: boolean }> = [];
      let restoreFailed = false;
      try {
        for (const item of verified) {
          const { entry } = item;
          const targetDir = path.join(skillsDir, entry.name);
          const parked = parkedOf(entry.name);
          const hadCurrent = (await lstatOrNull(targetDir)) !== null;
          try {
            if (hadCurrent) {
              await mkdir(path.dirname(parked), { recursive: true });
              await rename(targetDir, parked);
            }
            if (entry.existedBefore) await rename(restoreOf(entry.name), targetDir);
          } catch (error) {
            if (hadCurrent) {
              await rename(parked, targetDir).catch(() => {
                restoreFailed = true;
              });
            }
            throw new RsiError("rollback_failed", "The Skill could not be restored.", {
              phase,
              details: {
                name: entry.name,
                cause: (error as NodeJS.ErrnoException).code ?? "unknown",
              },
            });
          }
          applied.push({ entry, hadCurrent });
          current[entry.name] = targetHashOf(entry);
        }
        ctx.store.commitRollbackIntent(
          intentId,
          backupId,
          ctx.sourceId,
          backup.agentId,
          ctx.now().toISOString(),
        );
      } catch (error) {
        let restored = !restoreFailed;
        for (const { entry, hadCurrent } of applied.reverse()) {
          if (!(await undoSwap(entry, hadCurrent))) restored = false;
        }
        if (restored) {
          ctx.store.abortRollbackIntent(intentId, ctx.now().toISOString());
          await rm(parkingRoot, { recursive: true, force: true }).catch(() => undefined);
        }
        throw error;
      }

      await rm(parkingRoot, { recursive: true, force: true }).catch(() => undefined);
      await cleanupBackupDirs(ctx.stateDir, skillsDir, entries);
      return answer(false);
    },
  );
}

function targetHashOf(entry: SkillBackupEntry): string {
  return entry.existedBefore ? entry.previousHash : "absent";
}

async function reconcileIntents(
  ctx: EngineContext,
  agentId?: string,
): Promise<RollbackReconcileResult> {
  const result: RollbackReconcileResult = { completed: [], aborted: [], failed: [] };
  const filter = {
    sourceId: ctx.sourceId,
    ...(agentId !== undefined ? { agentId } : {}),
  };
  for (const intent of ctx.store.pendingRollbackIntents(filter)) {
    await reconcileSingleIntent(ctx, intent, result);
  }
  for (const intent of ctx.store.pendingPushIntents(filter)) {
    await reconcilePushIntent(ctx, intent, result);
  }
  return result;
}

async function reconcileSingleIntent(
  ctx: EngineContext,
  intent: SkillRollbackIntent,
  result: RollbackReconcileResult,
): Promise<void> {
  await withSkillLocks(ctx.stateDir, intent.skillsDir, intent.names, "rollback", async () => {
    const latest = ctx.store.rollbackIntent(intent.intentId);
    if (latest === null || latest.status !== "pending") return;

    const backup = ctx.store.backup(latest.backupId);
    if (backup === null) {
      result.failed.push({
        intentId: latest.intentId,
        backupId: latest.backupId,
        reason: "backup_not_found",
      });
      return;
    }

    const entries: SkillBackupEntry[] = [];
    for (const name of latest.names) {
      const entry = backup.manifest.find((item) => item.name === name);
      if (entry === undefined) {
        result.failed.push({
          intentId: latest.intentId,
          backupId: latest.backupId,
          reason: "backup_entry_missing",
        });
        return;
      }
      entries.push(entry);
    }

    const diskHashes: Record<string, string> = {};
    for (const entry of entries) {
      try {
        diskHashes[entry.name] = await currentHashOf(latest.skillsDir, entry.name, "rollback");
      } catch {
        result.failed.push({
          intentId: latest.intentId,
          backupId: latest.backupId,
          reason: "unexpected_disk_state",
        });
        return;
      }
    }

    // Case A: All targets on disk already match post-rollback state; only DB commit was missed.
    if (entries.every((entry) => diskHashes[entry.name] === targetHashOf(entry))) {
      ctx.store.commitRollbackIntent(
        latest.intentId,
        latest.backupId,
        latest.sourceId,
        latest.agentId,
        ctx.now().toISOString(),
      );
      await rm(latest.parkingDir, { recursive: true, force: true }).catch(() => undefined);
      await cleanupBackupDirs(ctx.stateDir, latest.skillsDir, entries);
      result.completed.push(latest.intentId);
      return;
    }

    // Case B: All targets on disk still match pre-rollback hashes; swap had not changed disk.
    if (entries.every((entry) => diskHashes[entry.name] === latest.expectedHashes[entry.name])) {
      ctx.store.abortRollbackIntent(latest.intentId, ctx.now().toISOString());
      await rm(latest.parkingDir, { recursive: true, force: true }).catch(() => undefined);
      result.aborted.push(latest.intentId);
      return;
    }

    // Case C: Partial / mid-swap state. First verify no external mutation happened.
    const allowedMidState = entries.every((entry) => {
      const disk = diskHashes[entry.name];
      const expectedPre = latest.expectedHashes[entry.name];
      const target = targetHashOf(entry);
      return disk === target || disk === expectedPre || (entry.existedBefore && disk === "absent");
    });
    if (!allowedMidState) {
      result.failed.push({
        intentId: latest.intentId,
        backupId: latest.backupId,
        reason: "unexpected_disk_state",
      });
      return;
    }

    // Verify backups for entries not yet at their post-rollback target.
    const verifiedMap = new Map<string, VerifiedBackup>();
    let backupReady = true;
    for (const entry of entries) {
      if (diskHashes[entry.name] === targetHashOf(entry)) continue;
      if (!entry.existedBefore) continue;
      try {
        verifiedMap.set(
          entry.name,
          await verifyBackupForEntry(ctx.stateDir, latest.skillsDir, entry, "rollback"),
        );
      } catch {
        backupReady = false;
        break;
      }
    }

    if (!backupReady) {
      const restored = await tryRestoreFromParking(latest, entries, diskHashes);
      if (restored) {
        ctx.store.abortRollbackIntent(latest.intentId, ctx.now().toISOString());
        await rm(latest.parkingDir, { recursive: true, force: true }).catch(() => undefined);
        result.aborted.push(latest.intentId);
      } else {
        result.failed.push({
          intentId: latest.intentId,
          backupId: latest.backupId,
          reason: "backup_unavailable_and_unrecoverable",
        });
      }
      return;
    }

    // Roll forward remaining entries from the intact backup.
    try {
      for (const entry of entries) {
        const target = targetHashOf(entry);
        if (diskHashes[entry.name] === target) continue;
        const targetDir = path.join(latest.skillsDir, entry.name);
        if (diskHashes[entry.name] !== "absent") {
          const parked = path.join(latest.parkingDir, "__parked__", entry.name);
          if ((await lstatOrNull(parked)) === null) {
            await mkdir(path.dirname(parked), { recursive: true });
            await rename(targetDir, parked);
          } else {
            await rm(targetDir, { recursive: true, force: true });
          }
        }
        if (entry.existedBefore) {
          const loaded = verifiedMap.get(entry.name)!;
          const restoreDir = path.join(latest.parkingDir, "__restore__", entry.name);
          await rm(restoreDir, { recursive: true, force: true }).catch(() => undefined);
          await writeSkillFiles(restoreDir, loaded.files);
          await mkdir(latest.skillsDir, { recursive: true });
          await rename(restoreDir, targetDir);
        }
      }
      for (const entry of entries) {
        const verifiedHash = await currentHashOf(latest.skillsDir, entry.name, "rollback");
        if (verifiedHash !== targetHashOf(entry)) {
          result.failed.push({
            intentId: latest.intentId,
            backupId: latest.backupId,
            reason: "reconcile_post_check_failed",
          });
          return;
        }
      }
    } catch {
      result.failed.push({
        intentId: latest.intentId,
        backupId: latest.backupId,
        reason: "reconcile_swap_failed",
      });
      return;
    }

    ctx.store.commitRollbackIntent(
      latest.intentId,
      latest.backupId,
      latest.sourceId,
      latest.agentId,
      ctx.now().toISOString(),
    );
    await rm(latest.parkingDir, { recursive: true, force: true }).catch(() => undefined);
    await cleanupBackupDirs(ctx.stateDir, latest.skillsDir, entries);
    result.completed.push(latest.intentId);
  });
}

async function reconcilePushIntent(
  ctx: EngineContext,
  intent: SkillPushIntent,
  result: RollbackReconcileResult,
): Promise<void> {
  const names = intent.manifest.map((entry) => entry.name);
  await withSkillLocks(ctx.stateDir, intent.skillsDir, names, "push", async () => {
    const latest = ctx.store.pushIntent(intent.intentId);
    if (latest === null || latest.status !== "pending") return;

    const diskHashes: Record<string, string> = {};
    for (const entry of latest.manifest) {
      try {
        diskHashes[entry.name] = await currentHashOf(latest.skillsDir, entry.name, "push");
      } catch {
        result.failed.push({
          intentId: latest.intentId,
          backupId: latest.backupId,
          reason: "unexpected_disk_state",
        });
        return;
      }
    }

    const stagingRoot = path.join(latest.skillsDir, STAGING, latest.backupId);
    // Case A: the rename landed but the ledger commit did not. Finishing the push keeps the
    // backup and the receipt (with backup_id) for every later replay.
    if (latest.manifest.every((entry) => diskHashes[entry.name] === entry.appliedHash)) {
      const at = ctx.now().toISOString();
      ctx.store.commitPushIntent(
        latest.intentId,
        {
          backupId: latest.backupId,
          sourceId: latest.sourceId,
          agentId: latest.agentId,
          manifest: latest.manifest,
          createdAt: at,
          restoredAt: null,
        },
        {
          sourceId: latest.sourceId,
          agentId: latest.agentId,
          requestId: latest.requestId,
          epoch: latest.epoch,
          payloadSha256: latest.payloadSha256,
          response: latest.response,
          createdAt: at,
        },
        at,
      );
      await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
      result.completed.push(latest.intentId);
      return;
    }

    // Case B: the disk never gained the new bytes, so the push did not take effect. Drop its
    // intent, staging root and backup; a retry with the same request_id starts fresh.
    if (latest.manifest.every((entry) => diskHashes[entry.name] === targetHashOf(entry))) {
      ctx.store.abortPushIntent(latest.intentId, ctx.now().toISOString());
      await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
      await rm(path.join(ctx.stateDir, BACKUPS_DIR, latest.backupId), {
        recursive: true,
        force: true,
      }).catch(() => undefined);
      result.aborted.push(latest.intentId);
      return;
    }

    // Case C: a crash between `rename(targetDir, displacedDir)` and
    // `rename(stagingDir, targetDir)` leaves the target absent while the candidate and the
    // displaced previous bytes survive under the staging root. Finish the swap when the candidate
    // is intact, or undo it when only the displaced previous bytes are intact. v1 pushes exactly
    // one Skill, so the surviving directories can be matched by name.
    if (latest.manifest.length === 1) {
      const entry = latest.manifest[0]!;
      if (diskHashes[entry.name] === "absent") {
        const targetDir = path.join(latest.skillsDir, entry.name);
        const stagedDir = path.join(stagingRoot, entry.name);
        const displacedDir = path.join(stagingRoot, "__displaced__", entry.name);
        const hashStagingDir = async (dir: string): Promise<string | null> => {
          try {
            const loaded = await readInstalledSkillBundle(
              path.dirname(dir),
              path.basename(dir),
              "push",
            );
            return loaded === null ? null : loaded.bundle.content_sha256;
          } catch {
            return null;
          }
        };
        const stagedHash = await hashStagingDir(stagedDir);
        const displacedHash = await hashStagingDir(displacedDir);
        if (
          stagedHash === entry.appliedHash &&
          (!entry.existedBefore || displacedHash === entry.previousHash)
        ) {
          await mkdir(latest.skillsDir, { recursive: true });
          await rename(stagedDir, targetDir);
          const at = ctx.now().toISOString();
          ctx.store.commitPushIntent(
            latest.intentId,
            {
              backupId: latest.backupId,
              sourceId: latest.sourceId,
              agentId: latest.agentId,
              manifest: latest.manifest,
              createdAt: at,
              restoredAt: null,
            },
            {
              sourceId: latest.sourceId,
              agentId: latest.agentId,
              requestId: latest.requestId,
              epoch: latest.epoch,
              payloadSha256: latest.payloadSha256,
              response: latest.response,
              createdAt: at,
            },
            at,
          );
          await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
          result.completed.push(latest.intentId);
          return;
        }
        if (displacedHash === entry.previousHash) {
          await mkdir(latest.skillsDir, { recursive: true });
          await rename(displacedDir, targetDir);
          ctx.store.abortPushIntent(latest.intentId, ctx.now().toISOString());
          await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
          await rm(path.join(ctx.stateDir, BACKUPS_DIR, latest.backupId), {
            recursive: true,
            force: true,
          }).catch(() => undefined);
          result.aborted.push(latest.intentId);
          return;
        }
      }
    }

    // Otherwise neither the previous nor the applied bytes are recoverable deterministically;
    // refuse until a human inspects the Skill.
    result.failed.push({
      intentId: latest.intentId,
      backupId: latest.backupId,
      reason: "conflict",
    });
  });
}

async function tryRestoreFromParking(
  intent: SkillRollbackIntent,
  entries: readonly SkillBackupEntry[],
  diskHashes: Readonly<Record<string, string>>,
): Promise<boolean> {
  try {
    for (const entry of entries) {
      const expectedPre = intent.expectedHashes[entry.name];
      if (diskHashes[entry.name] === expectedPre) continue;
      if (diskHashes[entry.name] !== "absent") return false;
      if (expectedPre === "absent") continue;
      const parked = path.join(intent.parkingDir, "__parked__", entry.name);
      if ((await lstatOrNull(parked)) === null) return false;
      const targetDir = path.join(intent.skillsDir, entry.name);
      await mkdir(intent.skillsDir, { recursive: true });
      await rename(parked, targetDir);
    }
    for (const entry of entries) {
      const actual = await currentHashOf(intent.skillsDir, entry.name, "rollback");
      if (actual !== intent.expectedHashes[entry.name]) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function payloadSha256(intent: Record<string, unknown>): string {
  return createHash("sha256")
    .update("rsi-push-intent-v1\0")
    .update(canonicalize(intent))
    .digest("hex");
}

function objectBody(body: unknown, phase: RsiErrorPhase): Obj {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalidRequest(phase, "The request body must be a JSON object.");
  }
  return body as Obj;
}

function invalidRequest(phase: RsiErrorPhase, message: string): RsiError {
  return new RsiError("invalid_request", message, { phase });
}

function requireText(body: Obj, key: string, phase: RsiErrorPhase, maxLen = 512): string {
  const value = body[key];
  if (typeof value !== "string" || value === "" || value.length > maxLen) {
    throw invalidRequest(phase, `${key} must be a non-empty string of at most ${maxLen} chars.`);
  }
  return value;
}

function requireStringMap(body: Obj, key: string, phase: RsiErrorPhase): Record<string, string> {
  const value = body[key];
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    !Object.values(value as Obj).every((item) => typeof item === "string")
  ) {
    throw invalidRequest(phase, `${key} must be an object of strings.`);
  }
  return value as Record<string, string>;
}

const lockTails = new Map<string, Promise<void>>();

async function withInProcessLocks<T>(keys: readonly string[], work: () => Promise<T>): Promise<T> {
  const releases: (() => void)[] = [];
  try {
    for (const key of [...new Set(keys)].sort()) {
      const previous = lockTails.get(key) ?? Promise.resolve();
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const tail = previous.then(() => held);
      lockTails.set(key, tail);
      releases.push(() => {
        release();
        if (lockTails.get(key) === tail) lockTails.delete(key);
      });
      await previous;
    }
    return await work();
  } finally {
    for (const release of releases) release();
  }
}

function skillLockFilePath(stateDir: string, normalizedSkillsDir: string, name: string): string {
  const digest = createHash("sha256").update(`${normalizedSkillsDir}\0${name}`).digest("hex");
  return path.join(stateDir, LOCKS_DIR, `${digest}.lock`);
}

async function withSkillLocks<T>(
  stateDir: string,
  skillsDir: string,
  names: readonly string[],
  phase: RsiErrorPhase,
  work: () => Promise<T>,
): Promise<T> {
  const normalizedSkillsDir = path.resolve(skillsDir);
  const ordered = [...new Set(names)].sort();
  return withInProcessLocks(
    ordered.map((name) => `${normalizedSkillsDir}\0${name}`),
    async () => {
      const releases: (() => Promise<void>)[] = [];
      try {
        for (const name of ordered) {
          releases.push(
            await acquireLockFile(skillLockFilePath(stateDir, normalizedSkillsDir, name), phase),
          );
        }
        return await work();
      } finally {
        for (const release of releases.reverse()) await release();
      }
    },
  );
}

async function acquireLockFile(
  lockPath: string,
  phase: RsiErrorPhase,
): Promise<() => Promise<void>> {
  await mkdir(path.dirname(lockPath), { recursive: true });
  const deadline = Date.now() + 15_000;
  for (;;) {
    try {
      const handle = await open(lockPath, "wx");
      try {
        await handle.writeFile(`${process.pid}\n`);
      } finally {
        await handle.close();
      }
      return async () => {
        await rm(lockPath, { force: true }).catch(() => undefined);
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (await lockFileIsStale(lockPath)) {
        await rm(lockPath, { force: true }).catch(() => undefined);
        continue;
      }
      if (Date.now() >= deadline) {
        throw new RsiError("source_unavailable", "This Skill is busy.", { phase, retryable: true });
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}

async function lockFileIsStale(lockPath: string): Promise<boolean> {
  const text = await readFile(lockPath, "utf8").catch(() => "");
  const pid = Number(text.trim());
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}
