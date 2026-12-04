import { createHash, randomBytes } from "node:crypto";
import { isUtf8 } from "node:buffer";
import fs from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  convertPr48BenchmarkToOfficial,
  type BenchmarkFileInput,
  type DecodedBenchmarkFile,
  type Pr48LegacyPayload,
} from "./converter.js";
import {
  appendScoreboardYaml,
  assertNoExecutableEvaluator,
  BENCHMARK_MANIFEST,
  BenchmarkError,
  emptyScoreboardYaml,
  hashBenchmarkDirectory,
  isValidBenchmarkId,
  parseBenchmarkManifestToml,
  parseScoreboardYaml,
  RSI_SIDECAR_DIR,
  SCOREBOARD_FILE,
  serializeBenchmarkManifestToml,
  type BenchmarkManifest,
  type BenchmarkScoreboardEvaluation,
} from "./format.js";

export interface BenchmarkSplit {
  diagnostic: string[];
  holdout: string[];
  updated_at: string;
}

export interface BenchmarkCaseSummary {
  case_id: string;
  statement: string;
  rubric: string;
  workspace_files: string[];
}

export interface BenchmarkWorkspaceFile {
  rel_path: string;
  encoding: "utf8" | "base64" | null;
  content: string;
  bytes: number;
  /** True when the file exceeded the per-file or total content cap. */
  truncated?: boolean;
}

export interface BenchmarkSummary {
  benchmark_id: string;
  project_id: string;
  manifest: BenchmarkManifest;
  content_sha256: string;
  case_ids: string[];
  split: BenchmarkSplit;
  evaluations_count: number;
}

export interface BenchmarkDetail extends BenchmarkSummary {
  cases: BenchmarkCaseSummary[];
  evaluations: BenchmarkScoreboardEvaluation[];
}

export interface OfficialBenchmarkImportPayload {
  format: "official";
  benchmark_id: string;
  files: readonly BenchmarkFileInput[];
}

export interface Pr48BenchmarkImportPayload extends Pr48LegacyPayload {
  format: "pr48_legacy";
}

export type BenchmarkImportPayload = OfficialBenchmarkImportPayload | Pr48BenchmarkImportPayload;

const SPLIT_FILE = "split.json";
const EXPERIMENTS_SIDECAR_DIR = "experiments";
const MAX_WORKSPACE_FILE_BYTES = 256 * 1024;
const MAX_WORKSPACE_TOTAL_BYTES = 2 * 1024 * 1024;

function defaultSplit(caseIds: readonly string[], nowIso: string): BenchmarkSplit {
  const ordered = [...caseIds].sort();
  if (ordered.length <= 1) {
    return { diagnostic: [...ordered], holdout: [], updated_at: nowIso };
  }
  const splitPoint = Math.max(1, Math.floor(ordered.length / 2));
  return {
    diagnostic: ordered.slice(0, splitPoint),
    holdout: ordered.slice(splitPoint),
    updated_at: nowIso,
  };
}

function validateSplit(
  split: { diagnostic: unknown; holdout: unknown },
  allCases: readonly string[],
): {
  diagnostic: string[];
  holdout: string[];
} {
  if (!Array.isArray(split.diagnostic) || !Array.isArray(split.holdout)) {
    throw new BenchmarkError(
      400,
      "invalid_request",
      "diagnostic and holdout must be string arrays.",
    );
  }
  const diag = split.diagnostic.map((x) => {
    if (typeof x !== "string" || x === "") {
      throw new BenchmarkError(
        400,
        "invalid_request",
        "diagnostic case ids must be non-empty strings.",
      );
    }
    return x;
  });
  const hold = split.holdout.map((x) => {
    if (typeof x !== "string" || x === "") {
      throw new BenchmarkError(
        400,
        "invalid_request",
        "holdout case ids must be non-empty strings.",
      );
    }
    return x;
  });
  const diagSet = new Set(diag);
  const holdSet = new Set(hold);
  if (diagSet.size !== diag.length || holdSet.size !== hold.length) {
    throw new BenchmarkError(400, "invalid_request", "Split arrays must not contain duplicates.");
  }
  for (const id of diagSet) {
    if (holdSet.has(id)) {
      throw new BenchmarkError(400, "invalid_request", `Case ${id} cannot appear in both splits.`);
    }
  }
  if (diagSet.size === 0 || holdSet.size === 0) {
    throw new BenchmarkError(
      400,
      "invalid_request",
      "Split must contain at least one case on each side.",
    );
  }
  if (Math.abs(diagSet.size - holdSet.size) > 1) {
    throw new BenchmarkError(
      400,
      "invalid_request",
      "Diagnostic and holdout splits must be balanced (at most one case apart).",
    );
  }
  const expected = new Set(allCases);
  if (diagSet.size + holdSet.size !== expected.size) {
    throw new BenchmarkError(
      400,
      "invalid_request",
      "Split must cover every Benchmark case exactly once.",
    );
  }
  for (const id of expected) {
    if (!diagSet.has(id) && !holdSet.has(id)) {
      throw new BenchmarkError(400, "invalid_request", `Split is missing case ${id}.`);
    }
  }
  return { diagnostic: [...diagSet].sort(), holdout: [...holdSet].sort() };
}

