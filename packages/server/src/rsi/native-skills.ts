/**
 * The native Penguin Adapter's Skill operations: `skills.pull`, `skills.push`, `skills.rollback`.
 *
 * A push writes into a live Agent State, so it goes through PRFC-0028's protection chain in
 * order: the bundle checks out (1), the VerificationProof checks out (2), then, under the
 * Skill's own lock, the `request_id` is idempotent (3), `base_hashes` still describe the disk
 * (4), and the swap leaves a backup behind (5). `replaceSkillDirectory` is not used: it deletes
 * the old directory before the new one stands, so a crash between the two loses the Skill.
 * Here staging and backup live in dot-prefixed folders of the same `skills/` directory (the
 * Skill listings skip them, and a rename never crosses a volume), and the old directory is
 * renamed away, never deleted.
 */
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, readdir, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  isValidId,
  isWindowsReservedName,
  parseSkillFrontmatter,
  skillsDir,
} from "@prismshadow/penguin-core";
import {
  canonicalize,
  computeSkillBundleSha256,
  relPathProblem,
  RsiError,
  SKILL_LIMITS,
  validateAndDecodeSkillBundle,
  verifyVerificationProof,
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
import type {
  RsiSkillBackupEntry,
  RsiSkillBackupRow,
  RsiSourceRow,
  RsiStore,
} from "@prismshadow/penguin-library-rsi";
import type { Paths } from "../hmr/capabilities.js";
import {
  invalidRequest,
  requireCapability,
  requireStringMap,
  requireText,
  resolveAgentId,
} from "./native-common.js";
import type { AgentResolverDeps, Obj } from "./native-common.js";

export interface NativeSkillsDeps extends AgentResolverDeps {
  store: Pick<
    RsiStore,
    | "getSkillEpoch"
    | "getSkillPushReceipt"
    | "getSkillBackup"
    | "recordSkillPush"
    | "recordSkillRollback"
  >;
  paths: Pick<Paths, "root">;
  now: () => Date;
}

/** A native Skill is on disk and loaded by the next run: there is no trust step to wait for. */
const TRUST_STATE = "active" as const;
const STAGING = ".rsi-staging";
const BACKUPS = ".rsi-backups";

// ---------------------------------------------------------------------------
// Per-Skill lock
// ---------------------------------------------------------------------------

/** The tail of each held key's queue. In-process only: one server owns an Agent State at a time. */
const lockTails = new Map<string, Promise<void>>();

/** Runs `work` holding every key, taken in sorted order so two callers cannot wait on each other. */
async function withLocks<T>(keys: readonly string[], work: () => Promise<T>): Promise<T> {
  const releases: (() => void)[] = [];
  try {
    for (const key of [...new Set(keys)].sort()) {
      const previous = lockTails.get(key) ?? Promise.resolve();
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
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

const lockKey = (projectId: string, agentId: string, name: string): string =>
  `${projectId}\n${agentId}\n${name}`;

// ---------------------------------------------------------------------------
// Reading an installed Skill
// ---------------------------------------------------------------------------

interface InstalledBundle {
  bundle: SkillBundle;
  files: SkillBundleRawFile[];
}

const notFile = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException).code === "ENOENT" ||
  (error as NodeJS.ErrnoException).code === "ENOTDIR";

const lstatOrNull = (target: string) =>
  lstat(target).catch((error: unknown) => {
    if (notFile(error)) return null;
    throw error;
  });

/** UTF-8 text without a NUL that re-encodes to the very same bytes; otherwise `null`. */
function textOf(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return Buffer.from(text, "utf8").equals(bytes) ? text : null;
  } catch {
    return null;
  }
}

/**
 * `<skillsRoot>/<name>` as a bundle, byte for byte, or `null` when there is no such directory.
 * Every entry is `lstat`ed, and a symlink anywhere (the directory itself included) is refused:
 * following one could read, or later replace, something outside the Skill.
 */
export async function readInstalledSkillBundle(
  skillsRoot: string,
  name: string,
  phase: RsiErrorPhase,
): Promise<InstalledBundle | null> {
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
  const meta = skillMd === undefined ? null : parseSkillFrontmatter(textOf(skillMd.bytes) ?? "");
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
      ...(meta !== null && meta.description !== "" ? { description: meta.description } : {}),
      ...(meta !== null && meta.version !== "" ? { version: meta.version } : {}),
      content_sha256: computeSkillBundleSha256(files),
      files: wire,
    },
  };
}

