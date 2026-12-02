import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { computeBenchmarkContentSha256, relPathProblem } from "@prismshadow/rsi-protocol";

export const BENCHMARK_MANIFEST = "benchmark_config.toml";
export const SCOREBOARD_FILE = "scoreboard.yaml";
export const RSI_SIDECAR_DIR = ".rsi";

export type BenchmarkStatus = "draft" | "published" | "failed";
export type BenchmarkOriginKind = "builtin" | "manual" | "agent" | "git" | "zip";

export interface BenchmarkOrigin {
  kind: BenchmarkOriginKind;
  url?: string;
  ref?: string;
  path?: string;
  imported_at?: string;
}

export interface BenchmarkManifest {
  id: string;
  title: string;
  titleZh?: string;
  description?: string;
  descriptionZh?: string;
  version?: string;
  lastUpdate?: string;
  author?: {
    name: string;
    email?: string;
    homepage?: string;
  };
  dataUrl?: string;
  references?: string[];
  status: BenchmarkStatus;
  runs?: number;
  origin?: BenchmarkOrigin;
}

export interface BenchmarkRunScore {
  score: number;
  cost: number | null;
  durationMs: number;
  sessionId: string;
}

export interface BenchmarkCaseScore {
  case: string;
  score: number;
  cost: number | null;
  durationMs: number;
  runs: BenchmarkRunScore[];
}

export interface BenchmarkScoreboardEvaluation {
  time: string;
  agentId: string | null;
  summaryTitle?: string;
  summary?: string;
  modelId: string;
  provider: string;
  thinkingLevel: string;
  version: number | string;
  score: number;
  cost: number | null;
  durationMs: number;
  cases: BenchmarkCaseScore[];
}

export class BenchmarkError extends Error {
  readonly name = "BenchmarkError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const BENCHMARK_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const EXEC_SCRIPT_EXT = /\.(?:mjs|js|cjs|ts|mts|cts|sh|bash|ps1|bat|cmd|py)$/i;
const ORIGIN_KINDS: readonly BenchmarkOriginKind[] = ["builtin", "manual", "agent", "git", "zip"];

export function isValidBenchmarkId(id: string): boolean {
  return BENCHMARK_ID_PATTERN.test(id) && !id.includes("..");
}

export function assertNoExecutableEvaluator(relPath: string): void {
  if (
    typeof relPath !== "string" ||
    relPath === "" ||
    relPath.includes("\\") ||
    relPath.startsWith("/") ||
    relPath.includes("\0")
  ) {
    throw new BenchmarkError(
      400,
      "invalid_request",
      `Invalid benchmark file path ${JSON.stringify(relPath)}.`,
    );
  }
  const normalized = relPath.replace(/\/+/g, "/");
  const segments = normalized.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new BenchmarkError(
      400,
      "invalid_request",
      `Path traversal is not allowed in ${JSON.stringify(relPath)}.`,
    );
  }
  const problem = relPathProblem(normalized);
  if (problem !== null) {
    throw new BenchmarkError(
      400,
      "invalid_request",
      `Invalid benchmark file path ${JSON.stringify(relPath)}: ${problem}.`,
    );
  }

  const base = segments[segments.length - 1]!.toLowerCase();
  const inEvalDir = segments.some((s) => s.toLowerCase() === "eval");
  if (base.startsWith("run_eval.") || base === "run_eval") {
    throw new BenchmarkError(
      400,
      "executable_evaluator_forbidden",
      `Executable evaluator script ${JSON.stringify(relPath)} is forbidden.`,
    );
  }
  if (inEvalDir && EXEC_SCRIPT_EXT.test(base)) {
    throw new BenchmarkError(
      400,
      "executable_evaluator_forbidden",
      `Executable script under eval/ (${JSON.stringify(relPath)}) is forbidden.`,
    );
  }
}

