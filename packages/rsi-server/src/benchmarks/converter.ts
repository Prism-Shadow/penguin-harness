import {
  assertNoExecutableEvaluator,
  BENCHMARK_MANIFEST,
  BenchmarkError,
  isValidBenchmarkId,
  serializeBenchmarkManifestToml,
  type BenchmarkManifest,
} from "./format.js";

export interface BenchmarkFileInput {
  rel_path: string;
  encoding?: "utf8" | "base64";
  content: string;
}

export interface Pr48LegacyPayload {
  benchmark?: {
    id?: unknown;
    title?: unknown;
    description?: unknown;
    version?: unknown;
    runs?: unknown;
    eval_script?: unknown;
    run_eval?: unknown;
  };
  cases?: Array<{
    id?: unknown;
    title?: unknown;
    prompt?: unknown;
    statement?: unknown;
    rubric?: unknown;
    eval_script?: unknown;
    run_eval?: unknown;
    workspace_files?: readonly BenchmarkFileInput[];
    files?: readonly BenchmarkFileInput[];
  }>;
  files?: readonly BenchmarkFileInput[];
}

export interface DecodedBenchmarkFile {
  rel_path: string;
  bytes: Buffer;
}

const SLUG_SAFE = /[^A-Za-z0-9_-]+/g;
const EXECUTABLE_KEYS = new Set(["eval_script", "run_eval", "evaluator_script", "script"]);

function hasForbiddenExecutableField(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = hasForbiddenExecutableField(item);
      if (hit !== null) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value)) {
    if (EXECUTABLE_KEYS.has(k) && v !== undefined && v !== null && v !== "") return k;
    const nested = hasForbiddenExecutableField(v);
    if (nested !== null) return nested;
  }
  return null;
}

function slugifyCaseSuffix(raw: string): string {
  const cleaned = raw.replace(SLUG_SAFE, "-").replace(/^-+|-+$/g, "");
  return cleaned === "" ? "case" : cleaned.slice(0, 48);
}

function caseDirName(index: number, rawId: string): string {
  if (/^CASE-\d+-[A-Za-z0-9_-]+$/.test(rawId)) return rawId;
  const num = String(index + 1).padStart(3, "0");
  return `CASE-${num}-${slugifyCaseSuffix(rawId)}`;
}

/**
 * PR #48 scores/weights live on 0..1 whereas official format enforces 0..100.
 * Scale values in [0, 1] by 100 while preserving explicit 0..100 values when > 1.
 */
export function normalizePr48ScoreTo100(score: number): number {
  if (!Number.isFinite(score) || score < 0) return 0;
  if (score <= 1) return Math.round(score * 10000) / 100;
  if (score > 100) return 100;
  return Math.round(score * 100) / 100;
}

function decodeInputFile(file: BenchmarkFileInput): Buffer {
  return file.encoding === "base64"
    ? Buffer.from(file.content, "base64")
    : Buffer.from(file.content, "utf8");
}

function formatConvertedRubric(caseTitle: string, rubric: unknown): string {
  const lines = [`# Scoring rubric for ${caseTitle} (max 100 points)`, ""];
  if (typeof rubric === "string" && rubric.trim() !== "") {
    lines.push(rubric.trim());
    return `${lines.join("\n")}\n`;
  }
  if (typeof rubric === "object" && rubric !== null && !Array.isArray(rubric)) {
    const obj = rubric as Record<string, unknown>;
    const criteria = Array.isArray(obj.criteria)
      ? obj.criteria
      : Array.isArray(obj.items)
        ? obj.items
        : null;
    if (criteria !== null && criteria.length > 0) {
      const rawWeights = criteria.map((item) => {
        if (typeof item !== "object" || item === null) return 1;
        const rec = item as Record<string, unknown>;
        const w =
          typeof rec.weight === "number"
            ? rec.weight
            : typeof rec.points === "number"
              ? rec.points
              : typeof rec.max_score === "number"
                ? rec.max_score
                : 1;
        return w > 0 ? w : 1;
      });
      const totalWeight = rawWeights.reduce((acc, w) => acc + w, 0) || 1;
      const scaleTo100 = totalWeight <= 1.0001 || totalWeight !== 100;
      criteria.forEach((item, idx) => {
        const rec = (typeof item === "object" && item !== null ? item : {}) as Record<
          string,
          unknown
        >;
        const desc =
          typeof rec.description === "string"
            ? rec.description
            : typeof rec.criterion === "string"
              ? rec.criterion
              : typeof rec.name === "string"
                ? rec.name
                : `Criterion ${idx + 1}`;
        const pts = scaleTo100
          ? Math.round((rawWeights[idx]! / totalWeight) * 10000) / 100
          : rawWeights[idx]!;
        lines.push(`- ${pts} pts: ${desc}`);
      });
      return `${lines.join("\n")}\n`;
    }
    lines.push(
      "Score on 0..100 scale based on benchmark rubric:",
      "",
      "```json",
      JSON.stringify(obj, null, 2),
      "```",
    );
    return `${lines.join("\n")}\n`;
  }
  lines.push("- 100 pts: Satisfy all statement requirements accurately.");
  return `${lines.join("\n")}\n`;
}