/** What is installed under `name`: its digest, or `"absent"`. */
async function currentHashOf(
  skillsRoot: string,
  name: string,
  phase: RsiErrorPhase,
): Promise<string> {
  const installed = await readInstalledSkillBundle(skillsRoot, name, phase);
  return installed === null ? "absent" : installed.bundle.content_sha256;
}

// ---------------------------------------------------------------------------
// skills.pull
// ---------------------------------------------------------------------------

export async function pullNativeSkills(
  deps: NativeSkillsDeps,
  source: RsiSourceRow,
  body: Obj,
): Promise<SkillsPullResponse> {
  const phase = "skills" as const;
  requireCapability(source.capabilities.skills.pull, phase, "skills.pull");
  const wanted = body.names;
  if (
    wanted !== undefined &&
    !(Array.isArray(wanted) && wanted.every((name) => typeof name === "string"))
  ) {
    throw invalidRequest(phase, "names must be an array of strings.");
  }
  const agentId = await resolveAgentId(deps, source, body.agent_id, phase);
  if (agentId === null) throw invalidRequest(phase, "agent_id is required for skills.pull.");

  const skillsRoot = skillsDir(deps.paths.root, source.projectId, agentId);
  const entries = await readdir(skillsRoot, { withFileTypes: true }).catch((error: unknown) => {
    if (notFile(error)) return [];
    throw error;
  });
  const names = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && isValidId(entry.name))
    .map((entry) => entry.name)
    .filter((name) => wanted === undefined || (wanted as string[]).includes(name))
    .sort();
  const skills: SkillBundle[] = [];
  for (const name of names) {
    let installed: InstalledBundle | null;
    try {
      installed = await readInstalledSkillBundle(skillsRoot, name, phase);
    } catch (error) {
      // One Skill that cannot be bundled must not hide the rest of an unfiltered pull.
      if (wanted === undefined && error instanceof RsiError) continue;
      throw error;
    }
    if (installed !== null && installed.files.some((file) => file.rel_path === "SKILL.md")) {
      skills.push(installed.bundle);
    }
  }
  return { pulled_at: deps.now().toISOString(), skills };
}

// ---------------------------------------------------------------------------
// skills.push
// ---------------------------------------------------------------------------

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

/** The push as the receipt remembers it: what a retry under the same `request_id` must repeat. */
function payloadSha256(intent: Record<string, unknown>): string {
  return createHash("sha256")
    .update("rsi-push-intent-v1\0")
    .update(canonicalize(intent))
    .digest("hex");
}