export class BenchmarkStore {
  private readonly rootDir: string;

  constructor(dataDir: string) {
    this.rootDir = path.join(path.resolve(dataDir), "benchmarks");
  }

  private projectDir(projectId: string): string {
    return path.join(this.rootDir, projectId);
  }

  private benchDir(projectId: string, benchmarkId: string): string {
    if (!isValidBenchmarkId(benchmarkId)) {
      throw new BenchmarkError(
        400,
        "invalid_request",
        `Invalid benchmark_id ${JSON.stringify(benchmarkId)}.`,
      );
    }
    return path.join(this.projectDir(projectId), benchmarkId);
  }

  async importBenchmark(
    projectId: string,
    payload: unknown,
    nowIso: string,
    isReferenced: (projectId: string, benchmarkId: string) => boolean,
  ): Promise<BenchmarkSummary> {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      throw new BenchmarkError(400, "invalid_request", "Import payload must be a JSON object.");
    }
    const obj = payload as Record<string, unknown>;
    let benchmarkId: string;
    let decodedFiles: DecodedBenchmarkFile[];

    if (obj.format === "pr48_legacy") {
      const converted = convertPr48BenchmarkToOfficial(obj as Pr48LegacyPayload, nowIso);
      benchmarkId = converted.benchmarkId;
      decodedFiles = converted.files;
    } else if (obj.format === "official") {
      const rawId = typeof obj.benchmark_id === "string" ? obj.benchmark_id.trim() : "";
      if (!isValidBenchmarkId(rawId)) {
        throw new BenchmarkError(400, "invalid_request", "benchmark_id is missing or invalid.");
      }
      if (!Array.isArray(obj.files) || obj.files.length === 0) {
        throw new BenchmarkError(400, "invalid_request", "files must be a non-empty array.");
      }
      if (obj.files.length > 500) {
        throw new BenchmarkError(400, "invalid_request", "files must not exceed 500 entries.");
      }
      benchmarkId = rawId;
      decodedFiles = [];
      for (const item of obj.files) {
        if (typeof item !== "object" || item === null) {
          throw new BenchmarkError(400, "invalid_request", "Each file entry must be an object.");
        }
        const f = item as BenchmarkFileInput;
        if (typeof f.content !== "string") {
          throw new BenchmarkError(400, "invalid_request", "Each file content must be a string.");
        }
        if (f.encoding !== undefined && f.encoding !== "utf8" && f.encoding !== "base64") {
          throw new BenchmarkError(
            400,
            "invalid_request",
            "Each file encoding must be utf8 or base64.",
          );
        }
        const relPath = assertSafeRelPath(f.rel_path);
        assertNoExecutableEvaluator(relPath);
        const bytes =
          f.encoding === "base64" ? decodeStrictBase64(f.content) : Buffer.from(f.content, "utf8");
        decodedFiles.push({ rel_path: relPath, bytes });
      }
    } else {
      throw new BenchmarkError(
        400,
        "invalid_request",
        'format must be "official" or "pr48_legacy".',
      );
    }

    const manifestFile = decodedFiles.find((f) => f.rel_path === BENCHMARK_MANIFEST);
    if (manifestFile === undefined) {
      throw new BenchmarkError(400, "benchmark_manifest_invalid", `Missing ${BENCHMARK_MANIFEST}.`);
    }
    const parsedManifest = parseBenchmarkManifestToml(
      manifestFile.bytes.toString("utf8"),
      benchmarkId,
    );
    const normalizedManifest: BenchmarkManifest = {
      ...parsedManifest,
      runs: Math.max(2, parsedManifest.runs ?? 2),
      origin: parsedManifest.origin ?? { kind: "zip", imported_at: nowIso },
    };

