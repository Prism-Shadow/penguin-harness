/**
 * Host-side Skill write-back. The five steps always run in order: the bundle decodes, the proof
 * verifies, the request_id is replayed or refused, base_hashes still describe the disk, then the
 * old directory is renamed aside and the staged directory renamed in. A failure after the swap
 * renames it back, so the disk and the ledger agree.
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
import type { SkillBackup, SkillBackupEntry } from "./store.js";

const TRUST_STATE = "active" as const;
const STAGING = ".rsi-staging";
const BACKUPS = ".rsi-backups";
const LOCKS = ".rsi-locks";
const SKILL_NAME = /^[A-Za-z0-9_-]+$/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

type Obj = Record<string, unknown>;

export interface SkillEngine {
  pull(skillsDir: string, body: unknown): Promise<SkillsPullResponse>;
  push(skillsDir: string, agentId: string, body: unknown): Promise<SkillsPushResponse>;
  rollback(
    body: unknown,
    resolveSkillsDir: (agentId: string) => Promise<string>,
    requestedAgentId: string | null,
  ): Promise<SkillsRollbackResponse>;
}

export function createSkillEngine(deps: {
  db: AdapterDatabase;
  sourceId: string;
  harnessType: HarnessType;
  now?: () => Date;
}): SkillEngine {
  const now = deps.now ?? (() => new Date());
  const store = deps.db.skills;
  return {
    pull: (skillsDir, body) => pullSkills(skillsDir, body, now),
    push: (skillsDir, agentId, body) =>
      pushSkills(
        { store, sourceId: deps.sourceId, harnessType: deps.harnessType, now },
        skillsDir,
        agentId,
        body,
      ),
    rollback: (body, resolveSkillsDir, requestedAgentId) =>
      rollbackSkills(
        { store, sourceId: deps.sourceId, now },
        body,
        resolveSkillsDir,
        requestedAgentId,
      ),
  };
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
      if (stat.size > SKILL_LIMITS.maxFileBytes)
        throw bad("skill_too_large", "file_too_large", relPath);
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

interface PushContext {
  store: AdapterDatabase["skills"];
  sourceId: string;
  harnessType: HarnessType;
  now: () => Date;
}

async function pushSkills(
  ctx: PushContext,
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

  return withSkillLocks(skillsDir, [name], phase, async () => {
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
    if (top !== null && !top.isDirectory()) {
      throw new RsiError("target_write_denied", "The Skill's location is not a directory.", {
        phase,
        details: { name },
      });
    }
    const installed = await readInstalledSkillBundle(skillsDir, name, phase);
    const currentHash = installed === null ? "absent" : installed.bundle.content_sha256;
    const bundleHashes = { [name]: candidate };
    if (currentHash === candidate) {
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
    const backupDirRel = path.posix.join(BACKUPS, backupId, name);
    const backupDir = path.join(skillsDir, ...backupDirRel.split("/"));
    const existedBefore = installed !== null;
    let movedToBackup = false;
    let movedIn = false;
    let response!: SkillsPushResponse;
    try {
      await mkdir(stagingDir, { recursive: true });
      for (const file of decoded.files) {
        const dest = path.join(stagingDir, ...file.rel_path.split("/"));
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, file.bytes, { mode: 0o644 });
      }
      const again = await currentHashOf(skillsDir, name, phase);
      if (again !== currentHash) {
        throw new RsiError("skill_conflict_detected", "The Skill changed since it was pulled.", {
          phase,
          details: { name, expected_base: currentHash, actual: again },
        });
      }
      if (existedBefore) {
        await mkdir(path.dirname(backupDir), { recursive: true });
        await rename(targetDir, backupDir);
        movedToBackup = true;
      }
      await mkdir(skillsDir, { recursive: true });
      await rename(stagingDir, targetDir);
      movedIn = true;
      response = {
        backup_id: backupId,
        applied: [name],
        skipped: [],
        conflicts: [],
        diffs,
        bundle_hashes: bundleHashes,
        trust_state: TRUST_STATE,
      };
      const at = ctx.now().toISOString();
      ctx.store.recordPush(
        {
          backupId,
          sourceId: ctx.sourceId,
          agentId,
          manifest: [
            {
              name,
              existedBefore,
              previousHash: currentHash,
              appliedHash: candidate,
              backupDirRel,
            },
          ],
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
      );
    } catch (error) {
      if (movedIn) await rename(targetDir, stagingDir).catch(() => undefined);
      if (movedToBackup) await rename(backupDir, targetDir).catch(() => undefined);
      await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
    return response;
  });
}

interface RollbackContext {
  store: AdapterDatabase["skills"];
  sourceId: string;
  now: () => Date;
}

async function rollbackSkills(
  ctx: RollbackContext,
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
  const skillsDir = await resolveSkillsDir(backup.agentId);
  return withSkillLocks(
    skillsDir,
    entries.map((entry) => entry.name),
    phase,
    async () => {
      const current: Record<string, string> = {};
      for (const entry of entries)
        current[entry.name] = await currentHashOf(skillsDir, entry.name, phase);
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
        entries.every((entry) => current[entry.name] === entry.previousHash)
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
      const backupDirOf = (entry: SkillBackupEntry) =>
        path.join(skillsDir, ...entry.backupDirRel.split("/"));
      for (const entry of entries) {
        if (entry.existedBefore && (await lstatOrNull(backupDirOf(entry))) === null) {
          throw new RsiError("rollback_failed", "The backup of this Skill is gone.", {
            phase,
            details: { name: entry.name },
          });
        }
      }
      const parkingRoot = path.join(skillsDir, STAGING, `rb-${backupId}`);
      const parkedOf = (entry: SkillBackupEntry) => path.join(parkingRoot, entry.name);
      const undoSwap = async (entry: SkillBackupEntry, hadCurrent: boolean): Promise<boolean> => {
        const targetDir = path.join(skillsDir, entry.name);
        let restored = true;
        if (entry.existedBefore) {
          await rename(targetDir, backupDirOf(entry)).catch(() => {
            restored = false;
          });
        } else {
          await rm(targetDir, { recursive: true, force: true }).catch(() => {
            restored = false;
          });
        }
        if (hadCurrent) {
          await rename(parkedOf(entry), targetDir).catch(() => {
            restored = false;
          });
        }
        return restored;
      };
      const applied: Array<{ entry: SkillBackupEntry; hadCurrent: boolean }> = [];
      const at = ctx.now().toISOString();
      let restoreFailed = false;
      try {
        for (const entry of entries) {
          const targetDir = path.join(skillsDir, entry.name);
          const parked = parkedOf(entry);
          const hadCurrent = (await lstatOrNull(targetDir)) !== null;
          try {
            if (hadCurrent) {
              await mkdir(path.dirname(parked), { recursive: true });
              await rename(targetDir, parked);
            }
            if (entry.existedBefore) await rename(backupDirOf(entry), targetDir);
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
          current[entry.name] = entry.existedBefore ? entry.previousHash : "absent";
        }
        ctx.store.recordRollback(backupId, ctx.sourceId, backup.agentId, at);
      } catch (error) {
        let restored = !restoreFailed;
        for (const { entry, hadCurrent } of applied.reverse()) {
          if (!(await undoSwap(entry, hadCurrent))) restored = false;
        }
        if (restored)
          await rm(parkingRoot, { recursive: true, force: true }).catch(() => undefined);
        throw error;
      }
      await rm(parkingRoot, { recursive: true, force: true }).catch(() => undefined);
      await rmdir(path.join(skillsDir, BACKUPS, backupId)).catch(() => undefined);
      return answer(false);
    },
  );
}

function payloadSha256(intent: Record<string, unknown>): string {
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

async function withSkillLocks<T>(
  skillsDir: string,
  names: readonly string[],
  phase: RsiErrorPhase,
  work: () => Promise<T>,
): Promise<T> {
  const ordered = [...new Set(names)].sort();
  return withInProcessLocks(
    ordered.map((name) => `${skillsDir}\0${name}`),
    async () => {
      const releases: (() => Promise<void>)[] = [];
      try {
        for (const name of ordered) {
          releases.push(await acquireLockFile(path.join(skillsDir, LOCKS, name), phase));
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
      await handle.writeFile(`${process.pid}\n`);
      await handle.close();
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
