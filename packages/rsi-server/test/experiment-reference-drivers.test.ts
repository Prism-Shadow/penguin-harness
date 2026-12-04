/**
 * Reference experiment drivers over the L2 eval lifecycle and an OpenAI-compatible model:
 * - evaluateSide runs each case/case-run through eval.run and grades the final output.
 * - diagnoseDefects turns the baseline scores into clusters.
 * - proposeCandidate builds a validated SkillBundle from the model's files.
 */
import { describe, expect, it, vi } from "vitest";
import {
  computeSkillBundleSha256,
  EVAL_LIMITS,
  type EvalRunResult,
  type SkillBundle,
} from "@prismshadow/rsi-protocol";
import type { RunEvaluationInput } from "@prismshadow/rsi-eval-cell";
import type { SideEvalOutput } from "../src/experiments/engine.js";
import { createReferenceExperimentDrivers } from "../src/experiments/drivers/reference.js";
import type { ExperimentModelClient } from "../src/experiments/model/client.js";
import type { RsiExperimentRow } from "../src/store/types.js";
import { NOW, source } from "./helpers.js";

function skillBundle(name: string, body: string): SkillBundle {
  const content = `---\nname: ${name}\ndescription: test\n---\n\n${body}\n`;
  return {
    name,
    kind: "skill",
    content_sha256: computeSkillBundleSha256([
      { rel_path: "SKILL.md", bytes: Buffer.from(content, "utf8") },
    ]),
    files: [{ rel_path: "SKILL.md", encoding: "utf8", content }],
  };
}

const platformBackend = {
  kind: "docker" as const,
  command: () => ({ command: "docker", args: [] }),
};

function completedCell(
  sessionId: string,
  workspace_diff?: EvalRunResult["workspace_diff"],
): EvalRunResult {
  return {
    status: "completed",
    session_id: sessionId,
    duration_ms: 100,
    cost_usd: 0.01,
    final_output: "answer",
    artifacts: [],
    candidate_hashes: {},
    ...(workspace_diff !== undefined ? { workspace_diff } : {}),
  };
}

function caseDetail() {
  return {
    benchmark_id: "bench-1",
    case: {
      case_id: "CASE-1",
      statement: "Do the task",
      rubric: "100 pts",
      workspace_files: ["a.txt"],
    },
    workspace: [{ rel_path: "a.txt", encoding: "utf8" as const, content: "x", bytes: 1 }],
    evaluations: [],
  };
}

function experiment(): RsiExperimentRow {
  return {
    expId: "exp-1",
    projectId: "p1",
    sourceId: "src-1",
    agentId: null,
    benchmarkId: "bench-1",
    benchmarkContentSha256: "b".repeat(64),
    skillName: "helper",
    evalEnvironment: "target_harness",
    runsPerCase: 2,
    runtime: { provider: "custom", model_id: "judge", thinking: "medium" },
    gatePolicy: "score_strict",
    splitLocked: false,
    currentRound: 1,
    status: "created",
    state: { rounds: {} },
    etag: "",
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  };
}

function model(overrides: Partial<ExperimentModelClient> = {}): ExperimentModelClient {
  return {
    async completeJson<T>(args: { system: string; user: string }): Promise<T> {
      if (args.system.includes("diagnose")) {
        return {
          summary: "Missing checks",
          clusters: [
            {
              label: "Missing verification",
              severity: "high",
              case_ids: ["CASE-1"],
              evidence_summary: "No final check",
            },
          ],
        } as T;
      }
      if (args.system.includes("improve")) {
        return {
          rationale: "Add a final check",
          files: [{ rel_path: "SKILL.md", content: "---\nname: helper\n---\ncheck\n" }],
        } as T;
      }
      return { score: 80, reason: "ok" } as T;
    },
    ...overrides,
  };
}

