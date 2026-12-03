import {
  computeSkillBundleSha256,
  RsiError,
  validateAndDecodeSkillBundle,
  type EvalJobAccepted,
  type EvalRunRequest,
  type EvalRunResult,
  type ProofDataCoverage,
  type SkillBundle,
  type SkillBundleFile,
} from "@prismshadow/rsi-protocol";
import type { AdapterClient } from "../../client/adapter-client.js";
import type { BenchmarkStore } from "../../benchmarks/store.js";
import type { DiagnosticCluster, ExperimentDrivers, SideEvalOutput } from "../engine.js";
import type { ExperimentModelClient } from "../model/client.js";

export interface ReferenceDriverDeps {
  adapterClient: Pick<AdapterClient, "pullSkills" | "runEval" | "getEvalJob">;
  benchmarks: Pick<BenchmarkStore, "getCaseDetail">;
  model: ExperimentModelClient;
  pollIntervalMs?: number;
  evalTimeoutMs?: number;
}

interface GraderVerdict {
  score: number;
  reason?: string;
}

interface DiagnosisReply {
  summary: string;
  clusters: Array<{
    label: string;
    severity: "high" | "medium" | "low";
    case_ids: string[];
    evidence_summary: string;
  }>;
}

interface ProposalReply {
  rationale: string;
  files: Array<{ rel_path: string; content: string; encoding?: "utf8" | "base64" }>;
}

function evalCoverage(sessions: number): ProofDataCoverage {
  const available = { available: sessions, partial: 0, unavailable: 0, unknown: 0 };
  const unknown = { available: 0, partial: 0, unavailable: 0, unknown: sessions };
  return {
    sessions,
    excluded_sessions: 0,
    domains: {
      messages: available,
      tool_calls: available,
      skill_usage: unknown,
      subagents: unknown,
      raw_log: unknown,
    },
  };
}

function clampScore(value: unknown): number {
  const score = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(score)) {
    throw new RsiError("unsupported_data", "The grader returned a non-numeric score.", {
      phase: "eval",
    });
  }
  return Math.min(100, Math.max(0, Math.round(score * 100) / 100));
}

function workspaceFiles(
  caseDetail: Awaited<ReturnType<BenchmarkStore["getCaseDetail"]>>,
): SkillBundleFile[] {
  return caseDetail.workspace
    .filter((file) => file.truncated !== true && file.encoding !== null)
    .map((file) => ({
      rel_path: file.rel_path,
      encoding: file.encoding!,
      content: file.content,
    }));
}

