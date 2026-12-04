/**
 * The isolated evaluation cell (M2-PR4).
 *
 * One run gets a private `<stateDir>/eval/<run_id>/` with three roots: `work` (the case
 * workspace), `home` (CODEX_HOME, holding only the candidate Skills and an opaque `auth.json`
 * copy) and `tmp`. The backend executes `codex exec --json` inside those roots; when it returns,
 * the workspace files are measured and hashed, the raw JSONL is archived, and the credential-
 * bearing roots are deleted. A deadline kills the whole process tree.
 *
 * Only a backend that was probed successfully is offered: there is no host-execution fallback,
 * because an unisolated `codex exec` would run model-authored commands against the operator's
 * files. The capability bit is false when `inspectIsolation` finds nothing.
 */
import { isUtf8 } from "node:buffer";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  RsiError,
  validateAndDecodeSkillBundle,
  type EvalArtifact,
  type EvalRunRequest,
  type EvalRunResult,
  type EvalWorkspaceDiff,
  type EvalWorkspaceFileOutput,
  type SkillBundleFile,
} from "@prismshadow/rsi-protocol";
import { sha256Prefixed } from "./hash.js";
import { killProcessTree } from "./process-tree.js";

export const DEFAULT_EVAL_IMAGE = "rsi-codex-cell:0.173.0";
const MAX_STDOUT_BYTES = 16 * 1024 * 1024;
const MAX_STDERR_BYTES = 64 * 1024;
const MAX_ARTIFACT_FILES = 2_000;
const MAX_ARTIFACT_BYTES = 64 * 1024 * 1024;
const KILL_GRACE_MS = 2_000;
const EXCLUDED_DIRS = new Set([".git", ".codex", ".agents", "node_modules"]);
export const MAX_DIFF_FILE_BYTES = 64 * 1024;
export const MAX_DIFF_TOTAL_BYTES = 512 * 1024;

export interface IsolationReport {
  docker: boolean;
  /** Probed as a diagnostic; this build has no bubblewrap backend yet. */
  bubblewrap: boolean;
  /** The backend this build can actually execute, if any. */
  backend: "docker" | null;
}

export interface IsolationProbes {
  docker?: () => boolean;
  bubblewrap?: () => boolean;
  image?: (image: string) => boolean;
}

function probeDocker(): boolean {
  try {
    const result = spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], {
      encoding: "utf8",
      timeout: 5_000,
      windowsHide: true,
    });
    return result.status === 0 && (result.stdout ?? "").trim() !== "";
  } catch {
    return false;
  }
}

function probeImage(image: string): boolean {
  try {
    const result = spawnSync("docker", ["image", "inspect", image], {
      encoding: "utf8",
      timeout: 5_000,
      windowsHide: true,
    });
    return result.status === 0;
  } catch {
    return false;
  }
}

function probeBubblewrap(): boolean {
  if (process.platform !== "linux") return false;
  try {
    const result = spawnSync("bwrap", ["--version"], { encoding: "utf8", timeout: 2_500 });
    return result.status === 0;
  } catch {
    return false;
  }
}

/** Which isolation backend this host can actually offer right now. */
export function inspectIsolation(
  probes: IsolationProbes = {},
  image = DEFAULT_EVAL_IMAGE,
): IsolationReport {
  const docker = (probes.docker ?? probeDocker)();
  const imageReady = docker && (probes.image ?? probeImage)(image);
  // Docker is the only backend this build runs; do not spend a second probe on a diagnostic
  // once Docker already answers.
  const bubblewrap = docker ? false : (probes.bubblewrap ?? probeBubblewrap)();
  return { docker, bubblewrap, backend: imageReady ? "docker" : null };
}

export interface EvalBackendCommand {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
}

export interface EvalBackend {
  readonly kind: "docker" | "bubblewrap";
  command(input: { work: string; home: string; tmp: string }): EvalBackendCommand;
}

/**
 * `docker run` for one cell: read-only root, no capabilities, bounded CPU/memory/PIDs, and only
 * the run's own three roots mounted. The container itself is the external sandbox, so Codex runs
 * with `danger-full-access` instead of trying to nest bubblewrap under `--cap-drop=ALL` and
 * `--security-opt=no-new-privileges`.
 */