describe("reference experiment drivers", () => {
  it("evaluates every case run through eval.run and grades the final output", async () => {
    const baseline = skillBundle("helper", "baseline");
    const runEval = vi.fn(async () => ({ job_id: "job-1", state: "queued" as const }));
    const getEvalJob = vi.fn(async () => ({
      job_id: "job-1",
      state: "completed" as const,
      created_at: NOW.toISOString(),
      updated_at: NOW.toISOString(),
      result: {
        status: "completed" as const,
        session_id: "eval-session",
        duration_ms: 100,
        cost_usd: 0.01,
        final_output: "answer",
        artifacts: [],
        candidate_hashes: {},
      },
    }));
    const pullSkills = vi.fn(async () => ({
      pulled_at: NOW.toISOString(),
      skills: [baseline],
    }));
    const getCaseDetail = vi.fn(async () => ({
      benchmark_id: "bench-1",
      case: {
        case_id: "CASE-1",
        statement: "Do the task",
        rubric: "100 pts",
        workspace_files: ["a.txt"],
      },
      workspace: [{ rel_path: "a.txt", encoding: "utf8" as const, content: "x", bytes: 1 }],
      evaluations: [],
    }));

    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval, getEvalJob, pullSkills } as never,
      benchmarks: { getCaseDetail } as never,
      model: model(),
      pollIntervalMs: 1,
    });
    const onCaseDone = vi.fn();
    const result = (await drivers.evaluateSide!({
      experiment: experiment(),
      source: source("src-1", "p1", { connectionModes: ["push", "pull"] }),
      round: 1,
      splitName: "diagnostic",
      side: "baseline",
      cases: [{ case_id: "CASE-1", statement: "", rubric: "", workspace_files: [] }],
      skillBundle: null,
      onCaseDone,
    })) as SideEvalOutput;

    expect(runEval).toHaveBeenCalledTimes(2);
    expect(pullSkills).toHaveBeenCalledTimes(1);
    expect(result.case_scores[0]?.runs).toHaveLength(2);
    expect(result.case_scores[0]?.score).toBe(80);
    expect(result.metrics.score).toBe(80);
    expect(result.data_coverage.sessions).toBe(2);
    expect(onCaseDone).toHaveBeenCalledWith("CASE-1", 80);
  });

  it("propagates workspace_diff from eval results onto each run", async () => {
    const workspace_diff = {
      changed_paths: ["out.txt"],
      removed_paths: ["gone.txt"],
      output_files: [
        {
          rel_path: "out.txt",
          encoding: "utf8" as const,
          content: "done",
          bytes: 4,
          sha256: "sha256:" + "c".repeat(64),
        },
      ],
    };
    const runEval = vi.fn(async () => ({ job_id: "job-1", state: "queued" as const }));
    const getEvalJob = vi.fn(async () => ({
      job_id: "job-1",
      state: "completed" as const,
      created_at: NOW.toISOString(),
      updated_at: NOW.toISOString(),
      result: completedCell("eval-session", workspace_diff),
    }));
    const drivers = createReferenceExperimentDrivers({
      adapterClient: {
        runEval,
        getEvalJob,
        pullSkills: vi.fn(async () => ({ pulled_at: NOW.toISOString(), skills: [] })),
      } as never,
      benchmarks: { getCaseDetail: vi.fn(async () => caseDetail()) } as never,
      model: model(),
      pollIntervalMs: 1,
    });
    const result = (await drivers.evaluateSide!({
      experiment: { ...experiment(), runsPerCase: 1 },
      source: source("src-1", "p1", { connectionModes: ["push", "pull"] }),
      round: 1,
      splitName: "diagnostic",
      side: "baseline",
      cases: [{ case_id: "CASE-1", statement: "", rubric: "", workspace_files: [] }],
      skillBundle: null,
    })) as SideEvalOutput;
    expect(result.case_scores[0]?.runs[0]?.workspace_diff).toEqual(workspace_diff);
  });

  it("diagnoses baseline failures into clusters", async () => {
    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval: vi.fn(), getEvalJob: vi.fn(), pullSkills: vi.fn() } as never,
      benchmarks: {
        getCaseDetail: async () => ({
          benchmark_id: "bench-1",
          case: { case_id: "CASE-1", statement: "Do", rubric: "100", workspace_files: [] },
          workspace: [],
          evaluations: [],
        }),
      } as never,
      model: model(),
    });
    const reply = await drivers.diagnoseDefects!({
      experiment: experiment(),
      source: source("src-1", "p1", { connectionModes: ["push", "pull"] }),
      round: 1,
      baselineEval: {
        agent_state_version: "v0",
        case_scores: [{ case_id: "CASE-1", score: 40, cost: null, duration_ms: 1, runs: [] }],
        metrics: { score: 40, tokens: { input: 0, output: 0 } },
        data_coverage: {
          sessions: 1,
          excluded_sessions: 0,
          domains: {} as SideEvalOutput["data_coverage"]["domains"],
        },
      },
    });
    expect(reply.clusters).toMatchObject([
      { case_ids: ["CASE-1"], severity: "high", label: "Missing verification" },
    ]);
  });

  it("builds a validated candidate bundle from the model's files", async () => {
    const base = skillBundle("helper", "baseline");
    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval: vi.fn(), getEvalJob: vi.fn(), pullSkills: vi.fn() } as never,
      benchmarks: { getCaseDetail: vi.fn() } as never,
      model: model(),
    });
    const reply = await drivers.proposeCandidate!({
      experiment: experiment(),
      source: source("src-1", "p1", { connectionModes: ["push", "pull"] }),
      round: 1,
      baseBundle: base,
      clusters: [],
    });
    expect(reply.skill_bundle.name).toBe("helper");
    expect(reply.skill_bundle.content_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(reply.rationale).toContain("final check");
  });

  it("refuses target_harness evaluation on a push-only source", async () => {
    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval: vi.fn(), getEvalJob: vi.fn(), pullSkills: vi.fn() } as never,
      benchmarks: { getCaseDetail: vi.fn() } as never,
      model: model(),
    });
    await expect(
      drivers.evaluateSide!({
        experiment: experiment(),
        source: source("src-1", "p1", { connectionModes: ["push"] }),
        round: 1,
        splitName: "diagnostic",
        side: "candidate",
        cases: [],
        skillBundle: skillBundle("helper", "candidate"),
      }),
    ).rejects.toMatchObject({ code: "unsupported_capability" });
  });

  it("runs platform_mirror cases through the shared cell and grades the final output", async () => {
    const candidate = skillBundle("helper", "candidate");
    const runCell = vi.fn(async (input: RunEvaluationInput) =>
      completedCell(`cell-${input.request.case_id}`),
    );
    const pullSkills = vi.fn();
    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval: vi.fn(), getEvalJob: vi.fn(), pullSkills } as never,
      benchmarks: { getCaseDetail: vi.fn(async () => caseDetail()) } as never,
      model: model(),
      platformMirror: {
        stateDir: "C:/rsi-cells",
        backend: platformBackend,
        codexHomeSource: "C:/codex",
        runCell,
      },
    });
    const onCaseDone = vi.fn();
    const result = (await drivers.evaluateSide!({
      experiment: { ...experiment(), evalEnvironment: "platform_mirror" },
      source: source("src-1", "p1", { connectionModes: ["push"] }),
      round: 1,
      splitName: "diagnostic",
      side: "candidate",
      cases: [{ case_id: "CASE-1", statement: "", rubric: "", workspace_files: [] }],
      skillBundle: candidate,
      onCaseDone,
    })) as SideEvalOutput;

    expect(runCell).toHaveBeenCalledTimes(2);
    expect(runCell.mock.calls[0]?.[0]).toMatchObject({
      stateDir: "C:/rsi-cells",
      backend: platformBackend,
      codexHomeSource: "C:/codex",
      request: {
        case_id: "CASE-1",
        prompt: "Do the task",
        timeout_s: EVAL_LIMITS.defaultTimeoutS,
        candidate_skills: [candidate],
        workspace_files: [{ rel_path: "a.txt", encoding: "utf8", content: "x" }],
      },
    });
    expect(pullSkills).not.toHaveBeenCalled();
    expect(result.metrics.score).toBe(80);
    expect(result.agent_state_version).toBe(candidate.content_sha256);
    expect(onCaseDone).toHaveBeenCalledWith("CASE-1", 80);
  });

  it("pulls the baseline Skill for platform_mirror when the source supports pull", async () => {
    const baseline = skillBundle("helper", "baseline");
    const pullSkills = vi.fn(async () => ({ pulled_at: NOW.toISOString(), skills: [baseline] }));
    const runCell = vi.fn(async () => completedCell("cell-baseline"));
    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval: vi.fn(), getEvalJob: vi.fn(), pullSkills } as never,
      benchmarks: { getCaseDetail: vi.fn(async () => caseDetail()) } as never,
      model: model(),
      platformMirror: {
        stateDir: "C:/rsi-cells",
        backend: platformBackend,
        codexHomeSource: "C:/codex",
        runCell,
      },
    });
    await drivers.evaluateSide!({
      experiment: { ...experiment(), evalEnvironment: "platform_mirror" },
      source: source("src-1", "p1", {
        connectionModes: ["push", "pull"],
        endpointUrl: "http://127.0.0.1:7374",
      }),
      round: 1,
      splitName: "diagnostic",
      side: "baseline",
      cases: [{ case_id: "CASE-1", statement: "", rubric: "", workspace_files: [] }],
      skillBundle: null,
    });

    expect(pullSkills).toHaveBeenCalledTimes(1);
    expect(runCell).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({ candidate_skills: [baseline] }),
      }),
    );
  });

  it("fails closed when no platform runner is configured", async () => {
    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval: vi.fn(), getEvalJob: vi.fn(), pullSkills: vi.fn() } as never,
      benchmarks: { getCaseDetail: vi.fn() } as never,
      model: model(),
    });
    await expect(
      drivers.evaluateSide!({
        experiment: { ...experiment(), evalEnvironment: "platform_mirror" },
        source: source("src-1", "p1", { connectionModes: ["push"] }),
        round: 1,
        splitName: "diagnostic",
        side: "candidate",
        cases: [],
        skillBundle: skillBundle("helper", "candidate"),
      }),
    ).rejects.toMatchObject({ code: "unsupported_capability" });
  });

  it("fails closed without an isolation backend", async () => {
    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval: vi.fn(), getEvalJob: vi.fn(), pullSkills: vi.fn() } as never,
      benchmarks: { getCaseDetail: vi.fn() } as never,
      model: model(),
      platformMirror: {
        stateDir: "C:/rsi-cells",
        backend: null,
        codexHomeSource: "C:/codex",
      },
    });
    await expect(
      drivers.evaluateSide!({
        experiment: { ...experiment(), evalEnvironment: "platform_mirror" },
        source: source("src-1", "p1", { connectionModes: ["push"] }),
        round: 1,
        splitName: "diagnostic",
        side: "candidate",
        cases: [],
        skillBundle: skillBundle("helper", "candidate"),
      }),
    ).rejects.toMatchObject({ code: "unsupported_capability" });
  });

  it("fails closed without a Codex home", async () => {
    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval: vi.fn(), getEvalJob: vi.fn(), pullSkills: vi.fn() } as never,
      benchmarks: { getCaseDetail: vi.fn() } as never,
      model: model(),
      platformMirror: { stateDir: "C:/rsi-cells", backend: platformBackend },
    });
    await expect(
      drivers.evaluateSide!({
        experiment: { ...experiment(), evalEnvironment: "platform_mirror" },
        source: source("src-1", "p1", { connectionModes: ["push"] }),
        round: 1,
        splitName: "diagnostic",
        side: "candidate",
        cases: [],
        skillBundle: skillBundle("helper", "candidate"),
      }),
    ).rejects.toMatchObject({ code: "unsupported_capability" });
  });

  it("reports a failed platform cell run as source_unavailable", async () => {
    const runCell = vi.fn(async () => ({ ...completedCell("cell-1"), status: "failed" as const }));
    const drivers = createReferenceExperimentDrivers({
      adapterClient: { runEval: vi.fn(), getEvalJob: vi.fn(), pullSkills: vi.fn() } as never,
      benchmarks: { getCaseDetail: vi.fn(async () => caseDetail()) } as never,
      model: model(),
      platformMirror: {
        stateDir: "C:/rsi-cells",
        backend: platformBackend,
        codexHomeSource: "C:/codex",
        runCell,
      },
    });
    await expect(
      drivers.evaluateSide!({
        experiment: { ...experiment(), evalEnvironment: "platform_mirror" },
        source: source("src-1", "p1", { connectionModes: ["push"] }),
        round: 1,
        splitName: "diagnostic",
        side: "candidate",
        cases: [{ case_id: "CASE-1", statement: "", rubric: "", workspace_files: [] }],
        skillBundle: skillBundle("helper", "candidate"),
      }),
    ).rejects.toMatchObject({ code: "source_unavailable" });
  });
});