    const projDir = this.projectDir(projectId);
    await mkdir(projDir, { recursive: true });
    const stageDir = path.join(projDir, `.tmp-${benchmarkId}-${randomBytes(6).toString("hex")}`);
    const targetDir = this.benchDir(projectId, benchmarkId);
    try {
      await mkdir(stageDir, { recursive: true });
      for (const file of decodedFiles) {
        if (file.rel_path.startsWith(".") || file.rel_path === SCOREBOARD_FILE) continue;
        const abs = path.join(stageDir, ...file.rel_path.split("/"));
        await mkdir(path.dirname(abs), { recursive: true });
        await writeFile(abs, file.bytes, { mode: 0o644 });
      }
      await writeFile(
        path.join(stageDir, BENCHMARK_MANIFEST),
        serializeBenchmarkManifestToml(normalizedManifest),
        "utf8",
      );
      await writeFile(path.join(stageDir, SCOREBOARD_FILE), emptyScoreboardYaml(), "utf8");

      const caseIds = await listCaseIds(stageDir);
      if (caseIds.length === 0) {
        throw new BenchmarkError(
          400,
          "invalid_request",
          "Benchmark must contain at least one CASE-* directory.",
        );
      }

      const sidecarDir = path.join(stageDir, RSI_SIDECAR_DIR);
      await mkdir(sidecarDir, { recursive: true });
      const initialSplit = defaultSplit(caseIds, nowIso);
      await writeFile(
        path.join(sidecarDir, SPLIT_FILE),
        `${JSON.stringify(initialSplit, null, 2)}\n`,
        "utf8",
      );

      if (fs.existsSync(targetDir)) {
        if (isReferenced(projectId, benchmarkId)) {
          throw new BenchmarkError(
            409,
            "benchmark_in_use",
            `Benchmark ${benchmarkId} is referenced by an experiment; import it under a new benchmark_id.`,
          );
        }
        await rm(targetDir, { recursive: true, force: true });
      }
      await rename(stageDir, targetDir);
    } catch (err) {
      await rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
      throw err;
    }
    return this.getBenchmarkSummary(projectId, benchmarkId);
  }

  async listBenchmarks(projectId: string): Promise<BenchmarkSummary[]> {
    const projDir = this.projectDir(projectId);
    const entries = await readdir(projDir, { withFileTypes: true }).catch(() => []);
    const summaries: BenchmarkSummary[] = [];
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || !isValidBenchmarkId(entry.name)) {
        continue;
      }
      const benchPath = path.join(projDir, entry.name, BENCHMARK_MANIFEST);
      if (!fs.existsSync(benchPath)) continue;
      summaries.push(await this.getBenchmarkSummary(projectId, entry.name));
    }
    return summaries;
  }

  async getBenchmarkSummary(projectId: string, benchmarkId: string): Promise<BenchmarkSummary> {
    const dir = this.benchDir(projectId, benchmarkId);
    if (!fs.existsSync(path.join(dir, BENCHMARK_MANIFEST))) {
      throw new BenchmarkError(
        404,
        "benchmark_not_found",
        `No benchmark ${benchmarkId} in Project ${projectId}.`,
      );
    }
    const manifestText = await readFile(path.join(dir, BENCHMARK_MANIFEST), "utf8");
    const manifest = parseBenchmarkManifestToml(manifestText, benchmarkId);
    const contentSha = await hashBenchmarkDirectory(dir);
    const caseIds = await listCaseIds(dir);
    const split = await this.readOrInitSplit(projectId, benchmarkId, caseIds);
    const evaluations = await this.readEvaluations(dir);
    return {
      benchmark_id: benchmarkId,
      project_id: projectId,
      manifest,
      content_sha256: contentSha,
      case_ids: caseIds,
      split,
      evaluations_count: evaluations.length,
    };
  }

  async getBenchmarkDetail(projectId: string, benchmarkId: string): Promise<BenchmarkDetail> {
    const summary = await this.getBenchmarkSummary(projectId, benchmarkId);
    const dir = this.benchDir(projectId, benchmarkId);
    const cases: BenchmarkCaseSummary[] = [];
    for (const caseId of summary.case_ids) {
      cases.push(await readCaseSummary(dir, caseId));
    }
    const evaluations = await this.readEvaluations(dir);
    return { ...summary, cases, evaluations };
  }

  async getCaseDetail(
    projectId: string,
    benchmarkId: string,
    caseId: string,
  ): Promise<{
    benchmark_id: string;
    case: BenchmarkCaseSummary;
    workspace: BenchmarkWorkspaceFile[];
    evaluations: Array<{
      time: string;
      version: number | string;
      agent_id: string | null;
      score: number;
      runs: BenchmarkScoreboardEvaluation["cases"][number]["runs"];
    }>;
  }> {
    const detail = await this.getBenchmarkDetail(projectId, benchmarkId);
    const found = detail.cases.find((c) => c.case_id === caseId);
    if (found === undefined) {
      throw new BenchmarkError(
        404,
        "case_not_found",
        `No case ${caseId} in benchmark ${benchmarkId}.`,
      );
    }
    const caseEvals = detail.evaluations.flatMap((ev) => {
      const hit = ev.cases.find((c) => c.case === caseId);
      if (hit === undefined) return [];
      return [
        {
          time: ev.time,
          version: ev.version,
          agent_id: ev.agentId,
          score: hit.score,
          runs: hit.runs,
        },
      ];
    });
    return {
      benchmark_id: benchmarkId,
      case: found,
      workspace: await readCaseWorkspace(this.benchDir(projectId, benchmarkId), caseId),
      evaluations: caseEvals,
    };
  }

  async readSplit(projectId: string, benchmarkId: string): Promise<BenchmarkSplit> {
    const summary = await this.getBenchmarkSummary(projectId, benchmarkId);
    return summary.split;
  }

  async validateSplitFor(
    projectId: string,
    benchmarkId: string,
    body: { diagnostic: unknown; holdout: unknown },
    nowIso: string,
  ): Promise<BenchmarkSplit> {
    const dir = this.benchDir(projectId, benchmarkId);
    if (!fs.existsSync(path.join(dir, BENCHMARK_MANIFEST))) {
      throw new BenchmarkError(
        404,
        "benchmark_not_found",
        `No benchmark ${benchmarkId} in Project ${projectId}.`,
      );
    }
    const caseIds = await listCaseIds(dir);
    const normalized = validateSplit(body, caseIds);
    return { ...normalized, updated_at: nowIso };
  }

  async updateSplit(
    projectId: string,
    benchmarkId: string,
    body: { diagnostic: unknown; holdout: unknown },
    nowIso: string,
  ): Promise<BenchmarkSplit> {
    const next = await this.validateSplitFor(projectId, benchmarkId, body, nowIso);
    const sidecarDir = path.join(this.benchDir(projectId, benchmarkId), RSI_SIDECAR_DIR);
    await mkdir(sidecarDir, { recursive: true });
    await writeFile(
      path.join(sidecarDir, SPLIT_FILE),
      `${JSON.stringify(next, null, 2)}\n`,
      "utf8",
    );
    return next;
  }

  async appendEvaluation(
    projectId: string,
    benchmarkId: string,
    evaluation: BenchmarkScoreboardEvaluation,
  ): Promise<void> {
    const dir = this.benchDir(projectId, benchmarkId);
    const sbPath = path.join(dir, SCOREBOARD_FILE);
    const existing = fs.existsSync(sbPath) ? await readFile(sbPath, "utf8") : emptyScoreboardYaml();
    const updated = appendScoreboardYaml(existing, evaluation);
    const tmp = `${sbPath}.${process.pid}.${createHash("sha256").update(evaluation.time).digest("hex").slice(0, 8)}.tmp`;
    await writeFile(tmp, updated, "utf8");
    await rename(tmp, sbPath);
  }

  async writeExperimentSidecar(
    projectId: string,
    benchmarkId: string,
    expId: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    const dir = path.join(
      this.benchDir(projectId, benchmarkId),
      RSI_SIDECAR_DIR,
      EXPERIMENTS_SIDECAR_DIR,
    );
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, `${expId}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    await rename(tmp, file);
  }

  async readExperimentSidecar(
    projectId: string,
    benchmarkId: string,
    expId: string,
  ): Promise<Record<string, unknown> | null> {
    const file = path.join(
      this.benchDir(projectId, benchmarkId),
      RSI_SIDECAR_DIR,
      EXPERIMENTS_SIDECAR_DIR,
      `${expId}.json`,
    );
    if (!fs.existsSync(file)) return null;
    return JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
  }

  private async readOrInitSplit(
    projectId: string,
    benchmarkId: string,
    caseIds: readonly string[],
  ): Promise<BenchmarkSplit> {
    const file = path.join(this.benchDir(projectId, benchmarkId), RSI_SIDECAR_DIR, SPLIT_FILE);
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(await readFile(file, "utf8")) as Partial<BenchmarkSplit>;
      try {
        const checked = validateSplit(
          { diagnostic: parsed.diagnostic, holdout: parsed.holdout },
          caseIds,
        );
        return {
          ...checked,
          updated_at: typeof parsed.updated_at === "string" ? parsed.updated_at : "",
        };
      } catch {
        // Re-initialize split if cases changed on disk.
      }
    }
    const next = defaultSplit(caseIds, new Date().toISOString());
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    return next;
  }

  private async readEvaluations(dir: string): Promise<BenchmarkScoreboardEvaluation[]> {
    const sbPath = path.join(dir, SCOREBOARD_FILE);
    if (!fs.existsSync(sbPath)) return [];
    return parseScoreboardYaml(await readFile(sbPath, "utf8"));
  }
}

function assertSafeRelPath(value: unknown): string {
  if (typeof value !== "string" || value === "") {
    throw new BenchmarkError(
      400,
      "invalid_request",
      "Each file rel_path must be a non-empty string.",
    );
  }
  if (value.startsWith("/") || value.includes("\\") || value.includes(":")) {
    throw new BenchmarkError(400, "invalid_request", `Invalid file path ${JSON.stringify(value)}.`);
  }
  const segments = value.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new BenchmarkError(400, "invalid_request", `Invalid file path ${JSON.stringify(value)}.`);
  }
  return value;
}

function decodeStrictBase64(value: string): Buffer {
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value) {
    throw new BenchmarkError(400, "invalid_request", "File content is not valid base64.");
  }
  return bytes;
}

async function listCaseIds(benchDir: string): Promise<string[]> {
  const entries = await readdir(benchDir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("CASE-"))
    .map((entry) => entry.name)
    .sort();
}

async function readCaseSummary(benchDir: string, caseId: string): Promise<BenchmarkCaseSummary> {
  const caseDir = path.join(benchDir, caseId);
  const statement = await readOptionalText(path.join(caseDir, "statement", "README.md"));
  const rubric = await readOptionalText(path.join(caseDir, "rubric", "README.md"));
  const workspaceDir = path.join(caseDir, "workspace");
  const workspaceFiles: string[] = [];
  if (fs.existsSync(workspaceDir)) {
    const wsStat = await stat(workspaceDir);
    if (wsStat.isDirectory()) {
      await collectRelFiles(workspaceDir, "", workspaceFiles);
    }
  }
  return {
    case_id: caseId,
    statement,
    rubric,
    workspace_files: workspaceFiles.sort(),
  };
}

async function readCaseWorkspace(
  benchDir: string,
  caseId: string,
): Promise<BenchmarkWorkspaceFile[]> {
  const workspaceDir = path.join(benchDir, caseId, "workspace");
  if (!fs.existsSync(workspaceDir)) return [];
  const relFiles: string[] = [];
  await collectRelFiles(workspaceDir, "", relFiles);
  const files: BenchmarkWorkspaceFile[] = [];
  let total = 0;
  for (const rel of relFiles.sort()) {
    const full = path.join(workspaceDir, ...rel.split("/"));
    const info = await stat(full);
    if (!info.isFile()) continue;
    if (info.size > MAX_WORKSPACE_FILE_BYTES || total + info.size > MAX_WORKSPACE_TOTAL_BYTES) {
      const encodedBytes = Math.ceil(info.size / 3) * 4;
      total += encodedBytes;
      files.push({
        rel_path: rel,
        encoding: null,
        content: "",
        bytes: info.size,
        truncated: true,
      });
      continue;
    }
    const bytes = await readFile(full);
    const utf8 = isUtf8(bytes);
    const content = utf8 ? bytes.toString("utf8") : bytes.toString("base64");
    const encodedBytes = Buffer.byteLength(content, "utf8");
    if (total + encodedBytes > MAX_WORKSPACE_TOTAL_BYTES) {
      total += encodedBytes;
      files.push({
        rel_path: rel,
        encoding: null,
        content: "",
        bytes: bytes.length,
        truncated: true,
      });
      continue;
    }
    total += encodedBytes;
    files.push({
      rel_path: rel,
      encoding: utf8 ? "utf8" : "base64",
      content,
      bytes: bytes.length,
    });
  }
  return files;
}

async function readOptionalText(filePath: string): Promise<string> {
  if (!fs.existsSync(filePath)) return "";
  return readFile(filePath, "utf8");
}

async function collectRelFiles(dir: string, prefix: string, out: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await collectRelFiles(path.join(dir, entry.name), rel, out);
    else if (entry.isFile()) out.push(rel);
  }
}