export function dockerEvalCommand(input: {
  image?: string;
  work: string;
  home: string;
  tmp: string;
  codexBinary?: string;
  user?: string;
}): EvalBackendCommand {
  return {
    command: "docker",
    args: [
      "run",
      "-i",
      "--rm",
      "--pull=never",
      "--read-only",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--pids-limit=192",
      "--memory=1536m",
      "--cpus=2",
      "--user",
      input.user ?? "65532:65532",
      "-v",
      `${input.work}:/work`,
      "-v",
      `${input.home}:/rsi/home`,
      "-v",
      `${input.tmp}:/rsi/tmp`,
      "-e",
      "HOME=/rsi/tmp",
      "-e",
      "TMPDIR=/rsi/tmp",
      "-e",
      "CODEX_HOME=/rsi/home",
      "-w",
      "/work",
      input.image ?? DEFAULT_EVAL_IMAGE,
      input.codexBinary ?? "/usr/local/bin/codex",
      "exec",
      "--json",
      "--skip-git-repo-check",
      "--strict-config",
      "--sandbox",
      "danger-full-access",
      "-C",
      "/work",
      "-",
    ],
  };
}

function containerUser(): string {
  if (process.platform === "win32" || typeof process.getuid !== "function") return "65532:65532";
  const uid = process.getuid();
  // A non-root host uid can read its own 0600 cell inputs and write its own cell roots.
  if (uid === 0) return "65532:65532";
  return `${uid}:${process.getgid?.() ?? 65532}`;
}

export function dockerBackend(image = DEFAULT_EVAL_IMAGE): EvalBackend {
  return {
    kind: "docker",
    command: ({ work, home, tmp }) =>
      dockerEvalCommand({ image, work, home, tmp, user: containerUser() }),
  };
}

export interface RunEvaluationInput {
  stateDir: string;
  request: EvalRunRequest & { timeout_s: number };
  backend: EvalBackend;
  /** A host Codex home whose `auth.json` is copied in; nothing else is read. */
  codexHomeSource?: string;
  /** Injected for tests. */
  spawnImpl?: typeof spawn;
  now?: () => Date;
  newRunId?: () => string;
  clock?: () => number;
}

interface EvalPaths {
  root: string;
  work: string;
  home: string;
  tmp: string;
  archive: string;
}

function evalPaths(stateDir: string, runId: string): EvalPaths {
  const root = path.join(stateDir, "eval", runId);
  return {
    root,
    work: path.join(root, "work"),
    home: path.join(root, "home"),
    tmp: path.join(root, "tmp"),
    archive: path.join(root, "archive"),
  };
}

/** Writes a relative path under `root`, refusing anything that would resolve outside it. */
export function writeUnderRoot(root: string, relPath: string, bytes: Buffer): void {
  const target = path.resolve(root, relPath);
  const rootWithSep = path.resolve(root) + path.sep;
  if (target !== path.resolve(root) && !target.startsWith(rootWithSep)) {
    throw new RsiError("invalid_request", `Path escapes the workspace: ${relPath}.`, {
      phase: "eval",
    });
  }
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, bytes, { mode: process.platform === "win32" ? 0o600 : 0o644 });
}

/** Files the run left behind, measured and hashed, skipping tool metadata directories. */
export function collectArtifacts(root: string): EvalArtifact[] {
  const artifacts: EvalArtifact[] = [];
  let total = 0;
  const visit = (dir: string, prefix: string): void => {
    if (artifacts.length >= MAX_ARTIFACT_FILES || total >= MAX_ARTIFACT_BYTES) return;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      const full = path.join(dir, name);
      const rel = prefix === "" ? name : `${prefix}/${name}`;
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) {
        if (EXCLUDED_DIRS.has(name)) continue;
        visit(full, rel);
        continue;
      }
      if (!stat.isFile()) continue;
      total += stat.size;
      if (artifacts.length >= MAX_ARTIFACT_FILES || total > MAX_ARTIFACT_BYTES) return;
      artifacts.push({
        rel_path: rel,
        bytes: stat.size,
        sha256: sha256Prefixed(readFileSync(full)),
      });
    }
  };
  visit(root, "");
  return artifacts;
}

function decodeInitialBytes(file: SkillBundleFile): Buffer {
  return Buffer.from(file.content, file.encoding === "base64" ? "base64" : "utf8");
}