export async function pushNativeSkills(
  deps: NativeSkillsDeps,
  source: RsiSourceRow,
  body: Obj,
): Promise<SkillsPushResponse> {
  const phase = "push" as const;
  requireCapability(source.capabilities.skills.push, phase, "skills.push");
  if (!source.capabilities.skills.writable) {
    throw new RsiError("target_write_denied", "This source's Skills are read-only.", { phase });
  }
  if (body.mode !== "merge") throw invalidRequest(phase, 'mode must be "merge".');
  if (body.backup_before_write !== true) {
    throw invalidRequest(phase, "backup_before_write must be true.");
  }
  if (!Array.isArray(body.skills) || body.skills.length !== 1) {
    throw invalidRequest(phase, "skills must hold exactly one Skill.");
  }
  const requestId = requireText(body, "request_id", phase, 256);
  const baseHashes = requireStringMap(body, "base_hashes", phase);
  const rolloutStage = body.rollout_stage;
  if (rolloutStage !== "canary" && rolloutStage !== "full") {
    throw invalidRequest(phase, 'rollout_stage must be "canary" or "full".');
  }
  if (body.verification === undefined) throw invalidRequest(phase, "verification is required.");
  if (body.dry_run !== undefined && typeof body.dry_run !== "boolean") {
    throw invalidRequest(phase, "dry_run must be a boolean.");
  }
  const agentId = await resolveAgentId(deps, source, body.agent_id, phase);
  if (agentId === null) throw invalidRequest(phase, "agent_id is required for skills.push.");

  // 1. The bundle is what it says it is.
  const decoded = validateAndDecodeSkillBundle(body.skills[0]);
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
  if (isWindowsReservedName(name)) {
    throw new RsiError("skill_invalid_format", "Windows reserves this Skill name.", {
      phase,
      details: { reason: "name_reserved" },
    });
  }

  // 2. The proof is for this target and this exact bundle.
  const verdict = verifyVerificationProof(body.verification, {
    target: { agent_id: agentId, source_id: source.sourceId, harness_type: source.harnessType },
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
    mode: body.mode,
    skills: [{ name, content_sha256: candidate }],
    base_hashes: baseHashes,
    verification_sha256: (body.verification as VerificationProof).proof_sha256,
    rollout_stage: rolloutStage,
  });
  const skillsRoot = skillsDir(deps.paths.root, source.projectId, agentId);
  const targetDir = path.join(skillsRoot, name);

  return withLocks([lockKey(source.projectId, agentId, name)], async () => {
    // 3. The same request_id answers the same way, and only for the same payload.
    const epoch = deps.store.getSkillEpoch(source.sourceId, agentId);
    const receipt = deps.store.getSkillPushReceipt(source.sourceId, agentId, requestId, epoch);
    if (receipt !== null) {
      if (receipt.payloadSha256 !== intent) {
        throw new RsiError("request_id_conflict", "This request_id carried another payload.", {
          phase,
        });
      }
      return { ...receipt.response, already_applied: true };
    }

    // 4. The disk is still what the sender based its work on.
    const top = await lstatOrNull(targetDir);
    if (top !== null && !top.isDirectory()) {
      throw new RsiError("target_write_denied", "The Skill's location is not a directory.", {
        phase,
        details: { name },
      });
    }
    const installed = await readInstalledSkillBundle(skillsRoot, name, phase);
    const currentHash = installed === null ? "absent" : installed.bundle.content_sha256;
    const bundleHashes = { [name]: candidate };
    if (currentHash === candidate) {
      // The disk already holds these exact bytes (a crash before the receipt, or a replay).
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
        details: { name, expected_base: baseHashes[name]!, actual: currentHash },
      });
    }
    const diffs = [diffSkillFiles(name, installed?.files ?? [], decoded.files)];
    if (body.dry_run === true) {
      return {
        applied: [name],
        skipped: [],
        conflicts: [],
        diffs,
        bundle_hashes: bundleHashes,
        trust_state: TRUST_STATE,
      };
    }

    // 5. Stage, move the old one to the backup, move the new one in; any failure puts it back.
    const backupId = `bak_${randomBytes(12).toString("hex")}`;
    const stagingRoot = path.join(skillsRoot, STAGING, backupId);
    const stagingDir = path.join(stagingRoot, name);
    const backupDirRel = path.posix.join(BACKUPS, backupId, name);
    const backupDir = path.join(skillsRoot, ...backupDirRel.split("/"));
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
      if (existedBefore) {
        await mkdir(path.dirname(backupDir), { recursive: true });
        await rename(targetDir, backupDir);
        movedToBackup = true;
      }
      await mkdir(skillsRoot, { recursive: true });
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
      const at = deps.now().toISOString();
      deps.store.recordSkillPush(
        {
          backupId,
          sourceId: source.sourceId,
          projectId: source.projectId,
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
          sourceId: source.sourceId,
          agentId,
          requestId,
          epoch,
          payloadSha256: intent,
          response,
          createdAt: at,
        },
      );
    } catch (error) {
      if (movedIn) {
        // Only the ledger failed: take the new bytes back out so the disk matches it.
        await rename(targetDir, stagingDir).catch(() => undefined);
      }
      if (movedToBackup) await rename(backupDir, targetDir).catch(() => undefined);
      await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    // Cleanup runs outside the rollback catch: once the ledger committed, never undo the swap.
    await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
    return response;
  });
}

// ---------------------------------------------------------------------------
// skills.rollback
// ---------------------------------------------------------------------------

