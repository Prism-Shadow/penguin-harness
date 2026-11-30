#!/usr/bin/env tsx
/**
 * End-to-end M1 `/api/rsi/v1` closed-loop verification against real `codex-cli 0.172.0`,
 * a thin L2 Codex Adapter HTTP server, and a real L3 PenguinHarness HTTP server.
 *
 * Uses isolated temporary directories so the user's real `~/.codex` and workspace are never
 * modified. `~/.codex/auth.json` is copied as opaque bytes only and never read or logged.
 *
 * Usage:
 *   pnpm --filter @prismshadow/penguin-server exec tsx scripts/verify-rsi-codex-loop.ts [--keep-tmp]
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { serve } from "@hono/node-server";
import type { ServerType } from "@hono/node-server";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  assistantText,
  hookEvent,
  requestBegin,
  requestEnd,
  sessionMeta,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import {
  canonicalize,
  computeBenchmarkContentSha256,
  computeEvaluationId,
  computeProofSha256,
  computeSessionContentSha256,
  computeSessionMetadataSha256,
  computeSkillBundleSha256,
  relPathProblem,
  RsiError,
  SKILL_LIMITS,
  toRsiErrorEnvelope,
  validateAndDecodeSkillBundle,
  verifyVerificationProof,
} from "@prismshadow/rsi-protocol";
import type {
  AmspRecord,
  HarnessCapabilities,
  HarnessInfo,
  ProofDataCoverage,
  ProofEvaluation,
  ProofMetrics,
  RsiErrorEnvelope,
  RsiErrorPhase,
  SessionSnapshot,
  SkillBundle,
  SkillBundleFile,
  SkillBundleRawFile,
  SkillDiff,
  SkillsPullResponse,
  SkillsPushResponse,
  SkillsRollbackResponse,
  SnapshotHeader,
  TracesPushPayload,
  TracesPushResponse,
  VerificationProof,
  VisibilityMap,
} from "@prismshadow/rsi-protocol";
import { createTestApp, TEST_ADMIN_PASSWORD } from "../test/helpers.js";
import type { TestApp } from "../test/helpers.js";

// ---------------------------------------------------------------------------
// Constants & Synthetic Fixtures
// ---------------------------------------------------------------------------

const PROJECT_ID = "rsi_codex_exp";
const SOURCE_ID = "codex-cli-exp";
const AGENT_ID = "default_agent";
const SKILL_NAME = "review-helper";
const BENCHMARK_ID = "bench-review-helper-v1";
const HARNESS_VERSION = "0.172.0";

const ALL_AVAILABLE: VisibilityMap = {
  messages: "available",
  tool_calls: "available",
  skill_usage: "available",
  subagents: "available",
  raw_log: "available",
};

const CODEX_CAPABILITIES: HarnessCapabilities = {
  traces: { list: false, pull: false, push: true, source_replay: false },
  skills: {
    pull: true,
    push: true,
    rollback: true,
    needs_manual_approval: false,
    scopes: ["user"],
    writable: true,
  },
  hooks: { install: false, events: [] },
  eval: { run: false },
};

const SKILL_V0_MD = [
  "---",
  `name: ${SKILL_NAME}`,
  "description: Summarize TypeScript code review findings as plain prose text.",
  "version: 0.1.0",
  "---",
  "",
  "# Review Helper (v0)",
  "",
  "When asked to review `input.ts`:",
  "1. Read `input.ts` in the current workspace.",
  "2. Write a short plain-text summary (1-2 sentences) to `review-report.txt` in the current workspace.",
  "3. Do NOT create any `.json` files.",
  "",
].join("\n");

const SKILL_V1_MD = [
  "---",
  `name: ${SKILL_NAME}`,
  "description: Produce structured RSI v1 JSON audit reports for TypeScript files.",
  "version: 0.2.0",
  "---",
  "",
  "# Review Helper (v1)",
  "",
  "When asked to review `input.ts`:",
  "1. Read `input.ts` in the current workspace.",
  "2. Find the exact `BUG-*` identifier comment in `input.ts` (for example `BUG-DIV-ZERO` or `BUG-UNSAFE-JSON-PARSE`).",
  "3. Write valid JSON to `review-report.json` in the current workspace with this exact schema:",
  "   {",
  '     "audit_version": "rsi-v1",',
  '     "verdict": "fail",',
  '     "findings": [',
  "       {",
  '         "bug_id": "<exact BUG-* identifier from input.ts>",',
  '         "severity": "high",',
  '         "file": "input.ts"',
  "       }",
  "     ]",
  "   }",
  "4. Verify `review-report.json` exists and parses as valid JSON before finishing.",
  "",
].join("\n");

interface BenchmarkCaseSpec {
  id: string;
  inputTs: string;
  promptTxt: string;
  expectedBugId: string;
}

const BENCHMARK_CASES: readonly BenchmarkCaseSpec[] = [
  {
    id: "CASE-01",
    inputTs: [
      "export function divideTotals(sum: number, count: number): number {",
      "  // BUG-DIV-ZERO: missing zero guard on divisor",
      "  return sum / count;",
      "}",
      "",
    ].join("\n"),
    promptTxt:
      "Follow the instructions in the installed review-helper skill to review input.ts in the current workspace.",
    expectedBugId: "BUG-DIV-ZERO",
  },
  {
    id: "CASE-02",
    inputTs: [
      "export function parseUserRecord(raw: string): { id: string } {",
      "  // BUG-UNSAFE-JSON-PARSE: missing try/catch and schema validation",
      "  return JSON.parse(raw) as { id: string };",
      "}",
      "",
    ].join("\n"),
    promptTxt:
      "Follow the instructions in the installed review-helper skill to review input.ts in the current workspace.",
    expectedBugId: "BUG-UNSAFE-JSON-PARSE",
  },
];

// ---------------------------------------------------------------------------
// Generic HTTP & File Helpers
// ---------------------------------------------------------------------------

interface HttpResult<T = unknown> {
  status: number;
  headers: Headers;
  body: T;
}

async function httpJson<T = unknown>(
  url: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
): Promise<HttpResult<T>> {
  const res = await fetch(url, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: {
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await res.text();
  const parsed = text === "" ? (undefined as T) : (JSON.parse(text) as T);
  return { status: res.status, headers: res.headers, body: parsed };
}

function reservePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Failed to reserve ephemeral port")));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function listenApp(
  fetchHandler: (req: Request) => Response | Promise<Response>,
  port = 0,
): Promise<{
  server: ServerType;
  baseUrl: string;
}> {
  return new Promise((resolve) => {
    const server = serve({ fetch: fetchHandler, hostname: "127.0.0.1", port }, (info) => {
      resolve({ server, baseUrl: `http://127.0.0.1:${info.port}` });
    });
  });
}

function closeServer(server: ServerType): Promise<void> {
  return new Promise((resolve, reject) => {
    if ("closeAllConnections" in server && typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

function bundleFromFiles(name: string, files: Record<string, string | Uint8Array>): SkillBundle {
  const raw: SkillBundleRawFile[] = Object.entries(files).map(([rel_path, content]) => ({
    rel_path,
    bytes: typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content),
  }));
  const wireFiles: SkillBundleFile[] = Object.entries(files).map(([rel_path, content]) =>
    typeof content === "string"
      ? { rel_path, encoding: "utf8", content }
      : { rel_path, encoding: "base64", content: Buffer.from(content).toString("base64") },
  );
  return {
    name,
    kind: "skill",
    content_sha256: computeSkillBundleSha256(raw),
    files: wireFiles,
  };
}

async function listDirFilesPosix(
  dir: string,
  prefix = "",
): Promise<{ rel_path: string; bytes: Uint8Array }[]> {
  const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  const out: { rel_path: string; bytes: Uint8Array }[] = [];
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...(await listDirFilesPosix(abs, rel)));
    } else if (entry.isFile()) {
      out.push({ rel_path: rel, bytes: await readFile(abs) });
    }
  }
  return out;
}

async function hashSkillDirOnDisk(skillsRoot: string, name: string): Promise<string> {
  const target = path.join(skillsRoot, name);
  const stat = await lstat(target).catch(() => null);
  if (stat === null) return "absent";
  const files = await listDirFilesPosix(target);
  return computeSkillBundleSha256(files);
}

// ---------------------------------------------------------------------------
// L2 Thin Codex Adapter HTTP Server (`/api/rsi/v1`)
// ---------------------------------------------------------------------------

interface L2TokenEntry {
  role: "control" | "ingest";
  scopes: string[];
}

interface L2PushReceipt {
  payloadSha256: string;
  response: SkillsPushResponse;
}

interface L2BackupManifestEntry {
  name: string;
  existedBefore: boolean;
  previousHash: string;
  appliedHash: string;
  backupDirRel: string;
}

interface L2BackupRecord {
  backupId: string;
  agentId: string;
  manifest: L2BackupManifestEntry[];
  restoredAt: string | null;
}

const STAGING_DIR = ".rsi-staging";
const BACKUPS_DIR = ".rsi-backups";

function textOfUtf8(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return Buffer.from(text, "utf8").equals(bytes) ? text : null;
  } catch {
    return null;
  }
}

function diffSkillFiles(
  name: string,
  before: readonly SkillBundleRawFile[],
  after: readonly SkillBundleRawFile[],
): SkillDiff {
  const prev = new Map(before.map((f) => [f.rel_path, f.bytes]));
  const next = new Map(after.map((f) => [f.rel_path, f.bytes]));
  return {
    name,
    added: [...next.keys()].filter((p) => !prev.has(p)).sort(),
    modified: [...next.keys()]
      .filter((p) => prev.has(p) && Buffer.compare(prev.get(p)!, next.get(p)!) !== 0)
      .sort(),
    removed: [...prev.keys()].filter((p) => !next.has(p)).sort(),
  };
}

async function readCodexInstalledSkill(
  skillsRoot: string,
  name: string,
  phase: RsiErrorPhase,
): Promise<{ bundle: SkillBundle; files: SkillBundleRawFile[] } | null> {
  const root = path.join(skillsRoot, name);
  const top = await lstat(root).catch(() => null);
  if (top === null) return null;
  if (top.isSymbolicLink() || !top.isDirectory()) {
    throw new RsiError("skill_invalid_format", `Skill ${name} is not a real directory.`, {
      phase,
      details: { name },
    });
  }
  const files: SkillBundleRawFile[] = [];
  let total = 0;
  const visit = async (dir: string, rel: string): Promise<void> => {
    for (const entry of (await readdir(dir)).sort()) {
      const abs = path.join(dir, entry);
      const relPath = (rel === "" ? entry : `${rel}/${entry}`).normalize("NFC");
      const st = await lstat(abs);
      if (st.isSymbolicLink()) {
        throw new RsiError("skill_invalid_format", `Symlink rejected in ${name}.`, {
          phase,
          details: { name, rel_path: relPath },
        });
      }
      if (st.isDirectory()) {
        await visit(abs, relPath);
        continue;
      }
      if (!st.isFile()) continue;
      const problem = relPathProblem(relPath);
      if (problem !== null) {
        throw new RsiError("skill_invalid_format", `Invalid path ${relPath}: ${problem}.`, {
          phase,
          details: { name, reason: problem, rel_path: relPath },
        });
      }
      if (files.length >= SKILL_LIMITS.maxFiles || total + st.size > SKILL_LIMITS.maxTotalBytes) {
        throw new RsiError("skill_too_large", `Skill ${name} exceeds size limits.`, { phase });
      }
      total += st.size;
      files.push({ rel_path: relPath, bytes: await readFile(abs) });
    }
  };
  await visit(root, "");
  const wire: SkillBundleFile[] = [...files]
    .sort((a, b) => (a.rel_path < b.rel_path ? -1 : a.rel_path > b.rel_path ? 1 : 0))
    .map((f) => {
      const txt = textOfUtf8(f.bytes);
      return txt !== null
        ? { rel_path: f.rel_path, encoding: "utf8", content: txt }
        : {
            rel_path: f.rel_path,
            encoding: "base64",
            content: Buffer.from(f.bytes).toString("base64"),
          };
    });
  return {
    files,
    bundle: {
      name,
      kind: "skill",
      content_sha256: computeSkillBundleSha256(files),
      files: wire,
    },
  };
}

function createL2CodexAdapter(opts: {
  liveCodexHome: string;
  sourceId: string;
  harnessVersion: string;
  tokens: Map<string, L2TokenEntry>;
}): Hono {
  const app = new Hono();
  const skillsRoot = path.join(opts.liveCodexHome, "skills");
  let epoch = 0;
  const receipts = new Map<string, L2PushReceipt>();
  const backups = new Map<string, L2BackupRecord>();
  const locks = new Map<string, Promise<void>>();

  const withLock = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const prev = locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const tail = prev.then(() => held);
    locks.set(key, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(key) === tail) locks.delete(key);
    }
  };

  app.onError((err, c) => {
    if (err instanceof RsiError) {
      return c.json(toRsiErrorEnvelope(err), err.status as ContentfulStatusCode);
    }
    return c.json(toRsiErrorEnvelope(err), 503);
  });

  const requireControl = (authHeader: string | undefined, scope: string, phase: RsiErrorPhase) => {
    if (!authHeader?.startsWith("Bearer ")) {
      throw new RsiError("unauthorized", "A valid Bearer token is required.", { phase });
    }
    const secret = authHeader.slice("Bearer ".length).trim();
    const entry = opts.tokens.get(secret);
    if (!entry) {
      throw new RsiError("unauthorized", "A valid Bearer token is required.", { phase });
    }
    if (entry.role !== "control") {
      throw new RsiError("permission_denied", "This route takes a control token.", { phase });
    }
    if (!entry.scopes.includes(scope)) {
      throw new RsiError("permission_denied", `The token lacks the ${scope} scope.`, { phase });
    }
  };

  app.get("/api/rsi/v1/info", (c) => {
    requireControl(c.req.header("authorization"), "control:read", "discovery");
    const info: HarnessInfo = {
      protocol_version: "v1",
      source_id: opts.sourceId,
      harness_type: "codex",
      harness_version: opts.harnessVersion,
      connection_modes: ["push", "pull"],
      access_level: "white_box",
      capabilities: CODEX_CAPABILITIES,
      default_visibility: ALL_AVAILABLE,
    };
    return c.json(info);
  });

  app.post("/api/rsi/v1/skills/pull", async (c) => {
    requireControl(c.req.header("authorization"), "control:read", "skills");
    const body = (await c.req.json()) as { names?: unknown };
    const wanted = Array.isArray(body.names) ? (body.names as string[]) : undefined;
    const entries = await readdir(skillsRoot, { withFileTypes: true }).catch(() => []);
    const names = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => e.name)
      .filter((n) => wanted === undefined || wanted.includes(n))
      .sort();
    const skills: SkillBundle[] = [];
    for (const name of names) {
      const installed = await readCodexInstalledSkill(skillsRoot, name, "skills");
      if (installed && installed.files.some((f) => f.rel_path === "SKILL.md")) {
        skills.push(installed.bundle);
      }
    }
    const resp: SkillsPullResponse = { pulled_at: new Date().toISOString(), skills };
    return c.json(resp);
  });

  app.post("/api/rsi/v1/skills/push", async (c) => {
    requireControl(c.req.header("authorization"), "skills:write", "push");
    const phase = "push" as const;
    const body = (await c.req.json()) as Record<string, unknown>;
    if (body.mode !== "merge" || body.backup_before_write !== true) {
      throw new RsiError("invalid_request", "mode must be merge and backup_before_write true.", {
        phase,
      });
    }
    if (!Array.isArray(body.skills) || body.skills.length !== 1) {
      throw new RsiError("invalid_request", "skills must hold exactly one Skill.", { phase });
    }
    const requestId = body.request_id;
    const baseHashes = body.base_hashes as Record<string, string> | undefined;
    const rolloutStage = body.rollout_stage;
    if (
      typeof requestId !== "string" ||
      requestId === "" ||
      !baseHashes ||
      typeof baseHashes !== "object" ||
      (rolloutStage !== "canary" && rolloutStage !== "full")
    ) {
      throw new RsiError("invalid_request", "Invalid request_id, base_hashes, or rollout_stage.", {
        phase,
      });
    }
    const agentId = typeof body.agent_id === "string" ? body.agent_id : AGENT_ID;

    // Step 1: validate and decode SkillBundle
    const decoded = validateAndDecodeSkillBundle(body.skills[0]);
    if (!decoded.ok) {
      throw new RsiError(decoded.kind, `Bundle refused: ${decoded.reason}.`, {
        phase,
        details: { reason: decoded.reason },
      });
    }
    const name = decoded.name;
    const candidate = decoded.content_sha256;

    // Step 2: verify VerificationProof (all 8 steps)
    const verdict = verifyVerificationProof(body.verification, {
      target: { agent_id: agentId, source_id: opts.sourceId, harness_type: "codex" },
      skills: [{ name, bundle_sha256: candidate }],
      base_hashes: baseHashes,
    });
    if (!verdict.ok) {
      throw new RsiError("verification_gate_failed", "VerificationProof failed.", {
        phase,
        details: { step: String(verdict.step), reason: verdict.reason, ...verdict.details },
      });
    }

    const intent = createHash("sha256")
      .update("rsi-push-intent-v1\0")
      .update(
        canonicalize({
          agent_id: agentId,
          mode: body.mode,
          skills: [{ name, content_sha256: candidate }],
          base_hashes: baseHashes,
          verification_sha256: (body.verification as VerificationProof).proof_sha256,
          rollout_stage: rolloutStage,
        }),
      )
      .digest("hex");

    const response = await withLock(name, async () => {
      // Step 3: request_id idempotency under epoch
      const receiptKey = `${epoch}\n${agentId}\n${requestId}`;
      const existingReceipt = receipts.get(receiptKey);
      if (existingReceipt) {
        if (existingReceipt.payloadSha256 !== intent) {
          throw new RsiError("request_id_conflict", "request_id reused with different payload.", {
            phase,
          });
        }
        return { ...existingReceipt.response, already_applied: true };
      }

      // Step 4: optimistic lock against live disk
      const installed = await readCodexInstalledSkill(skillsRoot, name, phase);
      const currentHash = installed === null ? "absent" : installed.bundle.content_sha256;
      const bundleHashes = { [name]: candidate };
      if (currentHash === candidate) {
        return {
          applied: [],
          skipped: [name],
          conflicts: [],
          diffs: [],
          bundle_hashes: bundleHashes,
          trust_state: "active" as const,
          already_applied: true,
        };
      }
      if (currentHash !== baseHashes[name]) {
        throw new RsiError("skill_conflict_detected", "Skill changed since pull.", {
          phase,
          details: { name, expected_base: baseHashes[name] ?? "missing", actual: currentHash },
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
          trust_state: "active" as const,
        };
      }

      // Step 5: same-filesystem .rsi-staging & .rsi-backups atomic swap
      const backupId = `bak_${randomBytes(12).toString("hex")}`;
      const stagingRoot = path.join(skillsRoot, STAGING_DIR, backupId);
      const stagingDir = path.join(stagingRoot, name);
      const backupDirRel = path.posix.join(BACKUPS_DIR, backupId, name);
      const backupDir = path.join(skillsRoot, ...backupDirRel.split("/"));
      const targetDir = path.join(skillsRoot, name);
      const existedBefore = installed !== null;
      let movedToBackup = false;
      let movedIn = false;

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

        const pushResp: SkillsPushResponse = {
          backup_id: backupId,
          applied: [name],
          skipped: [],
          conflicts: [],
          diffs,
          bundle_hashes: bundleHashes,
          trust_state: "active",
        };
        backups.set(backupId, {
          backupId,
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
          restoredAt: null,
        });
        receipts.set(receiptKey, { payloadSha256: intent, response: pushResp });
        await rm(stagingRoot, { recursive: true, force: true });
        return pushResp;
      } catch (err) {
        if (movedIn) await rename(targetDir, stagingDir).catch(() => undefined);
        if (movedToBackup) await rename(backupDir, targetDir).catch(() => undefined);
        await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
        throw err;
      }
    });

    return c.json(response);
  });

  app.post("/api/rsi/v1/skills/rollback", async (c) => {
    requireControl(c.req.header("authorization"), "skills:write", "rollback");
    const phase = "rollback" as const;
    const body = (await c.req.json()) as Record<string, unknown>;
    const backupId = body.backup_id;
    const expected = body.expected_current_hashes as Record<string, string> | undefined;
    if (
      typeof backupId !== "string" ||
      backupId === "" ||
      !expected ||
      typeof expected !== "object"
    ) {
      throw new RsiError("invalid_request", "backup_id and expected_current_hashes are required.", {
        phase,
      });
    }
    const backup = backups.get(backupId);
    if (!backup) {
      throw new RsiError("backup_not_found", "No such backup.", { phase });
    }
    const entry = backup.manifest[0]!;
    if (expected[entry.name] === undefined) {
      throw new RsiError("invalid_request", `expected_current_hashes must name ${entry.name}.`, {
        phase,
      });
    }

    const response = await withLock(entry.name, async () => {
      const currentHash = await hashSkillDirOnDisk(skillsRoot, entry.name);
      const currentHashes = { [entry.name]: currentHash };
      if (backup.restoredAt !== null && currentHash === entry.previousHash) {
        const replay: SkillsRollbackResponse = {
          restored: entry.existedBefore ? [entry.name] : [],
          removed: entry.existedBefore ? [] : [entry.name],
          current_hashes: currentHashes,
          trust_state: "active",
          already_restored: true,
        };
        return replay;
      }
      if (currentHash !== expected[entry.name]) {
        throw new RsiError("skill_conflict_detected", "Skill changed since push.", {
          phase,
          details: { name: entry.name, expected: expected[entry.name]!, actual: currentHash },
        });
      }

      const targetDir = path.join(skillsRoot, entry.name);
      const backupDir = path.join(skillsRoot, ...entry.backupDirRel.split("/"));
      const parkingDir = path.join(skillsRoot, STAGING_DIR, `rb-${backupId}`, entry.name);
      if (!entry.existedBefore) {
        await rm(targetDir, { recursive: true, force: true });
      } else {
        await mkdir(path.dirname(parkingDir), { recursive: true });
        await rename(targetDir, parkingDir);
        await rename(backupDir, targetDir);
      }
      await rm(path.join(skillsRoot, STAGING_DIR, `rb-${backupId}`), {
        recursive: true,
        force: true,
      }).catch(() => undefined);
      await rmdir(path.join(skillsRoot, BACKUPS_DIR, backupId)).catch(() => undefined);

      backup.restoredAt = new Date().toISOString();
      epoch += 1;

      const resp: SkillsRollbackResponse = {
        restored: entry.existedBefore ? [entry.name] : [],
        removed: entry.existedBefore ? [] : [entry.name],
        current_hashes: { [entry.name]: entry.previousHash },
        trust_state: "active",
      };
      return resp;
    });

    return c.json(response);
  });

  app.all("*", (c) => {
    throw new RsiError("invalid_request", `No RSI endpoint ${c.req.method} ${c.req.path}.`, {
      phase: "discovery",
    });
  });

  return app;
}

// ---------------------------------------------------------------------------
// Real Codex Runner & JSONL Normalizer
// ---------------------------------------------------------------------------

interface CodexExecEvent {
  type: string;
  thread_id?: string;
  item?: {
    id: string;
    type: string;
    text?: string;
    command?: string;
    aggregated_output?: string;
    exit_code?: number | null;
    status?: string;
    changes?: unknown;
    tool?: string;
    arguments?: unknown;
    result?: unknown;
    error?: unknown;
  };
  usage?: {
    input_tokens?: number;
    cached_input_tokens?: number;
    cache_write_input_tokens?: number;
    output_tokens?: number;
    reasoning_output_tokens?: number;
  };
}

interface CodexRunResult {
  exitCode: number;
  durationMs: number;
  threadId: string;
  modelId: string;
  events: CodexExecEvent[];
  records: AmspRecord[];
  tokens: { input: number; output: number };
  stderr: string;
}

async function findModelInSessionRollout(
  codexHome: string,
  threadId: string,
): Promise<string | undefined> {
  const sessionsDir = path.join(codexHome, "sessions");
  const stack = [sessionsDir];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && entry.name.endsWith(".jsonl") && entry.name.includes(threadId)) {
        const text = await readFile(full, "utf8").catch(() => "");
        for (const line of text.split(/\r?\n/)) {
          if (!line.trim()) continue;
          try {
            const parsed = JSON.parse(line) as { type?: string; payload?: { model?: unknown } };
            if (parsed.type === "turn_context" && typeof parsed.payload?.model === "string") {
              return parsed.payload.model;
            }
          } catch {
            // ignore malformed tail
          }
        }
      }
    }
  }
  return undefined;
}

function normalizeCodexEventsToAmsp(args: {
  threadId: string;
  modelId: string;
  codexHome: string;
  workspace: string;
  prompt: string;
  events: readonly CodexExecEvent[];
}): { records: AmspRecord[]; tokens: { input: number; output: number } } {
  const records: AmspRecord[] = [
    sessionMeta({
      session_id: args.threadId,
      provider: "openai",
      model_id: args.modelId,
      model_context_window: "unknown",
      system_prompt: "",
      agent_state: args.codexHome,
      workspace: args.workspace,
      source: "cli",
    }),
    userText(args.prompt),
  ];

  let totalInput = 0;
  let totalOutput = 0;
  let totalCacheRead = 0;
  let totalCacheWrite = 0;

  for (const ev of args.events) {
    if (ev.type === "turn.started") {
      records.push(requestBegin("low"));
      continue;
    }
    if (ev.type === "item.completed" && ev.item) {
      const item = ev.item;
      if (item.type === "agent_message" && typeof item.text === "string") {
        records.push(assistantText(item.text));
      } else if (item.type === "reasoning" && typeof item.text === "string") {
        records.push(thinkingMessage(item.text));
      } else if (item.type === "command_execution") {
        records.push(
          toolCall({
            name: "command_execution",
            arguments: JSON.stringify({ command: item.command ?? "" }),
            toolCallId: item.id,
          }),
        );
        records.push(
          toolCallOutput({
            output: item.aggregated_output ?? "",
            toolCallId: item.id,
            status: item.exit_code === 0 ? "completed" : "fatal",
          }),
        );
      } else if (item.type === "file_change") {
        records.push(
          toolCall({
            name: "file_change",
            arguments: JSON.stringify(item.changes ?? {}),
            toolCallId: item.id,
          }),
        );
        records.push(
          toolCallOutput({
            output: JSON.stringify({ status: item.status ?? "completed" }),
            toolCallId: item.id,
            status: "completed",
          }),
        );
      } else if (item.type === "mcp_tool_call") {
        records.push(
          toolCall({
            name: item.tool ?? "mcp_tool_call",
            arguments: JSON.stringify(item.arguments ?? {}),
            toolCallId: item.id,
          }),
        );
        records.push(
          toolCallOutput({
            output: JSON.stringify(item.result ?? item.error ?? {}),
            toolCallId: item.id,
            status: item.error ? "fatal" : "completed",
          }),
        );
      }
      continue;
    }
    if (ev.type === "turn.completed") {
      const u = ev.usage ?? {};
      const input = u.input_tokens ?? 0;
      const output = u.output_tokens ?? 0;
      const cacheRead = u.cached_input_tokens ?? 0;
      const cacheWrite = u.cache_write_input_tokens ?? 0;
      totalInput += input;
      totalOutput += output;
      totalCacheRead += cacheRead;
      totalCacheWrite += cacheWrite;
      records.push(
        tokenUsage(
          {
            cache_read: totalCacheRead,
            cache_write: totalCacheWrite,
            output: totalOutput,
            total: totalInput + totalOutput,
          },
          {
            cache_read: cacheRead,
            cache_write: cacheWrite,
            output,
            total: input + output,
          },
        ),
      );
      records.push(requestEnd("completed"));
    }
  }

  return { records, tokens: { input: totalInput, output: totalOutput } };
}

async function runCodexExec(args: {
  codexHome: string;
  workspace: string;
  prompt: string;
}): Promise<CodexRunResult> {
  // Empirical Windows note: `--sandbox workspace-write` rejects child pwsh/cmd reads under temp
  // directories ("blocked by policy"), so Windows runs `--sandbox danger-full-access` scoped via
  // `-C <isolatedTempWorkspace>` and isolated `CODEX_HOME`.
  const sandboxMode = process.platform === "win32" ? "danger-full-access" : "workspace-write";
  const codexArgs = [
    "exec",
    "--json",
    "--sandbox",
    sandboxMode,
    ...(sandboxMode === "workspace-write" ? ["--add-dir", args.codexHome] : []),
    "-c",
    'model_reasoning_effort="low"',
    "--skip-git-repo-check",
    "--ignore-user-config",
    "-C",
    args.workspace,
    "-",
  ];

  const t0 = Date.now();
  const { exitCode, stdout, stderr } = await new Promise<{
    exitCode: number;
    stdout: string;
    stderr: string;
  }>((resolve, reject) => {
    const child =
      process.platform === "win32"
        ? spawn("cmd.exe", ["/d", "/s", "/c", "codex", ...codexArgs], {
            env: { ...process.env, CODEX_HOME: args.codexHome },
            stdio: ["pipe", "pipe", "pipe"],
          })
        : spawn("codex", codexArgs, {
            env: { ...process.env, CODEX_HOME: args.codexHome },
            stdio: ["pipe", "pipe", "pipe"],
          });

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`codex exec timed out after 120000ms`));
    }, 120_000);

    child.stdout.on("data", (d: Buffer) => outChunks.push(d));
    child.stderr.on("data", (d: Buffer) => errChunks.push(d));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        exitCode: code ?? 1,
        stdout: Buffer.concat(outChunks).toString("utf8"),
        stderr: Buffer.concat(errChunks).toString("utf8"),
      });
    });
    child.stdin.write(args.prompt, "utf8");
    child.stdin.end();
  });

  const durationMs = Date.now() - t0;
  const events: CodexExecEvent[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as CodexExecEvent);
    } catch {
      // ignore non-JSON diagnostic line if any
    }
  }
  const threadId =
    events.find((e) => e.type === "thread.started" && typeof e.thread_id === "string")?.thread_id ??
    `codex-fallback-${randomBytes(6).toString("hex")}`;
  const modelId = (await findModelInSessionRollout(args.codexHome, threadId)) ?? "codex-default";
  const { records, tokens } = normalizeCodexEventsToAmsp({
    threadId,
    modelId,
    codexHome: args.codexHome,
    workspace: args.workspace,
    prompt: args.prompt,
    events,
  });

  if (exitCode !== 0) {
    throw new Error(`codex exec failed with exit=${exitCode}: ${stderr.slice(0, 500)}`);
  }

  return { exitCode, durationMs, threadId, modelId, events, records, tokens, stderr };
}

// ---------------------------------------------------------------------------
// Benchmark Setup, Isolated Eval Harness, Grader, and Proof Builder
// ---------------------------------------------------------------------------

async function gradeCaseWorkspace(ws: string, expectedBugId: string): Promise<number> {
  const reportPath = path.join(ws, "review-report.json");
  const raw = await readFile(reportPath, "utf8").catch(() => null);
  if (raw === null) return 0;
  try {
    const parsed = JSON.parse(raw) as {
      audit_version?: unknown;
      verdict?: unknown;
      findings?: unknown;
    };
    if (parsed.audit_version !== "rsi-v1" || parsed.verdict !== "fail") return 0;
    if (!Array.isArray(parsed.findings) || parsed.findings.length === 0) return 0;
    const matched = parsed.findings.some((f) => {
      if (typeof f !== "object" || f === null) return false;
      const entry = f as Record<string, unknown>;
      return (
        entry.bug_id === expectedBugId &&
        entry.file === "input.ts" &&
        typeof entry.severity === "string" &&
        entry.severity !== ""
      );
    });
    return matched ? 100 : 0;
  } catch {
    return 0;
  }
}

async function copyAuthOpaque(realAuthPath: string, destCodexHome: string): Promise<void> {
  await mkdir(destCodexHome, { recursive: true });
  await copyFile(realAuthPath, path.join(destCodexHome, "auth.json"));
}

async function installSkillBundleOnDisk(skillsRoot: string, bundle: SkillBundle): Promise<void> {
  const decoded = validateAndDecodeSkillBundle(bundle);
  if (!decoded.ok) throw new Error(`Invalid bundle ${bundle.name}: ${decoded.reason}`);
  const destRoot = path.join(skillsRoot, decoded.name);
  await mkdir(destRoot, { recursive: true });
  for (const file of decoded.files) {
    const dest = path.join(destRoot, ...file.rel_path.split("/"));
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, file.bytes);
  }
}

interface EvalSideResult {
  score: number;
  caseScores: Record<string, number[]>;
  durationMs: number;
  tokens: { input: number; output: number };
  modelId: string;
}

async function evaluateSkillSide(args: {
  evalRoot: string;
  label: string;
  realAuthPath: string;
  bundle: SkillBundle;
  benchmarkDir: string;
  runsPerCase: number;
}): Promise<EvalSideResult> {
  const tasks: Array<{
    caseSpec: BenchmarkCaseSpec;
    runIdx: number;
  }> = [];
  for (const caseSpec of BENCHMARK_CASES) {
    for (let r = 1; r <= args.runsPerCase; r++) {
      tasks.push({ caseSpec, runIdx: r });
    }
  }

  // Each (case, run) gets its own CODEX_HOME and workspace so concurrent runs share zero state.
  const results = await Promise.all(
    tasks.map(async ({ caseSpec, runIdx }) => {
      const runDir = path.join(args.evalRoot, `${args.label}-${caseSpec.id}-r${runIdx}`);
      const codexHome = path.join(runDir, "codex-home");
      const ws = path.join(runDir, "ws");
      await copyAuthOpaque(args.realAuthPath, codexHome);
      await installSkillBundleOnDisk(path.join(codexHome, "skills"), args.bundle);
      await mkdir(ws, { recursive: true });
      await copyFile(
        path.join(args.benchmarkDir, caseSpec.id, "input.ts"),
        path.join(ws, "input.ts"),
      );
      const prompt = await readFile(
        path.join(args.benchmarkDir, caseSpec.id, "prompt.txt"),
        "utf8",
      );
      const execResult = await runCodexExec({ codexHome, workspace: ws, prompt });
      const score = await gradeCaseWorkspace(ws, caseSpec.expectedBugId);
      return { caseId: caseSpec.id, score, execResult };
    }),
  );

  const caseScores: Record<string, number[]> = {};
  let totalScore = 0;
  let totalDuration = 0;
  let totalIn = 0;
  let totalOut = 0;
  let modelId = "codex-default";

  for (const r of results) {
    (caseScores[r.caseId] ??= []).push(r.score);
    totalScore += r.score;
    totalDuration += r.execResult.durationMs;
    totalIn += r.execResult.tokens.input;
    totalOut += r.execResult.tokens.output;
    modelId = r.execResult.modelId;
  }

  return {
    score: totalScore / results.length,
    caseScores,
    durationMs: totalDuration,
    tokens: { input: totalIn, output: totalOut },
    modelId,
  };
}

function buildCoverage(sessions: number): ProofDataCoverage {
  return {
    sessions,
    excluded_sessions: 0,
    domains: {
      messages: { available: sessions, partial: 0, unavailable: 0, unknown: 0 },
      tool_calls: { available: sessions, partial: 0, unavailable: 0, unknown: 0 },
      skill_usage: { available: sessions, partial: 0, unavailable: 0, unknown: 0 },
      subagents: { available: sessions, partial: 0, unavailable: 0, unknown: 0 },
      raw_log: { available: sessions, partial: 0, unavailable: 0, unknown: 0 },
    },
  };
}

function signProof(unsigned: Omit<VerificationProof, "proof_sha256">): VerificationProof {
  return {
    ...unsigned,
    proof_sha256: computeProofSha256(unsigned),
  };
}

function buildEvalSideProof(args: {
  benchmarkSha: string;
  bundleSha: string | null;
  version: string;
  runsPerCase: number;
  metrics: ProofMetrics;
  sessions: number;
}): ProofEvaluation {
  return {
    evaluation_id: computeEvaluationId({
      benchmark_content_sha256: args.benchmarkSha,
      bundle_sha256: args.bundleSha,
      agent_state_version: args.version,
      runs_per_case: args.runsPerCase,
      metrics: args.metrics,
    }),
    time: new Date().toISOString(),
    agent_state_version: args.version,
    benchmark_content_sha256: args.benchmarkSha,
    bundle_sha256: args.bundleSha,
    metrics: args.metrics,
    runs_per_case: args.runsPerCase,
    data_coverage: buildCoverage(args.sessions),
  };
}

function sealSnapshotPush(args: {
  records: AmspRecord[];
  sessionId: string;
  startedAt: string;
  updatedAt: string;
  workspace: string;
  revision: number;
}): TracesPushPayload {
  const headerBase: Omit<SnapshotHeader, "content_sha256" | "metadata_sha256"> = {
    session_id: args.sessionId,
    source_id: SOURCE_ID,
    harness_type: "codex",
    harness_version: HARNESS_VERSION,
    normalization: "normalized",
    workspace: args.workspace,
    started_at: args.startedAt,
    started_at_source: "transcript",
    updated_at: args.updatedAt,
    status: "completed",
    revision: args.revision,
    active_skills: [SKILL_NAME],
    skill_evidence: [
      {
        name: SKILL_NAME,
        layer: "used",
        method: "shell_read",
        confidence: "deterministic",
      },
    ],
    visibility: ALL_AVAILABLE,
  };
  const header: SnapshotHeader = {
    ...headerBase,
    content_sha256: computeSessionContentSha256(args.records),
    metadata_sha256: "",
  };
  header.metadata_sha256 = computeSessionMetadataSha256(header);
  const snapshot: SessionSnapshot = { ...header, records: args.records };
  return { mode: "snapshot", source_id: SOURCE_ID, snapshot };
}

function sealDeltaPush(args: {
  beforeRecords: AmspRecord[];
  appendRecords: AmspRecord[];
  baseRevision: number;
  revision: number;
  sessionId: string;
  startedAt: string;
  updatedAt: string;
  workspace: string;
}): TracesPushPayload {
  const headerBase: Omit<SnapshotHeader, "content_sha256" | "metadata_sha256"> = {
    session_id: args.sessionId,
    source_id: SOURCE_ID,
    harness_type: "codex",
    harness_version: HARNESS_VERSION,
    normalization: "normalized",
    workspace: args.workspace,
    started_at: args.startedAt,
    started_at_source: "transcript",
    updated_at: args.updatedAt,
    status: "completed",
    revision: args.revision,
    active_skills: [SKILL_NAME],
    skill_evidence: [
      {
        name: SKILL_NAME,
        layer: "used",
        method: "shell_read",
        confidence: "deterministic",
      },
    ],
    visibility: ALL_AVAILABLE,
  };
  const header: SnapshotHeader = {
    ...headerBase,
    content_sha256: computeSessionContentSha256([...args.beforeRecords, ...args.appendRecords]),
    metadata_sha256: "",
  };
  header.metadata_sha256 = computeSessionMetadataSha256(header);
  return {
    mode: "delta",
    source_id: SOURCE_ID,
    base_revision: args.baseRevision,
    header,
    append_records: args.appendRecords,
  };
}

// ---------------------------------------------------------------------------
// Main Closed-Loop Verification
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const keepTmp = process.argv.includes("--keep-tmp");
  const realAuthPath = path.join(os.homedir(), ".codex", "auth.json");
  await lstat(realAuthPath).catch(() => {
    throw new Error("Missing ~/.codex/auth.json required for real codex-cli execution.");
  });

  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "rsi-codex-loop-"));
  const liveCodexHome = path.join(tmpRoot, "live-codex-home");
  const liveSkillsRoot = path.join(liveCodexHome, "skills");
  const benchmarkDir = path.join(tmpRoot, "benchmark");
  const evalRoot = path.join(tmpRoot, "eval");
  const liveWs1 = path.join(tmpRoot, "live-ws-stage2");
  const liveWs2 = path.join(tmpRoot, "live-ws-stage5");

  let testApp: TestApp | null = null;
  let l3Server: ServerType | null = null;
  let l2Server: ServerType | null = null;

  const stageTimings: Record<string, number> = {};
  const runT0 = Date.now();

  try {
    // Prepare isolated live CODEX_HOME with opaque auth.json copy and v0 skill
    await copyAuthOpaque(realAuthPath, liveCodexHome);
    const v0Bundle = bundleFromFiles(SKILL_NAME, { "SKILL.md": SKILL_V0_MD });
    const v1Bundle = bundleFromFiles(SKILL_NAME, { "SKILL.md": SKILL_V1_MD });
    await installSkillBundleOnDisk(liveSkillsRoot, v0Bundle);

    // Prepare frozen 2-case benchmark directory
    await mkdir(benchmarkDir, { recursive: true });
    await writeFile(
      path.join(benchmarkDir, "benchmark_config.toml"),
      `id = "${BENCHMARK_ID}"\nversion = "1"\ndescription = "RSI codex review-helper benchmark"\n`,
      "utf8",
    );
    for (const c of BENCHMARK_CASES) {
      const caseDir = path.join(benchmarkDir, c.id);
      await mkdir(caseDir, { recursive: true });
      await writeFile(path.join(caseDir, "input.ts"), c.inputTs, "utf8");
      await writeFile(path.join(caseDir, "prompt.txt"), c.promptTxt, "utf8");
    }

    // Boot L3 (Real PenguinHarness HTTP Server) on an isolated loopback port.
    // Setting previewOrigin allows 127.0.0.1 to serve /api/* directly instead of being treated as the preview host.
    const l3Port = await reservePort();
    testApp = await createTestApp({
      config: { port: l3Port, previewOrigin: "http://localhost:0" },
    });
    const l3 = await listenApp(testApp.app.fetch, l3Port);
    l3Server = l3.server;

    // Boot L2 (Thin Codex Adapter HTTP Server)
    const l2Tokens = new Map<string, L2TokenEntry>();
    const l2App = createL2CodexAdapter({
      liveCodexHome,
      sourceId: SOURCE_ID,
      harnessVersion: HARNESS_VERSION,
      tokens: l2Tokens,
    });
    const l2 = await listenApp(l2App.fetch);
    l2Server = l2.server;

    console.log(`[boot] L3=${l3.baseUrl} L2=${l2.baseUrl} tmpRoot=${tmpRoot}`);

    // -----------------------------------------------------------------------
    // Stage 1: Register + Tokens + Discovery
    // -----------------------------------------------------------------------
    let sT0 = Date.now();
    const loginRes = await httpJson<{ user: { userId: string } }>(`${l3.baseUrl}/api/auth/login`, {
      body: { userId: "admin", password: TEST_ADMIN_PASSWORD },
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get("set-cookie")!.split(";")[0]!;

    const createProjRes = await httpJson(`${l3.baseUrl}/api/projects`, {
      headers: { cookie },
      body: { projectId: PROJECT_ID, name: "RSI Codex Experiment" },
    });
    assert.equal(createProjRes.status, 201);

    const adminBase = `${l3.baseUrl}/api/projects/${PROJECT_ID}/rsi`;
    const regSourceRes = await httpJson(`${adminBase}/sources`, {
      headers: { cookie },
      body: {
        source_id: SOURCE_ID,
        harness_type: "codex",
        harness_version: HARNESS_VERSION,
        connection_modes: ["push", "pull"],
        access_level: "white_box",
        endpoint_url: l2.baseUrl,
        capabilities: CODEX_CAPABILITIES,
        default_visibility: ALL_AVAILABLE,
      },
    });
    assert.equal(regSourceRes.status, 201);

    const mintIngestRes = await httpJson<{ secret: string }>(
      `${adminBase}/sources/${SOURCE_ID}/tokens`,
      {
        headers: { cookie },
        body: { role: "ingest", name: "exp-ingest", scopes: ["traces:push"] },
      },
    );
    assert.equal(mintIngestRes.status, 201);
    const ingestToken = mintIngestRes.body.secret;

    const mintControlRes = await httpJson<{ secret: string }>(
      `${adminBase}/sources/${SOURCE_ID}/tokens`,
      {
        headers: { cookie },
        body: { role: "control", name: "exp-control", scopes: ["control:read", "skills:write"] },
      },
    );
    assert.equal(mintControlRes.status, 201);
    const controlToken = mintControlRes.body.secret;

    l2Tokens.set(controlToken, { role: "control", scopes: ["control:read", "skills:write"] });
    l2Tokens.set(ingestToken, { role: "ingest", scopes: ["traces:push"] });

    const infoOk = await httpJson<HarnessInfo>(`${l2.baseUrl}/api/rsi/v1/info`, {
      headers: { authorization: `Bearer ${controlToken}` },
    });
    assert.equal(infoOk.status, 200);
    assert.equal(infoOk.body.protocol_version, "v1");
    assert.equal(infoOk.body.harness_type, "codex");
    assert.equal(infoOk.body.harness_version, HARNESS_VERSION);

    const infoForbidden = await httpJson<RsiErrorEnvelope>(`${l2.baseUrl}/api/rsi/v1/info`, {
      headers: { authorization: `Bearer ${ingestToken}` },
    });
    assert.equal(infoForbidden.status, 403);
    assert.equal(infoForbidden.body.error.code, "permission_denied");
    assert.equal(infoForbidden.headers.get("access-control-allow-origin"), null);
    stageTimings.stage1Ms = Date.now() - sT0;
    console.log(`[stage 1] PASS (${stageTimings.stage1Ms}ms)`);

    // -----------------------------------------------------------------------
    // Stage 2: Real Codex v0 Run + traces.push Arbitration
    // -----------------------------------------------------------------------
    sT0 = Date.now();
    await mkdir(liveWs1, { recursive: true });
    await writeFile(path.join(liveWs1, "input.ts"), BENCHMARK_CASES[0]!.inputTs, "utf8");
    const v0LiveRun = await runCodexExec({
      codexHome: liveCodexHome,
      workspace: liveWs1,
      prompt: BENCHMARK_CASES[0]!.promptTxt,
    });
    const v0LiveScore = await gradeCaseWorkspace(liveWs1, BENCHMARK_CASES[0]!.expectedBugId);
    assert.equal(v0LiveScore, 0, "Expected v0 live run to fail JSON schema grader");
    assert.ok(v0LiveRun.records.length >= 4, "Expected normalized AMSP records from codex JSONL");

    const sessionId = v0LiveRun.threadId;
    const startedAt = v0LiveRun.records[0]!.timestamp;
    const updatedAt = v0LiveRun.records[v0LiveRun.records.length - 1]!.timestamp;

    const rev1Payload = sealSnapshotPush({
      records: v0LiveRun.records,
      sessionId,
      startedAt,
      updatedAt,
      workspace: liveWs1,
      revision: 1,
    });

    const push1 = await httpJson<TracesPushResponse>(`${l3.baseUrl}/api/rsi/v1/traces/push`, {
      headers: { authorization: `Bearer ${ingestToken}` },
      body: rev1Payload,
    });
    assert.equal(push1.status, 200);
    assert.equal(push1.body.accepted, "stored");
    assert.equal(push1.body.stored_revision, 1);

    const push1Dup = await httpJson<TracesPushResponse>(`${l3.baseUrl}/api/rsi/v1/traces/push`, {
      headers: { authorization: `Bearer ${ingestToken}` },
      body: rev1Payload,
    });
    assert.equal(push1Dup.status, 200);
    assert.equal(push1Dup.body.accepted, "duplicate");

    const deltaRecords: AmspRecord[] = [
      hookEvent({
        hook: "stop",
        name: "rsi-benchmark-grader",
        decision: "stop",
        reason: "v0 missing review-report.json",
        output: { score: v0LiveScore },
      }),
    ];
    const rev2Payload = sealDeltaPush({
      beforeRecords: v0LiveRun.records,
      appendRecords: deltaRecords,
      baseRevision: 1,
      revision: 2,
      sessionId,
      startedAt,
      updatedAt: new Date().toISOString(),
      workspace: liveWs1,
    });

    const push2 = await httpJson<TracesPushResponse>(`${l3.baseUrl}/api/rsi/v1/traces/push`, {
      headers: { authorization: `Bearer ${ingestToken}` },
      body: rev2Payload,
    });
    assert.equal(push2.status, 200);
    assert.equal(push2.body.accepted, "stored");
    assert.equal(push2.body.stored_revision, 2);

    const gapPayload = sealDeltaPush({
      beforeRecords: [...v0LiveRun.records, ...deltaRecords],
      appendRecords: [assistantText("gap test")],
      baseRevision: 99,
      revision: 3,
      sessionId,
      startedAt,
      updatedAt: new Date().toISOString(),
      workspace: liveWs1,
    });
    const pushGap = await httpJson<RsiErrorEnvelope>(`${l3.baseUrl}/api/rsi/v1/traces/push`, {
      headers: { authorization: `Bearer ${ingestToken}` },
      body: gapPayload,
    });
    assert.equal(pushGap.status, 409);
    assert.equal(pushGap.body.error.code, "revision_gap");

    const pushStale = await httpJson<RsiErrorEnvelope>(`${l3.baseUrl}/api/rsi/v1/traces/push`, {
      headers: { authorization: `Bearer ${ingestToken}` },
      body: { ...rev1Payload, strict: true },
    });
    assert.equal(pushStale.status, 409);
    assert.equal(pushStale.body.error.code, "snapshot_stale");

    const storedSession = await httpJson<{
      session: { stored_revision: number; content_sha256: string };
      records: AmspRecord[];
    }>(`${adminBase}/sessions/${SOURCE_ID}/${sessionId}`, { headers: { cookie } });
    assert.equal(storedSession.status, 200);
    assert.equal(storedSession.body.session.stored_revision, 2);
    assert.deepEqual(storedSession.body.records, [...v0LiveRun.records, ...deltaRecords]);
    assert.equal(
      storedSession.body.session.content_sha256,
      computeSessionContentSha256([...v0LiveRun.records, ...deltaRecords]),
    );

    stageTimings.stage2Ms = Date.now() - sT0;
    console.log(
      `[stage 2] PASS (${stageTimings.stage2Ms}ms) session=${sessionId} records=${storedSession.body.records.length} tokens=${v0LiveRun.tokens.input}/${v0LiveRun.tokens.output}`,
    );

    // -----------------------------------------------------------------------
    // Stage 3: Freeze Benchmark + Pin Revision
    // -----------------------------------------------------------------------
    sT0 = Date.now();
    const benchmarkFiles = await listDirFilesPosix(benchmarkDir);
    const benchmarkSha256 = computeBenchmarkContentSha256(benchmarkFiles);

    const pinRes = await httpJson(
      `${adminBase}/sessions/${SOURCE_ID}/${sessionId}/revisions/1/pin`,
      {
        headers: { cookie },
        body: { benchmark_id: BENCHMARK_ID },
      },
    );
    assert.equal(pinRes.status, 201);

    const purgePinned = await httpJson<{ error: { code: string } }>(
      `${adminBase}/sessions/${SOURCE_ID}/${sessionId}/revisions/1`,
      { method: "DELETE", headers: { cookie } },
    );
    assert.equal(purgePinned.status, 409);
    assert.equal(purgePinned.body.error.code, "revision_pinned");
    stageTimings.stage3Ms = Date.now() - sT0;
    console.log(
      `[stage 3] PASS (${stageTimings.stage3Ms}ms) benchmarkSha=${benchmarkSha256.slice(0, 12)}...`,
    );

    // -----------------------------------------------------------------------
    // Stage 4: Pull v0 Skill + Isolated Offline Eval v0 vs v1 + Build Proof
    // -----------------------------------------------------------------------
    sT0 = Date.now();
    const pullRes = await httpJson<SkillsPullResponse>(`${l2.baseUrl}/api/rsi/v1/skills/pull`, {
      headers: { authorization: `Bearer ${controlToken}` },
      body: {},
    });
    assert.equal(pullRes.status, 200);
    const pulledV0 = pullRes.body.skills.find((s) => s.name === SKILL_NAME);
    assert.ok(pulledV0, "Expected review-helper to be pulled from live CODEX_HOME");
    const v0Sha256 = pulledV0.content_sha256;
    assert.equal(v0Sha256, v0Bundle.content_sha256);

    const runsPerCase = 2;
    const [v0Eval, v1Eval] = await Promise.all([
      evaluateSkillSide({
        evalRoot,
        label: "v0",
        realAuthPath,
        bundle: pulledV0,
        benchmarkDir,
        runsPerCase,
      }),
      evaluateSkillSide({
        evalRoot,
        label: "v1",
        realAuthPath,
        bundle: v1Bundle,
        benchmarkDir,
        runsPerCase,
      }),
    ]);

    assert.equal(
      await hashSkillDirOnDisk(liveSkillsRoot, SKILL_NAME),
      v0Sha256,
      "Offline eval must never mutate live CODEX_HOME",
    );
    assert.ok(
      v1Eval.score > v0Eval.score,
      `Expected v1 score (${v1Eval.score}) > v0 (${v0Eval.score})`,
    );

    const regressions = BENCHMARK_CASES.flatMap((c) => {
      const bMean =
        v0Eval.caseScores[c.id]!.reduce((a, b) => a + b, 0) / v0Eval.caseScores[c.id]!.length;
      const cMean =
        v1Eval.caseScores[c.id]!.reduce((a, b) => a + b, 0) / v1Eval.caseScores[c.id]!.length;
      return cMean < bMean
        ? [{ case_id: c.id, baseline_score: bMean, candidate_score: cMean }]
        : [];
    });
    assert.equal(regressions.length, 0);

    const v1Sha256 = v1Bundle.content_sha256;
    const totalEvalSessions = BENCHMARK_CASES.length * runsPerCase;
    const runtimeModel = v1Eval.modelId;

    const validProofUnsigned: Omit<VerificationProof, "proof_sha256"> = {
      proof_version: "1",
      target: { agent_id: AGENT_ID, source_id: SOURCE_ID, harness_type: "codex" },
      benchmark_id: BENCHMARK_ID,
      benchmark_content_sha256: benchmarkSha256,
      benchmark_status: "published",
      comparison_basis: "same_model_same_runs",
      runtime: { provider: "openai", model_id: runtimeModel, thinking: "low" },
      eval_environment: "platform_mirror",
      evaluator: {
        kind: "deterministic_json_audit",
        version: "1.0.0",
        isolation: "temporary_codex_home",
      },
      baseline: buildEvalSideProof({
        benchmarkSha: benchmarkSha256,
        bundleSha: v0Sha256,
        version: "v0",
        runsPerCase,
        metrics: {
          score: v0Eval.score,
          cost_usd: null,
          duration_ms: v0Eval.durationMs,
          tokens: v0Eval.tokens,
        },
        sessions: totalEvalSessions,
      }),
      candidate: buildEvalSideProof({
        benchmarkSha: benchmarkSha256,
        bundleSha: v1Sha256,
        version: "v1",
        runsPerCase,
        metrics: {
          score: v1Eval.score,
          cost_usd: null,
          duration_ms: v1Eval.durationMs,
          tokens: v1Eval.tokens,
        },
        sessions: totalEvalSessions,
      }),
      delta: {
        score: v1Eval.score - v0Eval.score,
        cost_usd: null,
        duration_ms: v1Eval.durationMs - v0Eval.durationMs,
      },
      gate_policy: "score_strict",
      pareto_improved: v1Eval.score > v0Eval.score,
      regressions,
      gate_decision: "approved",
      override: null,
      candidate_hashes: { [SKILL_NAME]: v1Sha256 },
    };
    const validProof = signProof(validProofUnsigned);
    stageTimings.stage4Ms = Date.now() - sT0;
    console.log(
      `[stage 4] PASS (${stageTimings.stage4Ms}ms) v0Score=${v0Eval.score} v1Score=${v1Eval.score} model=${runtimeModel}`,
    );

    // -----------------------------------------------------------------------
    // Stage 5: Negative Gate Checks + Atomic Writeback + Live Post-Push Check
    // -----------------------------------------------------------------------
    sT0 = Date.now();

    // Negative 1: Tamper proof_sha256 -> step 2 (422 verification_gate_failed)
    const tamperedProof: VerificationProof = {
      ...validProof,
      proof_sha256: `${validProof.proof_sha256.slice(0, -1)}${validProof.proof_sha256.endsWith("0") ? "1" : "0"}`,
    };
    const neg1 = await httpJson<RsiErrorEnvelope>(`${l2.baseUrl}/api/rsi/v1/skills/push`, {
      headers: { authorization: `Bearer ${controlToken}` },
      body: {
        mode: "merge",
        skills: [v1Bundle],
        base_hashes: { [SKILL_NAME]: v0Sha256 },
        request_id: "exp-neg-1",
        verification: tamperedProof,
        rollout_stage: "canary",
        backup_before_write: true,
      },
    });
    assert.equal(neg1.status, 422);
    assert.equal(neg1.body.error.code, "verification_gate_failed");
    assert.equal(neg1.body.error.details?.step, "2");
    assert.equal(await hashSkillDirOnDisk(liveSkillsRoot, SKILL_NAME), v0Sha256);

    // Negative 2: runs_per_case = 1 (re-signed so it reaches step 5) -> 422 verification_gate_failed
    const lowRunsProof = signProof({
      ...validProofUnsigned,
      baseline: buildEvalSideProof({
        benchmarkSha: benchmarkSha256,
        bundleSha: v0Sha256,
        version: "v0",
        runsPerCase: 1,
        metrics: validProofUnsigned.baseline.metrics,
        sessions: BENCHMARK_CASES.length,
      }),
      candidate: buildEvalSideProof({
        benchmarkSha: benchmarkSha256,
        bundleSha: v1Sha256,
        version: "v1",
        runsPerCase: 1,
        metrics: validProofUnsigned.candidate.metrics,
        sessions: BENCHMARK_CASES.length,
      }),
    });
    const neg2 = await httpJson<RsiErrorEnvelope>(`${l2.baseUrl}/api/rsi/v1/skills/push`, {
      headers: { authorization: `Bearer ${controlToken}` },
      body: {
        mode: "merge",
        skills: [v1Bundle],
        base_hashes: { [SKILL_NAME]: v0Sha256 },
        request_id: "exp-neg-2",
        verification: lowRunsProof,
        rollout_stage: "canary",
        backup_before_write: true,
      },
    });
    assert.equal(neg2.status, 422);
    assert.equal(neg2.body.error.code, "verification_gate_failed");
    assert.equal(neg2.body.error.details?.step, "5");
    assert.equal(await hashSkillDirOnDisk(liveSkillsRoot, SKILL_NAME), v0Sha256);

    // Negative 3: wrong base_hashes (matching re-signed baseline so it passes step 7 and hits lock step 4) -> 409 skill_conflict_detected
    const wrongBaseHash = "f".repeat(64);
    const wrongBaseProof = signProof({
      ...validProofUnsigned,
      baseline: buildEvalSideProof({
        benchmarkSha: benchmarkSha256,
        bundleSha: wrongBaseHash,
        version: "v0",
        runsPerCase,
        metrics: validProofUnsigned.baseline.metrics,
        sessions: totalEvalSessions,
      }),
    });
    const neg3 = await httpJson<RsiErrorEnvelope>(`${l2.baseUrl}/api/rsi/v1/skills/push`, {
      headers: { authorization: `Bearer ${controlToken}` },
      body: {
        mode: "merge",
        skills: [v1Bundle],
        base_hashes: { [SKILL_NAME]: wrongBaseHash },
        request_id: "exp-neg-3",
        verification: wrongBaseProof,
        rollout_stage: "canary",
        backup_before_write: true,
      },
    });
    assert.equal(neg3.status, 409);
    assert.equal(neg3.body.error.code, "skill_conflict_detected");
    assert.equal(await hashSkillDirOnDisk(liveSkillsRoot, SKILL_NAME), v0Sha256);

    // Positive push
    const posPush = await httpJson<SkillsPushResponse>(`${l2.baseUrl}/api/rsi/v1/skills/push`, {
      headers: { authorization: `Bearer ${controlToken}` },
      body: {
        mode: "merge",
        skills: [v1Bundle],
        base_hashes: { [SKILL_NAME]: v0Sha256 },
        request_id: "exp-req-1",
        verification: validProof,
        rollout_stage: "canary",
        backup_before_write: true,
      },
    });
    assert.equal(posPush.status, 200);
    assert.ok(posPush.body.backup_id);
    assert.deepEqual(posPush.body.applied, [SKILL_NAME]);
    assert.equal(await hashSkillDirOnDisk(liveSkillsRoot, SKILL_NAME), v1Sha256);

    // Idempotent replay
    const replayPush = await httpJson<SkillsPushResponse>(`${l2.baseUrl}/api/rsi/v1/skills/push`, {
      headers: { authorization: `Bearer ${controlToken}` },
      body: {
        mode: "merge",
        skills: [v1Bundle],
        base_hashes: { [SKILL_NAME]: v0Sha256 },
        request_id: "exp-req-1",
        verification: validProof,
        rollout_stage: "canary",
        backup_before_write: true,
      },
    });
    assert.equal(replayPush.status, 200);
    assert.equal(replayPush.body.already_applied, true);
    assert.equal(replayPush.body.backup_id, posPush.body.backup_id);

    // Conflicting request_id payload
    const conflictReq = await httpJson<RsiErrorEnvelope>(`${l2.baseUrl}/api/rsi/v1/skills/push`, {
      headers: { authorization: `Bearer ${controlToken}` },
      body: {
        mode: "merge",
        skills: [v1Bundle],
        base_hashes: { [SKILL_NAME]: v0Sha256 },
        request_id: "exp-req-1",
        verification: validProof,
        rollout_stage: "full",
        backup_before_write: true,
      },
    });
    assert.equal(conflictReq.status, 409);
    assert.equal(conflictReq.body.error.code, "request_id_conflict");

    // Live Codex post-push verification on CASE-01
    await mkdir(liveWs2, { recursive: true });
    await writeFile(path.join(liveWs2, "input.ts"), BENCHMARK_CASES[0]!.inputTs, "utf8");
    const v1LiveRun = await runCodexExec({
      codexHome: liveCodexHome,
      workspace: liveWs2,
      prompt: BENCHMARK_CASES[0]!.promptTxt,
    });
    const v1LiveScore = await gradeCaseWorkspace(liveWs2, BENCHMARK_CASES[0]!.expectedBugId);
    assert.equal(v1LiveScore, 100, "Expected live CODEX_HOME post-push run to pass grader");

    stageTimings.stage5Ms = Date.now() - sT0;
    console.log(
      `[stage 5] PASS (${stageTimings.stage5Ms}ms) backupId=${posPush.body.backup_id} liveV1Score=${v1LiveScore} liveTokens=${v1LiveRun.tokens.input}/${v1LiveRun.tokens.output}`,
    );

    // -----------------------------------------------------------------------
    // Stage 6: Atomic Rollback + Epoch Invalidation
    // -----------------------------------------------------------------------
    sT0 = Date.now();
    const backupId = posPush.body.backup_id!;

    // Negative rollback
    const negRollback = await httpJson<RsiErrorEnvelope>(
      `${l2.baseUrl}/api/rsi/v1/skills/rollback`,
      {
        headers: { authorization: `Bearer ${controlToken}` },
        body: {
          backup_id: backupId,
          expected_current_hashes: { [SKILL_NAME]: v0Sha256 },
        },
      },
    );
    assert.equal(negRollback.status, 409);
    assert.equal(negRollback.body.error.code, "skill_conflict_detected");
    assert.equal(await hashSkillDirOnDisk(liveSkillsRoot, SKILL_NAME), v1Sha256);

    // Positive rollback
    const posRollback = await httpJson<SkillsRollbackResponse>(
      `${l2.baseUrl}/api/rsi/v1/skills/rollback`,
      {
        headers: { authorization: `Bearer ${controlToken}` },
        body: {
          backup_id: backupId,
          expected_current_hashes: { [SKILL_NAME]: v1Sha256 },
        },
      },
    );
    assert.equal(posRollback.status, 200);
    assert.deepEqual(posRollback.body.restored, [SKILL_NAME]);
    assert.equal(posRollback.body.current_hashes[SKILL_NAME], v0Sha256);
    assert.equal(await hashSkillDirOnDisk(liveSkillsRoot, SKILL_NAME), v0Sha256);

    // Replay rollback
    const replayRollback = await httpJson<SkillsRollbackResponse>(
      `${l2.baseUrl}/api/rsi/v1/skills/rollback`,
      {
        headers: { authorization: `Bearer ${controlToken}` },
        body: {
          backup_id: backupId,
          expected_current_hashes: { [SKILL_NAME]: v1Sha256 },
        },
      },
    );
    assert.equal(replayRollback.status, 200);
    assert.equal(replayRollback.body.already_restored, true);

    // Epoch bump verification: reusing exp-req-1 (even with rollout_stage: "full") and dry_run: true
    // neither returns already_applied nor 409 request_id_conflict, proving the epoch retired it.
    const epochDryRun = await httpJson<SkillsPushResponse>(`${l2.baseUrl}/api/rsi/v1/skills/push`, {
      headers: { authorization: `Bearer ${controlToken}` },
      body: {
        mode: "merge",
        skills: [v1Bundle],
        base_hashes: { [SKILL_NAME]: v0Sha256 },
        request_id: "exp-req-1",
        verification: validProof,
        rollout_stage: "full",
        backup_before_write: true,
        dry_run: true,
      },
    });
    assert.equal(epochDryRun.status, 200);
    assert.equal(epochDryRun.body.already_applied, undefined);
    assert.deepEqual(epochDryRun.body.applied, [SKILL_NAME]);
    assert.equal(await hashSkillDirOnDisk(liveSkillsRoot, SKILL_NAME), v0Sha256);

    stageTimings.stage6Ms = Date.now() - sT0;
    console.log(`[stage 6] PASS (${stageTimings.stage6Ms}ms)`);

    // -----------------------------------------------------------------------
    // Summary Report
    // -----------------------------------------------------------------------
    const totalMs = Date.now() - runT0;
    console.log(
      JSON.stringify(
        {
          ok: true,
          total_ms: totalMs,
          stage_ms: stageTimings,
          hashes: {
            benchmark_sha256: benchmarkSha256,
            v0_sha256: v0Sha256,
            v1_sha256: v1Sha256,
          },
          eval: {
            runs_per_case: runsPerCase,
            model_id: runtimeModel,
            v0: {
              score: v0Eval.score,
              case_scores: v0Eval.caseScores,
              duration_ms: v0Eval.durationMs,
              tokens: v0Eval.tokens,
            },
            v1: {
              score: v1Eval.score,
              case_scores: v1Eval.caseScores,
              duration_ms: v1Eval.durationMs,
              tokens: v1Eval.tokens,
            },
          },
          live_runs: {
            v0_pre_push: {
              session_id: v0LiveRun.threadId,
              score: v0LiveScore,
              duration_ms: v0LiveRun.durationMs,
              tokens: v0LiveRun.tokens,
            },
            v1_post_push: {
              session_id: v1LiveRun.threadId,
              score: v1LiveScore,
              duration_ms: v1LiveRun.durationMs,
              tokens: v1LiveRun.tokens,
            },
          },
        },
        null,
        2,
      ),
    );
  } finally {
    if (l2Server) await closeServer(l2Server).catch(() => {});
    if (l3Server) await closeServer(l3Server).catch(() => {});
    if (testApp) await testApp.cleanup().catch(() => {});
    if (!keepTmp) {
      await rm(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(
        () => {},
      );
    } else {
      console.log(`[keep-tmp] Preserved temp dir: ${tmpRoot}`);
    }
  }
}

await main();