/** Paths and payloads that differ from the case's initial workspace after an eval run. */
export function collectWorkspaceDiff(
  root: string,
  initialFiles: readonly SkillBundleFile[],
  artifacts: readonly EvalArtifact[],
): EvalWorkspaceDiff {
  const initialByPath = new Map<string, string>();
  for (const file of initialFiles) {
    initialByPath.set(file.rel_path, sha256Prefixed(decodeInitialBytes(file)));
  }
  const artifactByPath = new Map(artifacts.map((a) => [a.rel_path, a]));

  const removed_paths = [...initialByPath.keys()].filter((rel) => !artifactByPath.has(rel)).sort();
  const changed_paths = [...artifactByPath.keys()]
    .filter((rel) => initialByPath.get(rel) !== artifactByPath.get(rel)!.sha256)
    .sort();

  let encodedTotal = 0;
  const output_files: EvalWorkspaceFileOutput[] = [];
  for (const rel of changed_paths) {
    const artifact = artifactByPath.get(rel)!;
    if (artifact.bytes > MAX_DIFF_FILE_BYTES) {
      output_files.push({
        rel_path: rel,
        encoding: null,
        content: "",
        bytes: artifact.bytes,
        sha256: artifact.sha256,
        truncated: true,
      });
      continue;
    }
    const full = path.join(root, rel);
    let buf: Buffer;
    try {
      buf = readFileSync(full);
    } catch {
      output_files.push({
        rel_path: rel,
        encoding: null,
        content: "",
        bytes: artifact.bytes,
        sha256: artifact.sha256,
        truncated: true,
      });
      continue;
    }
    const encoding: "utf8" | "base64" = isUtf8(buf) ? "utf8" : "base64";
    const content = encoding === "utf8" ? buf.toString("utf8") : buf.toString("base64");
    const encodedBytes = Buffer.byteLength(content, "utf8");
    if (encodedTotal + encodedBytes > MAX_DIFF_TOTAL_BYTES) {
      output_files.push({
        rel_path: rel,
        encoding: null,
        content: "",
        bytes: artifact.bytes,
        sha256: artifact.sha256,
        truncated: true,
      });
      continue;
    }
    encodedTotal += encodedBytes;
    output_files.push({
      rel_path: rel,
      encoding,
      content,
      bytes: artifact.bytes,
      sha256: artifact.sha256,
    });
  }

  return { changed_paths, removed_paths, output_files };
}

function parseThreadId(stdout: string): string | null {
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.includes("thread.started")) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null) continue;
    const record = parsed as Record<string, unknown>;
    if (record.type !== "thread.started") continue;
    for (const key of ["thread_id", "threadId", "session_id"]) {
      const value = record[key];
      if (typeof value === "string" && value !== "") return value;
    }
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseFinalOutput(stdout: string): string | null {
  let output: string | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;
    if (parsed.type === "item.completed") {
      const item = parsed.item;
      if (isRecord(item) && item.type === "agent_message" && typeof item.text === "string") {
        output = item.text;
      }
    } else if (parsed.type === "event_msg") {
      const payload = parsed.payload;
      if (
        isRecord(payload) &&
        payload.type === "agent_message" &&
        typeof payload.message === "string"
      ) {
        output = payload.message;
      }
    }
  }
  return output;
}

function waitForClose(child: ReturnType<typeof spawn>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    child.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * Startup sweep for cells a killed process left behind: their work, credential-bearing home and
 * tmp go; a cell with no archived result goes entirely. Normal runs already delete these in
 * their `finally`, so this is the crash path.
 */
export function sweepEvalCells(stateDir: string): number {
  const root = path.join(stateDir, "eval");
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return 0;
  }
  let swept = 0;
  for (const name of names) {
    const cell = path.join(root, name);
    for (const sub of ["work", "home", "tmp"]) {
      rmSync(path.join(cell, sub), { recursive: true, force: true, maxRetries: 2 });
    }
    let archived = false;
    try {
      archived = readdirSync(path.join(cell, "archive")).length > 0;
    } catch {
      archived = false;
    }
    if (!archived) {
      rmSync(cell, { recursive: true, force: true, maxRetries: 2 });
      swept += 1;
    }
  }
  return swept;
}