export function checkBenchmarkManifest(manifest: BenchmarkManifest): void {
  if (!isValidBenchmarkId(manifest.id)) {
    throw new BenchmarkError(400, "benchmark_manifest_invalid", "Manifest id is invalid.");
  }
  if (manifest.title.trim() === "" || manifest.title.length > 200) {
    throw new BenchmarkError(
      400,
      "benchmark_manifest_invalid",
      "Manifest title must be 1-200 characters.",
    );
  }
  if (manifest.description !== undefined && manifest.description.length > 2000) {
    throw new BenchmarkError(
      400,
      "benchmark_manifest_invalid",
      "Manifest description exceeds 2000 characters.",
    );
  }
  if (manifest.descriptionZh !== undefined && manifest.descriptionZh.length > 2000) {
    throw new BenchmarkError(
      400,
      "benchmark_manifest_invalid",
      "Manifest description_zh exceeds 2000 characters.",
    );
  }
  if (
    manifest.status !== "draft" &&
    manifest.status !== "published" &&
    manifest.status !== "failed"
  ) {
    throw new BenchmarkError(400, "benchmark_manifest_invalid", "Manifest status is invalid.");
  }
  if (
    manifest.runs !== undefined &&
    (!Number.isInteger(manifest.runs) || manifest.runs < 1 || manifest.runs > 1000)
  ) {
    throw new BenchmarkError(
      400,
      "benchmark_manifest_invalid",
      "Manifest runs must be an integer 1..1000.",
    );
  }
}

export function parseBenchmarkManifestToml(text: string, dirId: string): BenchmarkManifest {
  let section = "";
  const root: Record<string, unknown> = {};
  const tables: Record<string, Record<string, unknown>> = {};

  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim();
    if (line === "") continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim();
      if (!tables[section]) tables[section] = {};
      continue;
    }
    const eq = line.indexOf("=");
    if (eq === -1) {
      throw new BenchmarkError(400, "benchmark_manifest_invalid", `Malformed TOML line: ${line}`);
    }
    const key = line.slice(0, eq).trim();
    const valRaw = line.slice(eq + 1).trim();
    const value = parseTomlValue(valRaw);
    if (section === "") root[key] = value;
    else tables[section]![key] = value;
  }

  const id = typeof root.id === "string" && root.id !== "" ? root.id : dirId;
  if (id !== dirId) {
    throw new BenchmarkError(
      400,
      "benchmark_id_mismatch",
      `Manifest id ${id} does not match ${dirId}.`,
    );
  }
  const title = typeof root.title === "string" && root.title.trim() !== "" ? root.title : dirId;
  const rawStatus = root.status;
  const status: BenchmarkStatus =
    rawStatus === "draft" || rawStatus === "failed" ? rawStatus : "published";
  const runs = typeof root.runs === "number" ? root.runs : undefined;

  let origin: BenchmarkOrigin | undefined;
  const rawOrigin = tables.origin;
  if (rawOrigin !== undefined && typeof rawOrigin.kind === "string") {
    if (!ORIGIN_KINDS.includes(rawOrigin.kind as BenchmarkOriginKind)) {
      throw new BenchmarkError(
        400,
        "benchmark_manifest_invalid",
        `Invalid origin.kind ${rawOrigin.kind}.`,
      );
    }
    origin = {
      kind: rawOrigin.kind as BenchmarkOriginKind,
      ...(typeof rawOrigin.url === "string" ? { url: rawOrigin.url } : {}),
      ...(typeof rawOrigin.ref === "string" ? { ref: rawOrigin.ref } : {}),
      ...(typeof rawOrigin.path === "string" ? { path: rawOrigin.path } : {}),
      ...(typeof rawOrigin.imported_at === "string" ? { imported_at: rawOrigin.imported_at } : {}),
    };
  }

  let author: BenchmarkManifest["author"];
  const rawAuthor = tables.author;
  if (rawAuthor !== undefined && typeof rawAuthor.name === "string") {
    author = {
      name: rawAuthor.name,
      ...(typeof rawAuthor.email === "string" ? { email: rawAuthor.email } : {}),
      ...(typeof rawAuthor.homepage === "string" ? { homepage: rawAuthor.homepage } : {}),
    };
  }

  const manifest: BenchmarkManifest = {
    id,
    title,
    ...(typeof root.title_zh === "string" ? { titleZh: root.title_zh } : {}),
    ...(typeof root.description === "string" && root.description !== ""
      ? { description: root.description }
      : {}),
    ...(typeof root.description_zh === "string" && root.description_zh !== ""
      ? { descriptionZh: root.description_zh }
      : {}),
    ...(typeof root.version === "string" ? { version: root.version } : {}),
    ...(typeof root.last_update === "string" ? { lastUpdate: root.last_update } : {}),
    ...(author !== undefined ? { author } : {}),
    ...(typeof root.data_url === "string" ? { dataUrl: root.data_url } : {}),
    ...(Array.isArray(root.references)
      ? { references: root.references.filter((x): x is string => typeof x === "string") }
      : {}),
    status,
    ...(runs !== undefined ? { runs } : {}),
    ...(origin !== undefined ? { origin } : {}),
  };
  checkBenchmarkManifest(manifest);
  return manifest;
}