async function waitForEvalJob(
  deps: ReferenceDriverDeps,
  source: Parameters<AdapterClient["getEvalJob"]>[0],
  accepted: EvalJobAccepted,
): Promise<EvalRunResult> {
  const pollMs = deps.pollIntervalMs ?? 500;
  const deadline = Date.now() + (deps.evalTimeoutMs ?? 600_000);
  for (;;) {
    const job = await deps.adapterClient.getEvalJob(source, accepted.job_id);
    if (job.state === "completed") {
      if (job.result === undefined) {
        throw new RsiError("source_unavailable", "The eval job completed without a result.", {
          phase: "eval",
        });
      }
      return job.result;
    }
    if (job.state === "failed" || job.state === "timeout") {
      throw new RsiError(
        "source_unavailable",
        `The eval job ended in ${job.state}: ${job.error?.message ?? "no error detail"}`,
        { phase: "eval" },
      );
    }
    if (Date.now() > deadline) {
      throw new RsiError("source_unavailable", "Timed out waiting for the eval job.", {
        phase: "eval",
      });
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

async function runEval(
  deps: ReferenceDriverDeps,
  source: Parameters<AdapterClient["runEval"]>[0],
  request: EvalRunRequest,
): Promise<EvalRunResult> {
  const accepted = await deps.adapterClient.runEval(source, { ...request, async: true });
  if ("job_id" in accepted) return waitForEvalJob(deps, source, accepted);
  return accepted;
}

export function createReferenceExperimentDrivers(
  deps: ReferenceDriverDeps,
): Partial<ExperimentDrivers> {
  return {
    async evaluateSide(ctx) {
      if (ctx.experiment.evalEnvironment !== "target_harness") {
        throw new RsiError(
          "unsupported_capability",
          "The reference driver only runs target_harness evaluation; platform_mirror needs the platform runner.",
          { phase: "eval" },
        );
      }
      if (!ctx.source.connectionModes.includes("pull")) {
        throw new RsiError(
          "unsupported_capability",
          "A push-only source cannot run target_harness evaluation; use platform_mirror.",
          { phase: "eval" },
        );
      }
      const runsPerCase = ctx.experiment.runsPerCase;
      let bundle: SkillBundle | null = null;
      if (ctx.side === "candidate") {
        bundle = ctx.skillBundle ?? null;
      } else {
        try {
          const pulled = await deps.adapterClient.pullSkills(ctx.source, {
            ...(ctx.source.agentId !== null ? { agent_id: ctx.source.agentId } : {}),
            names: [ctx.experiment.skillName],
          });
          bundle = pulled.skills.find((skill) => skill.name === ctx.experiment.skillName) ?? null;
        } catch (err) {
          if (!(err instanceof RsiError) || (err.code as string) !== "skill_not_found") throw err;
        }
      }

      const caseScores: SideEvalOutput["case_scores"] = [];
      for (const caseInput of ctx.cases) {
        const detail = await deps.benchmarks.getCaseDetail(
          ctx.experiment.projectId,
          ctx.experiment.benchmarkId,
          caseInput.case_id,
        );
        const runs: SideEvalOutput["case_scores"][number]["runs"] = [];
        for (let run = 0; run < runsPerCase; run += 1) {
          const result = await runEval(deps, ctx.source, {
            case_id: caseInput.case_id,
            prompt: detail.case.statement,
            workspace_files: workspaceFiles(detail),
            candidate_skills: bundle === null ? [] : [bundle],
          });
          if (result.status !== "completed") {
            throw new RsiError(
              "source_unavailable",
              `Evaluation of ${caseInput.case_id} ended in ${result.status}.`,
              { phase: "eval" },
            );
          }
          const verdict = await deps.model.completeJson<GraderVerdict>({
            system:
              'You are a strict benchmark grader. Return ONLY JSON {"score": <number 0..100>, "reason": <string>}.',
            user: JSON.stringify({
              case_id: caseInput.case_id,
              statement: detail.case.statement,
              rubric: detail.case.rubric,
              final_output: result.final_output ?? null,
              artifacts: result.artifacts,
            }),
          });
          runs.push({
            score: clampScore(verdict.score),
            cost: result.cost_usd ?? null,
            duration_ms: result.duration_ms,
            session_id: result.session_id,
          });
        }
        const score =
          Math.round((runs.reduce((sum, run) => sum + run.score, 0) / runs.length) * 100) / 100;
        caseScores.push({
          case_id: caseInput.case_id,
          score,
          cost: runs.reduce((sum, run) => sum + (run.cost ?? 0), 0),
          duration_ms: runs.reduce((sum, run) => sum + run.duration_ms, 0),
          runs,
        });
        ctx.onCaseDone?.(caseInput.case_id, score);
      }

      const score =
        caseScores.length === 0
          ? 0
          : Math.round(
              (caseScores.reduce((sum, item) => sum + item.score, 0) / caseScores.length) * 100,
            ) / 100;
      return {
        agent_state_version: bundle?.content_sha256 ?? "absent",
        case_scores: caseScores,
        metrics: {
          score,
          cost_usd: caseScores.reduce((sum, item) => sum + (item.cost ?? 0), 0),
          duration_ms: caseScores.reduce((sum, item) => sum + item.duration_ms, 0),
          tokens: { input: 0, output: 0 },
        },
        data_coverage: evalCoverage(caseScores.reduce((sum, item) => sum + item.runs.length, 0)),
        summary_title: `${ctx.splitName} ${ctx.side} round ${ctx.round}`,
      };
    },

    async diagnoseDefects(ctx) {
      const statements = new Map<string, { statement: string; rubric: string }>();
      for (const caseScore of ctx.baselineEval.case_scores) {
        const detail = await deps.benchmarks.getCaseDetail(
          ctx.experiment.projectId,
          ctx.experiment.benchmarkId,
          caseScore.case_id,
        );
        statements.set(caseScore.case_id, {
          statement: detail.case.statement,
          rubric: detail.case.rubric,
        });
      }
      const reply = await deps.model.completeJson<DiagnosisReply>({
        system:
          'You diagnose benchmark failures. Return ONLY JSON {"summary": <string>, "clusters": [{"label": <string>, "severity": "high"|"medium"|"low", "case_ids": [<string>], "evidence_summary": <string>}]}.',
        user: JSON.stringify({
          cases: ctx.baselineEval.case_scores.map((item) => ({
            ...item,
            ...statements.get(item.case_id),
          })),
        }),
      });
      const clusters: DiagnosticCluster[] = (reply.clusters ?? []).map((cluster, index) => ({
        cluster_id: `cluster-r${ctx.round}-${index + 1}`,
        label: String(cluster.label),
        severity: cluster.severity,
        case_ids: cluster.case_ids.filter((caseId) => statements.has(caseId)),
        evidence_summary: String(cluster.evidence_summary),
      }));
      return { clusters, summary: String(reply.summary) };
    },

    async proposeCandidate(ctx) {
      const reply = await deps.model.completeJson<ProposalReply>({
        system:
          'You improve a Skill. Return ONLY JSON {"rationale": <string>, "files": [{"rel_path": <string>, "content": <string>, "encoding": "utf8"|"base64"}]}.',
        user: JSON.stringify({
          skill_name: ctx.experiment.skillName,
          current_files: ctx.baseBundle?.files ?? [],
          clusters: ctx.clusters,
        }),
      });
      if (!Array.isArray(reply.files) || reply.files.length === 0) {
        throw new RsiError("skill_invalid_format", "The model returned no Skill files.", {
          phase: "push",
        });
      }
      const files = reply.files.map((file) => {
        if (typeof file.rel_path !== "string" || typeof file.content !== "string") {
          throw new RsiError("skill_invalid_format", "The model returned an invalid Skill file.", {
            phase: "push",
          });
        }
        const encoding: "utf8" | "base64" = file.encoding === "base64" ? "base64" : "utf8";
        return { rel_path: file.rel_path, content: file.content, encoding };
      });
      const content_sha256 = computeSkillBundleSha256(
        files.map((file) => ({
          rel_path: file.rel_path,
          bytes: Buffer.from(file.content, file.encoding),
        })),
      );
      const skillBundle: SkillBundle = {
        name: ctx.experiment.skillName,
        kind: "skill",
        content_sha256,
        files,
      };
      const decoded = validateAndDecodeSkillBundle(skillBundle);
      if (!decoded.ok) {
        throw new RsiError(
          "skill_invalid_format",
          `The proposed Skill bundle is invalid: ${decoded.reason}.`,
          { phase: "push" },
        );
      }
      return { skill_bundle: skillBundle, rationale: String(reply.rationale) };
    },
  };
}