export async function runEvaluation(input: RunEvaluationInput): Promise<EvalRunResult> {
  const request = input.request;
  const clock = input.clock ?? (() => performance.now());
  const runId = (input.newRunId ?? randomUUID)();
  const paths = evalPaths(input.stateDir, runId);
  for (const dir of [paths.work, paths.home, paths.tmp, paths.archive]) {
    mkdirSync(dir, { recursive: true });
  }
  if (process.platform !== "win32") {
    // The cell may run as a different uid (root host -> 65532); keep its roots writable.
    for (const dir of [paths.work, paths.home, paths.tmp]) chmodSync(dir, 0o777);
  }

  try {
    for (const file of request.workspace_files ?? []) {
      const bytes = Buffer.from(file.content, file.encoding === "base64" ? "base64" : "utf8");
      writeUnderRoot(paths.work, file.rel_path, bytes);
    }

    const candidateHashes: Record<string, string> = {};
    for (const skill of request.candidate_skills ?? []) {
      const decoded = validateAndDecodeSkillBundle(skill);
      if (!decoded.ok) {
        throw new RsiError("invalid_request", `Candidate Skill is invalid: ${decoded.reason}.`, {
          phase: "eval",
        });
      }
      for (const file of decoded.files) {
        writeUnderRoot(
          path.join(paths.home, "skills", decoded.name),
          file.rel_path,
          Buffer.from(file.bytes),
        );
      }
      candidateHashes[decoded.name] = decoded.content_sha256;
    }

    if (input.codexHomeSource !== undefined) {
      const auth = path.join(input.codexHomeSource, "auth.json");
      const target = path.join(paths.home, "auth.json");
      if (existsSync(auth)) {
        copyFileSync(auth, target);
        if (process.platform !== "win32") chmodSync(target, 0o644);
      }
    }

    const plan = input.backend.command({
      work: paths.work,
      home: paths.home,
      tmp: paths.tmp,
    });
    const spawnImpl = input.spawnImpl ?? spawn;
    const started = clock();
    const child = spawnImpl(plan.command, plan.args, {
      cwd: paths.work,
      env: plan.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });

    let stdout = "";
    let stdoutBytes = 0;
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdoutBytes >= MAX_STDOUT_BYTES) return;
      const slice =
        stdoutBytes + chunk.length <= MAX_STDOUT_BYTES
          ? chunk
          : chunk.subarray(0, MAX_STDOUT_BYTES - stdoutBytes);
      stdout += slice.toString("utf8");
      stdoutBytes += slice.length;
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-MAX_STDERR_BYTES);
    });
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(request.prompt);

    let timedOut = false;
    const deadline = setTimeout(() => {
      timedOut = true;
      void killProcessTree(child);
    }, request.timeout_s * 1_000);
    const exitCode = await new Promise<number | null>((resolve) => {
      child.once("error", () => resolve(null));
      child.once("close", (code) => resolve(code));
    });
    clearTimeout(deadline);
    if (timedOut) await waitForClose(child, KILL_GRACE_MS);

    const durationMs = Math.max(0, Math.round(clock() - started));
    const threadId = parseThreadId(stdout);
    const finalOutput = parseFinalOutput(stdout);
    const artifacts = collectArtifacts(paths.work);
    const workspace_diff = collectWorkspaceDiff(
      paths.work,
      request.workspace_files ?? [],
      artifacts,
    );
    writeFileSync(path.join(paths.archive, `${runId}.jsonl`), stdout, { mode: 0o600 });
    if (stderr !== "")
      writeFileSync(path.join(paths.archive, `${runId}.stderr`), stderr, { mode: 0o600 });

    if (threadId === null) {
      throw new RsiError(
        "source_unavailable",
        timedOut
          ? `The evaluation timed out after ${request.timeout_s}s before starting a thread.`
          : "The evaluation produced no readable thread.",
        { phase: "eval", details: { timed_out: timedOut, exit_code: exitCode } },
      );
    }

    const status = timedOut ? "timeout" : exitCode === 0 ? "completed" : "failed";
    const result: EvalRunResult = {
      status,
      session_id: threadId,
      duration_ms: durationMs,
      artifacts,
      workspace_diff,
      ...(status === "completed" && finalOutput !== null ? { final_output: finalOutput } : {}),
      candidate_hashes: candidateHashes,
    };
    writeFileSync(
      path.join(paths.archive, `${runId}.result.json`),
      JSON.stringify(result, null, 2),
      {
        mode: 0o600,
      },
    );
    return result;
  } finally {
    // The workspace and the credential copy outlive nothing: only the archive stays.
    for (const dir of [paths.work, paths.home, paths.tmp]) {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        // A locked handle on Windows is retried by the next run's cleanup pass.
      }
    }
  }
}