export function serializeBenchmarkManifestToml(manifest: BenchmarkManifest): string {
  checkBenchmarkManifest(manifest);
  const lines: string[] = [`id = ${tomlStr(manifest.id)}`, `title = ${tomlStr(manifest.title)}`];
  if (manifest.titleZh !== undefined) lines.push(`title_zh = ${tomlStr(manifest.titleZh)}`);
  if (manifest.description !== undefined)
    lines.push(`description = ${tomlStr(manifest.description)}`);
  if (manifest.descriptionZh !== undefined) {
    lines.push(`description_zh = ${tomlStr(manifest.descriptionZh)}`);
  }
  if (manifest.version !== undefined) lines.push(`version = ${tomlStr(manifest.version)}`);
  if (manifest.lastUpdate !== undefined)
    lines.push(`last_update = ${tomlStr(manifest.lastUpdate)}`);
  if (manifest.dataUrl !== undefined) lines.push(`data_url = ${tomlStr(manifest.dataUrl)}`);
  if (manifest.references !== undefined) {
    lines.push(`references = [${manifest.references.map(tomlStr).join(", ")}]`);
  }
  lines.push(`status = ${tomlStr(manifest.status)}`);
  if (manifest.runs !== undefined) lines.push(`runs = ${manifest.runs}`);
  if (manifest.author !== undefined) {
    lines.push("", "[author]", `name = ${tomlStr(manifest.author.name)}`);
    if (manifest.author.email !== undefined)
      lines.push(`email = ${tomlStr(manifest.author.email)}`);
    if (manifest.author.homepage !== undefined) {
      lines.push(`homepage = ${tomlStr(manifest.author.homepage)}`);
    }
  }
  if (manifest.origin !== undefined) {
    lines.push("", "[origin]", `kind = ${tomlStr(manifest.origin.kind)}`);
    if (manifest.origin.url !== undefined) lines.push(`url = ${tomlStr(manifest.origin.url)}`);
    if (manifest.origin.ref !== undefined) lines.push(`ref = ${tomlStr(manifest.origin.ref)}`);
    if (manifest.origin.path !== undefined) lines.push(`path = ${tomlStr(manifest.origin.path)}`);
    if (manifest.origin.imported_at !== undefined) {
      lines.push(`imported_at = ${tomlStr(manifest.origin.imported_at)}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function emptyScoreboardYaml(): string {
  return "evaluations: []\n";
}

export function appendScoreboardYaml(
  existingText: string,
  evaluation: BenchmarkScoreboardEvaluation,
): string {
  const existing = parseScoreboardYaml(existingText);
  return serializeScoreboardYaml([...existing, evaluation]);
}

export function parseScoreboardYaml(text: string): BenchmarkScoreboardEvaluation[] {
  const lines = text.split(/\r?\n/);
  const result: BenchmarkScoreboardEvaluation[] = [];
  let inEvaluations = false;
  let currentEval: Record<string, unknown> | null = null;
  let currentCases: BenchmarkCaseScore[] = [];
  let currentCase: Record<string, unknown> | null = null;
  let currentRuns: BenchmarkRunScore[] = [];
  let currentRun: Record<string, unknown> | null = null;

  const flushRun = () => {
    if (currentRun === null) return;
    currentRuns.push({
      score: Number(currentRun.score ?? 0),
      cost:
        currentRun.cost === null || currentRun.cost === undefined ? null : Number(currentRun.cost),
      durationMs: Number(currentRun.duration_ms ?? 0),
      sessionId: String(currentRun.session_id ?? ""),
    });
    currentRun = null;
  };
  const flushCase = () => {
    flushRun();
    if (currentCase === null) return;
    currentCases.push({
      case: String(currentCase.case ?? ""),
      score: Number(currentCase.score ?? 0),
      cost:
        currentCase.cost === null || currentCase.cost === undefined
          ? null
          : Number(currentCase.cost),
      durationMs: Number(currentCase.duration_ms ?? 0),
      runs: currentRuns,
    });
    currentCase = null;
    currentRuns = [];
  };
  const flushEval = () => {
    flushCase();
    if (currentEval === null) return;
    result.push({
      time: String(currentEval.time ?? ""),
      agentId:
        currentEval.agent_id === null || currentEval.agent_id === undefined
          ? null
          : String(currentEval.agent_id),
      ...(typeof currentEval.summary_title === "string"
        ? { summaryTitle: currentEval.summary_title }
        : {}),
      ...(typeof currentEval.summary === "string" ? { summary: currentEval.summary } : {}),
      modelId: String(currentEval.model_id ?? ""),
      provider: String(currentEval.provider ?? ""),
      thinkingLevel: String(currentEval.thinking_level ?? ""),
      version:
        typeof currentEval.version === "number"
          ? currentEval.version
          : String(currentEval.version ?? ""),
      score: Number(currentEval.score ?? 0),
      cost:
        currentEval.cost === null || currentEval.cost === undefined
          ? null
          : Number(currentEval.cost),
      durationMs: Number(currentEval.duration_ms ?? 0),
      cases: currentCases,
    });
    currentEval = null;
    currentCases = [];
  };

  for (const line of lines) {
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    const indent = line.search(/\S/);
    const trimmed = line.trim();
    if (indent === 0) {
      if (trimmed === "evaluations:" || trimmed === "evaluations: []") {
        inEvaluations = true;
        continue;
      }
      inEvaluations = false;
      continue;
    }
    if (!inEvaluations) continue;

    if (indent === 2 && trimmed.startsWith("- ")) {
      flushEval();
      currentEval = {};
      const rest = trimmed.slice(2).trim();
      if (rest !== "") assignYamlKV(currentEval, rest);
      continue;
    }
    if (indent === 4 && currentEval !== null) {
      if (trimmed === "cases:" || trimmed === "cases: []") continue;
      assignYamlKV(currentEval, trimmed);
      continue;
    }
    if (indent === 6 && trimmed.startsWith("- ")) {
      flushCase();
      currentCase = {};
      const rest = trimmed.slice(2).trim();
      if (rest !== "") assignYamlKV(currentCase, rest);
      continue;
    }
    if (indent === 8 && currentCase !== null) {
      if (trimmed === "runs:" || trimmed === "runs: []") continue;
      assignYamlKV(currentCase, trimmed);
      continue;
    }
    if (indent === 10 && trimmed.startsWith("- ")) {
      flushRun();
      currentRun = {};
      const rest = trimmed.slice(2).trim();
      if (rest !== "") assignYamlKV(currentRun, rest);
      continue;
    }
    if (indent === 12 && currentRun !== null) {
      assignYamlKV(currentRun, trimmed);
    }
  }
  flushEval();
  return result;
}

export function serializeScoreboardYaml(
  evaluations: readonly BenchmarkScoreboardEvaluation[],
): string {
  if (evaluations.length === 0) return emptyScoreboardYaml();
  const lines: string[] = ["evaluations:"];
  for (const ev of evaluations) {
    lines.push(`  - time: ${yamlScalar(ev.time)}`);
    lines.push(`    agent_id: ${yamlScalar(ev.agentId)}`);
    lines.push(`    version: ${yamlScalar(ev.version)}`);
    lines.push(`    provider: ${yamlScalar(ev.provider)}`);
    lines.push(`    model_id: ${yamlScalar(ev.modelId)}`);
    lines.push(`    thinking_level: ${yamlScalar(ev.thinkingLevel)}`);
    if (ev.summaryTitle !== undefined) {
      lines.push(`    summary_title: ${yamlScalar(ev.summaryTitle)}`);
    }
    if (ev.summary !== undefined) {
      lines.push(`    summary: ${yamlScalar(ev.summary)}`);
    }
    lines.push(`    score: ${ev.score}`);
    lines.push(`    cost: ${ev.cost === null ? "null" : ev.cost}`);
    lines.push(`    duration_ms: ${Math.round(ev.durationMs)}`);
    if (ev.cases.length === 0) {
      lines.push("    cases: []");
      continue;
    }
    lines.push("    cases:");
    for (const c of ev.cases) {
      lines.push(`      - case: ${yamlScalar(c.case)}`);
      lines.push(`        score: ${c.score}`);
      lines.push(`        cost: ${c.cost === null ? "null" : c.cost}`);
      lines.push(`        duration_ms: ${Math.round(c.durationMs)}`);
      if (c.runs.length === 0) {
        lines.push("        runs: []");
        continue;
      }
      lines.push("        runs:");
      for (const r of c.runs) {
        lines.push(`          - score: ${r.score}`);
        lines.push(`            cost: ${r.cost === null ? "null" : r.cost}`);
        lines.push(`            duration_ms: ${Math.round(r.durationMs)}`);
        lines.push(`            session_id: ${yamlScalar(r.sessionId)}`);
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

export async function hashBenchmarkDirectory(benchDir: string): Promise<string> {
  const files: Array<{ rel_path: string; bytes: Uint8Array }> = [];
  const walk = async (dir: string, relPrefix: string): Promise<void> => {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      const rel = relPrefix === "" ? entry.name : `${relPrefix}/${entry.name}`;
      const stat = await lstat(abs);
      if (stat.isSymbolicLink()) {
        throw new BenchmarkError(
          400,
          "invalid_request",
          `Symlink ${rel} is not permitted in a Benchmark.`,
        );
      }
      if (stat.isDirectory()) {
        await walk(abs, rel);
      } else if (stat.isFile()) {
        files.push({ rel_path: rel, bytes: await readFile(abs) });
      }
    }
  };
  await walk(benchDir, "");
  return computeBenchmarkContentSha256(files);
}

function stripTomlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inDouble && ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === "#" && !inSingle && !inDouble) return line.slice(0, i);
  }
  return line;
}

function parseTomlValue(raw: string): unknown {
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    if (raw.startsWith('"')) return JSON.parse(raw);
    return raw.slice(1, -1);
  }
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?\d+$/.test(raw)) return Number(raw);
  if (raw.startsWith("[") && raw.endsWith("]")) {
    const inner = raw.slice(1, -1).trim();
    if (inner === "") return [];
    return inner.split(",").map((item) => parseTomlValue(item.trim()));
  }
  return raw;
}

function tomlStr(value: string): string {
  return JSON.stringify(value);
}

function assignYamlKV(target: Record<string, unknown>, line: string): void {
  const colon = line.indexOf(":");
  if (colon === -1) return;
  const key = line.slice(0, colon).trim();
  const rawVal = line.slice(colon + 1).trim();
  target[key] = parseYamlScalar(rawVal);
}

function parseYamlScalar(raw: string): unknown {
  if (raw === "null" || raw === "~" || raw === "") return null;
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  if (raw.startsWith('"') && raw.endsWith('"')) return JSON.parse(raw);
  if (raw.startsWith("'") && raw.endsWith("'")) return raw.slice(1, -1).replaceAll("''", "'");
  return raw;
}

function yamlScalar(value: string | number | null): string {
  if (value === null) return "null";
  if (typeof value === "number") return String(value);
  return JSON.stringify(value);
}