export function convertPr48BenchmarkToOfficial(
  payload: Pr48LegacyPayload,
  nowIso: string,
): { benchmarkId: string; manifest: BenchmarkManifest; files: DecodedBenchmarkFile[] } {
  const forbiddenField = hasForbiddenExecutableField(payload);
  if (forbiddenField !== null) {
    throw new BenchmarkError(
      400,
      "executable_evaluator_forbidden",
      `Executable evaluator field ${JSON.stringify(forbiddenField)} is forbidden; convert rubric to declarative markdown instead.`,
    );
  }
  if (Array.isArray(payload.files)) {
    for (const file of payload.files) assertNoExecutableEvaluator(file.rel_path);
  }

  const b = payload.benchmark;
  if (typeof b !== "object" || b === null) {
    throw new BenchmarkError(
      400,
      "invalid_request",
      "pr48_legacy payload requires a benchmark object.",
    );
  }
  const benchmarkId = typeof b.id === "string" ? b.id.trim() : "";
  if (!isValidBenchmarkId(benchmarkId)) {
    throw new BenchmarkError(400, "invalid_request", "benchmark.id is missing or invalid.");
  }
  const title = typeof b.title === "string" && b.title.trim() !== "" ? b.title.trim() : benchmarkId;
  const description =
    typeof b.description === "string" && b.description.trim() !== ""
      ? b.description.trim()
      : undefined;
  const version =
    typeof b.version === "string" && b.version.trim() !== "" ? b.version.trim() : undefined;
  const rawRuns = typeof b.runs === "number" && Number.isInteger(b.runs) ? b.runs : 2;
  const runs = Math.max(2, Math.min(1000, rawRuns));

  if (!Array.isArray(payload.cases) || payload.cases.length === 0) {
    throw new BenchmarkError(
      400,
      "invalid_request",
      "pr48_legacy payload requires at least one case.",
    );
  }

  const manifest: BenchmarkManifest = {
    id: benchmarkId,
    title,
    ...(description !== undefined ? { description } : {}),
    ...(version !== undefined ? { version } : {}),
    status: "published",
    runs,
    origin: {
      kind: "zip",
      imported_at: nowIso,
    },
  };

  const outFiles: DecodedBenchmarkFile[] = [
    {
      rel_path: BENCHMARK_MANIFEST,
      bytes: Buffer.from(serializeBenchmarkManifestToml(manifest), "utf8"),
    },
  ];

  payload.cases.forEach((caseItem, idx) => {
    const rawCaseId = typeof caseItem.id === "string" ? caseItem.id.trim() : `case-${idx + 1}`;
    const caseDir = caseDirName(idx, rawCaseId);
    const caseTitle =
      typeof caseItem.title === "string" && caseItem.title.trim() !== ""
        ? caseItem.title.trim()
        : caseDir;
    const statementText =
      typeof caseItem.statement === "string" && caseItem.statement.trim() !== ""
        ? caseItem.statement.trim()
        : typeof caseItem.prompt === "string" && caseItem.prompt.trim() !== ""
          ? caseItem.prompt.trim()
          : `# ${caseTitle}\n`;

    outFiles.push({
      rel_path: `${caseDir}/statement/README.md`,
      bytes: Buffer.from(`${statementText}\n`, "utf8"),
    });
    outFiles.push({
      rel_path: `${caseDir}/rubric/README.md`,
      bytes: Buffer.from(formatConvertedRubric(caseTitle, caseItem.rubric), "utf8"),
    });

    const extraFiles = [...(caseItem.workspace_files ?? []), ...(caseItem.files ?? [])];
    for (const file of extraFiles) {
      assertNoExecutableEvaluator(file.rel_path);
      const cleanRel = file.rel_path.replace(/^workspace\//, "");
      outFiles.push({
        rel_path: `${caseDir}/workspace/${cleanRel}`,
        bytes: decodeInputFile(file),
      });
    }
  });

  return { benchmarkId, manifest, files: outFiles };
}