export async function rollbackNativeSkills(
  deps: NativeSkillsDeps,
  source: RsiSourceRow,
  body: Obj,
): Promise<SkillsRollbackResponse> {
  const phase = "rollback" as const;
  requireCapability(source.capabilities.skills.rollback, phase, "skills.rollback");
  const backupId = requireText(body, "backup_id", phase);
  const expected = requireStringMap(body, "expected_current_hashes", phase);
  const wanted = body.names;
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
  const requestedAgent = await resolveAgentId(deps, source, body.agent_id, phase);

  const notFound = () =>
    new RsiError("backup_not_found", "This source has no such backup.", { phase });
  const backup = deps.store.getSkillBackup(backupId);
  if (
    backup === null ||
    backup.sourceId !== source.sourceId ||
    (requestedAgent !== null && backup.agentId !== requestedAgent)
  ) {
    throw notFound();
  }
  const agentId = backup.agentId;
  const entries: RsiSkillBackupEntry[] =
    wanted === undefined
      ? backup.manifest
      : (wanted as string[]).map((name) => {
          const entry = backup.manifest.find((e) => e.name === name);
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
  const skillsRoot = skillsDir(deps.paths.root, source.projectId, agentId);

  return withLocks(
    entries.map((entry) => lockKey(source.projectId, agentId, entry.name)),
    async () => {
      const current: Record<string, string> = {};
      for (const entry of entries) {
        current[entry.name] = await currentHashOf(skillsRoot, entry.name, phase);
      }
      const answer = (alreadyRestored: boolean): SkillsRollbackResponse => ({
        restored: entries.filter((e) => e.existedBefore).map((e) => e.name),
        removed: entries.filter((e) => !e.existedBefore).map((e) => e.name),
        current_hashes: current,
        trust_state: TRUST_STATE,
        ...(alreadyRestored ? { already_restored: true } : {}),
      });

      // A replay: a rollback ran, and the disk is what it left.
      const latest: RsiSkillBackupRow | null = deps.store.getSkillBackup(backupId);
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

      const backupDirOf = (entry: RsiSkillBackupEntry) =>
        path.join(skillsRoot, ...entry.backupDirRel.split("/"));
      for (const entry of entries) {
        if (entry.existedBefore && (await lstatOrNull(backupDirOf(entry))) === null) {
          throw new RsiError("rollback_failed", "The backup of this Skill is gone.", {
            phase,
            details: { name: entry.name },
          });
        }
      }
      const parkingRoot = path.join(skillsRoot, STAGING, `rb-${backupId}`);
      const parkedOf = (entry: RsiSkillBackupEntry) => path.join(parkingRoot, entry.name);
      /** Put one Skill back the way it was before the swap; false when any step failed. */
      const undoSwap = async (
        entry: RsiSkillBackupEntry,
        hadCurrent: boolean,
      ): Promise<boolean> => {
        const targetDir = path.join(skillsRoot, entry.name);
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

      // Park every current version, then move the backup in. The ledger write comes before any
      // deletion; a failure we can catch before it puts the disk back, so a retry starts from the
      // state the client sent. A process kill between the swap and the ledger is not covered here
      // — that needs a durable intent record and startup reconciliation.
      const applied: Array<{ entry: RsiSkillBackupEntry; hadCurrent: boolean }> = [];
      const at = deps.now().toISOString();
      let restoreFailed = false; // this entry's own parked copy could not be put back
      try {
        for (const entry of entries) {
          const targetDir = path.join(skillsRoot, entry.name);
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
        deps.store.recordSkillRollback(backupId, source.sourceId, agentId, at);
      } catch (error) {
        let restored = !restoreFailed;
        for (const { entry, hadCurrent } of applied.reverse()) {
          if (!(await undoSwap(entry, hadCurrent))) restored = false;
        }
        if (restored) {
          await rm(parkingRoot, { recursive: true, force: true }).catch(() => undefined);
        } else {
          // Keep the parked copies: they may be the only remaining copy of what the swap moved.
          console.error(
            `[rsi] rollback ${backupId} failed and could not be fully compensated; kept ${parkingRoot}`,
          );
        }
        throw error;
      }
      await rm(parkingRoot, { recursive: true, force: true }).catch(() => undefined);
      await rmdir(path.join(skillsRoot, BACKUPS, backupId)).catch(() => undefined);
      return answer(false);
    },
  );
}
