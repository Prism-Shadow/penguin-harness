import { createHash, randomBytes } from "node:crypto";
import {
  DOMAIN_NAMES,
  RsiError,
  validateAndDecodeSkillBundle,
  verifyVerificationProof,
  type EvalEnvironment,
  type EvalWorkspaceDiff,
  type EvalWorkspaceFileOutput,
  type GatePolicy,
  type ProofDataCoverage,
  type ProofMetrics,
  type ProofOverride,
  type ProofRuntime,
  type SkillBundle,
  type SkillsPushResponse,
  type VerificationProof,
} from "@prismshadow/rsi-protocol";
import type {
  BenchmarkCaseSummary,
  BenchmarkSplit,
  BenchmarkStore,
  BenchmarkSummary,
} from "../benchmarks/store.js";
import type { AdapterClient } from "../client/adapter-client.js";
import type { ConsoleAuthContext } from "../http/console-auth.js";
import { ConsoleError } from "../http/console-auth.js";
import { errorCodeOf, recordAudit } from "../http/shared.js";
import { issueVerificationProof, type CaseScoreComparison } from "../proof/issuer.js";
import type { ProofKeyStore } from "../proof/key-store.js";
import type { RsiRepo } from "../store/repo.js";
import type { RsiExperimentRow, RsiExperimentRunRow, RsiSourceRow } from "../store/types.js";
import { RunEventBus, type RunEventRecord } from "./events.js";

export type ExperimentStage = "diagnose_eval" | "diagnose" | "propose" | "holdout_eval" | "auto";
export type StageSlotName = "diagnose_eval" | "diagnose" | "propose" | "holdout_eval";

export interface DiagnosticCluster {
  cluster_id: string;
  label: string;
  severity: "high" | "medium" | "low";
  case_ids: string[];
  evidence_summary: string;
}

export interface SideEvalOutput {
  agent_state_version: string;
  case_scores: Array<{
    case_id: string;
    score: number;
    cost: number | null;
    duration_ms: number;
    runs: Array<{
      score: number;
      cost: number | null;
      duration_ms: number;
      session_id: string;
      workspace_diff?: EvalWorkspaceDiff;
    }>;
  }>;
  metrics: ProofMetrics;
  data_coverage: ProofDataCoverage;
  summary_title?: string;
  summary?: string;
}

export interface ExperimentDrivers {
  evaluateSide: (ctx: {
    experiment: RsiExperimentRow;
    source: RsiSourceRow;
    round: number;
    splitName: "diagnostic" | "holdout";
    side: "baseline" | "candidate";
    cases: readonly BenchmarkCaseSummary[];
    skillBundle: SkillBundle | null;
    onCaseDone?: (caseId: string, score: number) => void;
  }) => Promise<SideEvalOutput>;
  diagnoseDefects: (ctx: {
    experiment: RsiExperimentRow;
    source: RsiSourceRow;
    round: number;
    baselineEval: SideEvalOutput;
  }) => Promise<{ clusters: DiagnosticCluster[]; summary: string }>;
  proposeCandidate: (ctx: {
    experiment: RsiExperimentRow;
    source: RsiSourceRow;
    round: number;
    baseBundle: SkillBundle | null;
    clusters: readonly DiagnosticCluster[];
  }) => Promise<{ skill_bundle: SkillBundle; rationale: string }>;
}

export interface ExperimentRoundState {
  round: number;
  status: string;
  stages: Record<StageSlotName, { status: string; updated_at?: string; error?: string }>;
  diagnostic_baseline?: SideEvalOutput;
  clusters?: DiagnosticCluster[];
  diagnosis_summary?: string;
  base_hash?: string;
  base_bundle?: SkillBundle | null;
  candidate_bundle?: SkillBundle;
  candidate_hash?: string;
  candidate_diff?: { added: string[]; modified: string[]; removed: string[] };
  propose_rationale?: string;
  diagnostic_candidate?: SideEvalOutput;
  holdout_baseline?: SideEvalOutput;
  holdout_candidate?: SideEvalOutput;
  case_comparisons?: CaseScoreComparison[];
  delta?: { score: number; cost_usd?: number | null; duration_ms?: number | null };
  regressions?: Array<{ case_id: string; baseline_score: number; candidate_score: number }>;
  pareto_improved?: boolean;
  gate_status?: "pending" | "approved" | "rejected" | "overridden";
  gate_reasons?: string[];
  comparability_warnings?: string[];
  verification_proof?: VerificationProof;
  deployed?: { backup_id?: string; request_id: string; deployed_at: string; override: boolean };
}

export interface ExperimentState {
  rounds: Record<string, ExperimentRoundState>;
  /** Per-experiment split snapshot; the benchmark-level split is only the initial template. */
  split?: BenchmarkSplit;
}

export interface CaseRunWorkspaceDiff {
  exp_id: string;
  round: number;
  split: "diagnostic" | "holdout";
  side: "baseline" | "candidate";
  run_index: number;
  session_id: string;
  changed_paths: string[];
  removed_paths: string[];
  output_files: EvalWorkspaceFileOutput[];
}

type EvalSlotKey =
  "holdout_candidate" | "holdout_baseline" | "diagnostic_candidate" | "diagnostic_baseline";

const CASE_DIFF_SLOT_ORDER: readonly EvalSlotKey[] = [
  "holdout_candidate",
  "holdout_baseline",
  "diagnostic_candidate",
  "diagnostic_baseline",
];

function parseEvalSlot(key: EvalSlotKey): {
  split: "diagnostic" | "holdout";
  side: "baseline" | "candidate";
} {
  const [split, side] = key.split("_") as ["diagnostic" | "holdout", "baseline" | "candidate"];
  return { split, side };
}

function slotMatchesFilter(
  key: EvalSlotKey,
  split?: "diagnostic" | "holdout",
  side?: "baseline" | "candidate",
): boolean {
  const parsed = parseEvalSlot(key);
  if (split !== undefined && parsed.split !== split) return false;
  if (side !== undefined && parsed.side !== side) return false;
  return true;
}

export interface ExperimentEngineDeps {
  repo: RsiRepo;
  benchmarks: BenchmarkStore;
  proofKeys: ProofKeyStore;
  adapterClient: AdapterClient;
  eventBus: RunEventBus;
  now: () => Date;
  drivers?: Partial<ExperimentDrivers>;
}

const MAX_RUNS_PER_CASE = 50;

const VALID_STAGES: readonly ExperimentStage[] = [
  "diagnose_eval",
  "diagnose",
  "propose",
  "holdout_eval",
  "auto",
];

export const AUTO_STAGE_ORDER: readonly StageSlotName[] = [
  "diagnose_eval",
  "diagnose",
  "propose",
  "holdout_eval",
];

const STAGE_REQUIRED_DRIVERS: Record<StageSlotName, readonly (keyof ExperimentDrivers)[]> = {
  diagnose_eval: ["evaluateSide"],
  diagnose: ["diagnoseDefects"],
  propose: ["proposeCandidate", "evaluateSide"],
  holdout_eval: ["evaluateSide"],
};

function emptyRoundState(round: number): ExperimentRoundState {
  return {
    round,
    status: "pending",
    stages: {
      diagnose_eval: { status: "pending" },
      diagnose: { status: "pending" },
      propose: { status: "pending" },
      holdout_eval: { status: "pending" },
    },
  };
}

function computeEtag(payload: unknown): string {
  return `"${createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 24)}"`;
}

function diffBundlePaths(
  before: SkillBundle | null | undefined,
  after: SkillBundle,
): { added: string[]; modified: string[]; removed: string[] } {
  const prevMap = new Map((before?.files ?? []).map((f) => [f.rel_path, f.content]));
  const nextMap = new Map(after.files.map((f) => [f.rel_path, f.content]));
  return {
    added: [...nextMap.keys()].filter((k) => !prevMap.has(k)).sort(),
    modified: [...nextMap.keys()]
      .filter((k) => prevMap.has(k) && prevMap.get(k) !== nextMap.get(k))
      .sort(),
    removed: [...prevMap.keys()].filter((k) => !nextMap.has(k)).sort(),
  };
}

function toScoreboardCases(caseScores: SideEvalOutput["case_scores"]) {
  return caseScores.map((c) => ({
    case: c.case_id,
    score: c.score,
    cost: c.cost,
    durationMs: c.duration_ms,
    runs: c.runs.map((r) => ({
      score: r.score,
      cost: r.cost,
      durationMs: r.duration_ms,
      sessionId: r.session_id,
    })),
  }));
}

function caseRunsOf(
  side: SideEvalOutput,
  expectedCaseIds: readonly string[],
): Record<string, number> {
  const actual = new Map(side.case_scores.map((entry) => [entry.case_id, entry.runs.length]));
  return Object.fromEntries(expectedCaseIds.map((caseId) => [caseId, actual.get(caseId) ?? 0]));
}

function coverageWarningsOf(source: RsiSourceRow, coverage?: ProofDataCoverage): string[] {
  const warnings: string[] = [];
  if (!source.connectionModes.includes("pull")) {
    warnings.push(
      "push_only_source: online pull/push/rollback disabled; export proof-bundle instead.",
    );
  }
  for (const domain of DOMAIN_NAMES) {
    const state = source.defaultVisibility[domain];
    if (state !== "available") {
      warnings.push(`source_visibility:${domain}:${state}`);
    }
  }
  if (coverage !== undefined) {
    for (const domain of ["messages", "tool_calls"] as const) {
      if (coverage.domains[domain].available !== coverage.sessions) {
        warnings.push(`coverage_incomplete:${domain}`);
      }
    }
  }
  return [...new Set(warnings)];
}

interface DeployRoundBody {
  candidate_hash: string;
  rollout_stage?: "canary" | "full";
  request_id?: string;
  override?: { reason: string; acknowledged_regressions?: string[] };
}

export class ExperimentEngine {
  private readonly drivers: Partial<ExperimentDrivers>;
  private readonly inFlightRuns = new Set<Promise<void>>();
  private readonly expTails = new Map<string, Promise<void>>();

  constructor(private readonly deps: ExperimentEngineDeps) {
    this.drivers = deps.drivers ?? {};
  }

  private hasDriver(name: keyof ExperimentDrivers): boolean {
    return typeof this.drivers[name] === "function";
  }

  private requireDriver<K extends keyof ExperimentDrivers>(name: K): ExperimentDrivers[K] {
    const driver = this.drivers[name];
    if (!this.hasDriver(name)) {
      throw new ConsoleError(
        501,
        "unsupported_capability",
        `Experiment driver "${name}" is not configured on this server.`,
      );
    }
    return driver as ExperimentDrivers[K];
  }

  async createExperiment(
    auth: ConsoleAuthContext,
    body: {
      source_id: string;
      benchmark_id: string;
      skill_name: string;
      eval_environment?: EvalEnvironment;
      runs_per_case?: number;
      runtime?: Partial<ProofRuntime>;
      gate_policy?: GatePolicy;
    },
  ): Promise<Record<string, unknown>> {
    const source = this.assertSourceOwned(auth, body.source_id);
    const benchmark = await this.deps.benchmarks.getBenchmarkSummary(
      auth.projectId,
      body.benchmark_id,
    );
    const runsPerCase = body.runs_per_case ?? Math.max(2, benchmark.manifest.runs ?? 2);
    if (!Number.isInteger(runsPerCase) || runsPerCase < 2 || runsPerCase > MAX_RUNS_PER_CASE) {
      throw new ConsoleError(
        400,
        "invalid_request",
        "runs_per_case must be an integer from 2 to 50.",
      );
    }
    if (benchmark.split.diagnostic.length === 0 || benchmark.split.holdout.length === 0) {
      throw new ConsoleError(
        409,
        "benchmark_too_small",
        "A Benchmark needs at least one case in each split; import at least two cases.",
      );
    }
    const evalEnv: EvalEnvironment = body.eval_environment ?? "target_harness";
    const gatePolicy: GatePolicy = body.gate_policy ?? "score_strict";
    const runtime: ProofRuntime = {
      provider: body.runtime?.provider ?? "custom",
      model_id: body.runtime?.model_id ?? "default-model",
      thinking: body.runtime?.thinking ?? "medium",
    };

    const expId = `exp_${randomBytes(10).toString("base64url")}`;
    const nowIso = this.deps.now().toISOString();
    const state: ExperimentState = {
      rounds: { "1": emptyRoundState(1) },
      split: benchmark.split,
    };
    const row: RsiExperimentRow = {
      expId,
      projectId: auth.projectId,
      sourceId: source.sourceId,
      agentId: source.agentId,
      benchmarkId: benchmark.benchmark_id,
      benchmarkContentSha256: benchmark.content_sha256,
      skillName: body.skill_name,
      evalEnvironment: evalEnv,
      runsPerCase,
      runtime,
      gatePolicy,
      splitLocked: false,
      currentRound: 1,
      status: "created",
      state: state as unknown as Record<string, unknown>,
      etag: "",
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const overview = this.buildOverview(row, source, benchmark.split, []);
    row.etag = computeEtag(overview);
    const saved = this.deps.repo.upsertExperiment(row);
    await this.deps.benchmarks.writeExperimentSidecar(
      saved.projectId,
      saved.benchmarkId,
      saved.expId,
      overview,
    );
    recordAudit(this.deps.repo, this.deps.now, {
      projectId: auth.projectId,
      sourceId: source.sourceId,
      actor: auth.actor,
      tokenId: auth.token.tokenId,
      action: "experiment.create",
      proofSha256: null,
      backupId: null,
      result: "created",
      details: { exp_id: expId, benchmark_id: benchmark.benchmark_id, skill_name: body.skill_name },
    });
    return { ...overview, etag: saved.etag };
  }

  /** The stages this server can actually run with the drivers it was given. */
  stageAvailability(): Record<ExperimentStage, boolean> {
    const stages = {} as Record<StageSlotName, boolean>;
    for (const stage of AUTO_STAGE_ORDER) {
      stages[stage] = STAGE_REQUIRED_DRIVERS[stage].every((name) => this.hasDriver(name));
    }
    return {
      ...stages,
      auto: AUTO_STAGE_ORDER.every((stage) => stages[stage]),
    };
  }

  listExperiments(auth: ConsoleAuthContext): Array<Record<string, unknown>> {
    const rows = this.deps.repo.listExperiments({
      projectId: auth.projectId,
      ...(auth.agentId !== null ? { agentId: auth.agentId } : {}),
    });
    return rows.map((row) => ({
      exp_id: row.expId,
      project_id: row.projectId,
      source_id: row.sourceId,
      agent_id: row.agentId,
      benchmark_id: row.benchmarkId,
      benchmark_content_sha256: row.benchmarkContentSha256,
      skill_name: row.skillName,
      current_round: row.currentRound,
      status: row.status,
      updated_at: row.updatedAt,
    }));
  }

  getCaseRunDiff(
    auth: ConsoleAuthContext,
    expId: string,
    benchmarkId: string,
    caseId: string,
    selector?: {
      round?: number;
      split?: "diagnostic" | "holdout";
      side?: "baseline" | "candidate";
      runIndex?: number;
    },
  ): CaseRunWorkspaceDiff | null {
    const row = this.assertExperimentOwned(auth, expId);
    if (row.benchmarkId !== benchmarkId) {
      throw new ConsoleError(404, "experiment_not_found", "No experiment with that id.");
    }
    const state = this.stateOf(row);
    const roundKeys =
      selector?.round !== undefined
        ? [String(selector.round)]
        : Object.keys(state.rounds)
            .map((key) => Number(key))
            .filter((n) => Number.isFinite(n))
            .sort((a, b) => b - a)
            .map(String);
    for (const roundKey of roundKeys) {
      const roundState = state.rounds[roundKey];
      if (roundState === undefined) continue;
      const round = Number(roundKey);
      for (const slotKey of CASE_DIFF_SLOT_ORDER) {
        if (!slotMatchesFilter(slotKey, selector?.split, selector?.side)) continue;
        const sideOut = roundState[slotKey];
        if (sideOut === undefined) continue;
        const caseScore = sideOut.case_scores.find((entry) => entry.case_id === caseId);
        if (caseScore === undefined) continue;
        const { split, side } = parseEvalSlot(slotKey);
        if (selector?.runIndex !== undefined) {
          const run = caseScore.runs[selector.runIndex];
          if (run === undefined || run.workspace_diff === undefined) continue;
          const diff = run.workspace_diff;
          return {
            exp_id: row.expId,
            round,
            split,
            side,
            run_index: selector.runIndex,
            session_id: run.session_id,
            changed_paths: diff.changed_paths,
            removed_paths: diff.removed_paths,
            output_files: diff.output_files,
          };
        }
        for (let runIndex = caseScore.runs.length - 1; runIndex >= 0; runIndex -= 1) {
          const run = caseScore.runs[runIndex]!;
          if (run.workspace_diff === undefined) continue;
          const diff = run.workspace_diff;
          return {
            exp_id: row.expId,
            round,
            split,
            side,
            run_index: runIndex,
            session_id: run.session_id,
            changed_paths: diff.changed_paths,
            removed_paths: diff.removed_paths,
            output_files: diff.output_files,
          };
        }
      }
    }
    return null;
  }

  async getExperimentOverview(
    auth: ConsoleAuthContext,
    expId: string,
  ): Promise<{ etag: string; overview: Record<string, unknown> }> {
    const row = this.assertExperimentOwned(auth, expId);
    const source = this.assertSourceOwned(auth, row.sourceId);
    const split =
      this.stateOf(row).split ??
      (await this.deps.benchmarks.readSplit(row.projectId, row.benchmarkId));
    const runs = this.deps.repo.listExperimentRuns(row.expId);
    const overview = this.buildOverview(row, source, split, runs);
    return { etag: computeEtag(overview), overview };
  }

  async updateSplit(
    auth: ConsoleAuthContext,
    expId: string,
    body: { diagnostic: unknown; holdout: unknown },
  ): Promise<BenchmarkSplit> {
    return this.withExperimentLock(expId, async () => {
      const row = this.assertExperimentOwned(auth, expId);
      this.assertNoActiveRun(expId);
      if (row.splitLocked) {
        throw new ConsoleError(
          409,
          "split_locked",
          "Experiment split is locked after Stage 1 execution.",
        );
      }
      const nowIso = this.deps.now().toISOString();
      const split = await this.deps.benchmarks.validateSplitFor(
        row.projectId,
        row.benchmarkId,
        body,
        nowIso,
      );
      const state = this.stateOf(row);
      state.split = split;
      row.state = state as unknown as Record<string, unknown>;
      await this.saveExperiment(row, nowIso);
      return split;
    });
  }

  async startNextRound(auth: ConsoleAuthContext, expId: string): Promise<Record<string, unknown>> {
    return this.withExperimentLock(expId, async () => {
      const row = this.assertExperimentOwned(auth, expId);
      this.assertNoActiveRun(expId);
      const state = this.stateOf(row);
      const nextRound = row.currentRound + 1;
      state.rounds[String(nextRound)] = emptyRoundState(nextRound);
      const nowIso = this.deps.now().toISOString();
      row.currentRound = nextRound;
      row.status = "ready";
      row.state = state as unknown as Record<string, unknown>;
      const saved = await this.saveExperiment(row, nowIso);
      return (await this.getExperimentOverview(auth, saved.expId)).overview;
    });
  }

  async startStageRun(
    auth: ConsoleAuthContext,
    expId: string,
    round: number,
    stage: string,
  ): Promise<{ run_id: string; status: "queued" }> {
    return this.withExperimentLock(expId, async () => {
      if (!VALID_STAGES.includes(stage as ExperimentStage)) {
        throw new ConsoleError(400, "invalid_request", `Unknown experiment stage ${stage}.`);
      }
      const row = this.assertExperimentOwned(auth, expId);
      this.assertNoActiveRun(expId);
      if (!Number.isInteger(round) || round < 1 || round > row.currentRound) {
        throw new ConsoleError(400, "invalid_request", `Invalid experiment round ${round}.`);
      }

      // Fail closed before creating a run row: without a real driver there is nothing to execute.
      const stagesToRun: readonly StageSlotName[] =
        stage === "auto" ? AUTO_STAGE_ORDER : [stage as StageSlotName];
      for (const stageToRun of stagesToRun) {
        for (const driverName of STAGE_REQUIRED_DRIVERS[stageToRun]) {
          this.requireDriver(driverName);
        }
      }

      await this.loadCurrentBenchmark(row);

      const runId = `run_${randomBytes(10).toString("base64url")}`;
      const nowIso = this.deps.now().toISOString();
      const runRow: RsiExperimentRunRow = {
        runId,
        expId: row.expId,
        projectId: row.projectId,
        round,
        stage,
        status: "queued",
        events: [],
        result: null,
        error: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this.deps.repo.upsertExperimentRun(runRow);

      const task = this.executeStageRun(runRow, auth, stage as ExperimentStage)
        .catch(() => undefined)
        .finally(() => {
          this.inFlightRuns.delete(task);
        });
      this.inFlightRuns.add(task);
      return { run_id: runId, status: "queued" as const };
    });
  }

  getRunForSubscriber(
    auth: ConsoleAuthContext,
    runId: string,
  ): { run: RsiExperimentRunRow; events: RunEventRecord[] } {
    const run = this.deps.repo.getExperimentRun(runId);
    if (run === null || run.projectId !== auth.projectId) {
      throw new ConsoleError(404, "run_not_found", "No experiment run with that id.");
    }
    const exp = this.deps.repo.getExperiment(run.expId);
    if (exp === null) throw new ConsoleError(404, "run_not_found", "Experiment missing.");
    this.assertExperimentOwned(auth, exp.expId);
    return { run, events: run.events as RunEventRecord[] };
  }

  async deployRound(
    auth: ConsoleAuthContext,
    expId: string,
    round: number,
    body: DeployRoundBody,
  ): Promise<{ push: SkillsPushResponse; proof_sha256: string; gate_decision: string }> {
    return this.withExperimentLock(expId, async () => {
      let row: RsiExperimentRow | null = null;
      try {
        row = this.assertExperimentOwned(auth, expId);
        this.assertNoActiveRun(expId);
        return await this.deployRoundInner(auth, row, round, body);
      } catch (err) {
        this.recordDeployAudit(auth, row, expId, round, body, err);
        throw err;
      }
    });
  }

  private async deployRoundInner(
    auth: ConsoleAuthContext,
    row: RsiExperimentRow,
    round: number,
    body: DeployRoundBody,
  ): Promise<{ push: SkillsPushResponse; proof_sha256: string; gate_decision: string }> {
    const source = this.assertSourceOwned(auth, row.sourceId);
    const benchmark = await this.loadCurrentBenchmark(row);
    const state = this.stateOf(row);
    const split = state.split ?? benchmark.split;
    const holdoutIds = benchmark.case_ids.filter((caseId) => split.holdout.includes(caseId));
    const roundState = state.rounds[String(round)];
    if (roundState === undefined || roundState.candidate_bundle === undefined) {
      throw new ConsoleError(409, "round_not_ready", "This round has no candidate bundle yet.");
    }
    if (body.candidate_hash !== roundState.candidate_hash) {
      throw new ConsoleError(
        409,
        "candidate_hash_mismatch",
        "candidate_hash does not match the evaluated candidate of this round.",
      );
    }
    if (!source.connectionModes.includes("pull")) {
      throw new ConsoleError(
        409,
        "push_only_source",
        "This source is push-only; export a signed proof-bundle instead of online deploy.",
      );
    }

    const baseHash = roundState.base_hash ?? "absent";
    let proof: VerificationProof;
    let isOverride = false;

    if (body.override !== undefined) {
      if (!auth.scopes.includes("skills:override")) {
        throw new ConsoleError(
          403,
          "permission_denied",
          "The token lacks the skills:override scope.",
        );
      }
      if (
        roundState.holdout_baseline === undefined ||
        roundState.holdout_candidate === undefined ||
        roundState.case_comparisons === undefined
      ) {
        throw new ConsoleError(
          409,
          "round_not_evaluated",
          "Holdout evaluation is required before override.",
        );
      }
      const overrideObj: ProofOverride = {
        approved_by: auth.actor,
        approved_at: this.deps.now().toISOString(),
        reason: body.override.reason,
        acknowledged_regressions: body.override.acknowledged_regressions ?? [],
      };
      const issued = issueVerificationProof(
        {
          target: {
            agent_id: source.agentId ?? "default_agent",
            source_id: source.sourceId,
            harness_type: source.harnessType,
          },
          benchmark_id: row.benchmarkId,
          benchmark_content_sha256: row.benchmarkContentSha256,
          benchmark_status: benchmark.manifest.status,
          runtime: row.runtime,
          eval_environment: row.evalEnvironment,
          evaluator: { kind: "rsi_server", version: "1", isolation: "temporary_agent_state" },
          skill_name: row.skillName,
          candidate_bundle_sha256: roundState.candidate_bundle.content_sha256,
          base_hash: baseHash,
          baseline: {
            time: this.deps.now().toISOString(),
            agent_state_version: roundState.holdout_baseline.agent_state_version,
            bundle_sha256: baseHash === "absent" ? null : baseHash,
            metrics: roundState.holdout_baseline.metrics,
            runs_per_case: row.runsPerCase,
            data_coverage: roundState.holdout_baseline.data_coverage,
            case_runs: caseRunsOf(roundState.holdout_baseline, holdoutIds),
          },
          candidate: {
            time: this.deps.now().toISOString(),
            agent_state_version: roundState.holdout_candidate.agent_state_version,
            bundle_sha256: roundState.candidate_bundle.content_sha256,
            metrics: roundState.holdout_candidate.metrics,
            runs_per_case: row.runsPerCase,
            data_coverage: roundState.holdout_candidate.data_coverage,
            case_runs: caseRunsOf(roundState.holdout_candidate, holdoutIds),
          },
          case_scores: roundState.case_comparisons,
          gate_policy: row.gatePolicy,
          override: overrideObj,
        },
        this.deps.proofKeys,
      );
      if (!issued.ok) {
        throw new RsiError("verification_gate_failed", "Override proof could not be issued.", {
          phase: "push",
          details: { reasons: issued.reasons.join(",") },
        });
      }
      proof = issued.proof;
      isOverride = true;
      roundState.verification_proof = proof;
      roundState.gate_status = "overridden";
    } else {
      if (
        roundState.verification_proof === undefined ||
        roundState.verification_proof.gate_decision !== "approved"
      ) {
        throw new RsiError(
          "verification_gate_failed",
          "Round does not hold an L3-approved VerificationProof.",
          {
            phase: "push",
            details: { reasons: (roundState.gate_reasons ?? ["proof_missing"]).join(",") },
          },
        );
      }
      proof = roundState.verification_proof;
    }

    const selfCheck = verifyVerificationProof(proof, {
      target: {
        agent_id: source.agentId ?? "default_agent",
        source_id: source.sourceId,
        harness_type: source.harnessType,
      },
      skills: [{ name: row.skillName, bundle_sha256: roundState.candidate_bundle.content_sha256 }],
      base_hashes: { [row.skillName]: baseHash },
      trusted_keys: this.deps.proofKeys.publicKeyMap(),
      require_signature: true,
    });
    if (!selfCheck.ok) {
      throw new RsiError(
        "verification_gate_failed",
        "Stored proof failed cryptographic verification.",
        {
          phase: "push",
          details: { step: String(selfCheck.step), reason: selfCheck.reason },
        },
      );
    }

    const requestId =
      body.request_id ?? `dep-${row.expId}-r${round}-${roundState.candidate_hash!.slice(0, 12)}`;
    const pushRes = await this.deps.adapterClient.pushSkills(source, {
      ...(source.agentId !== null ? { agent_id: source.agentId } : {}),
      mode: "merge",
      skills: [roundState.candidate_bundle],
      base_hashes: { [row.skillName]: baseHash },
      request_id: requestId,
      verification: proof,
      rollout_stage: body.rollout_stage ?? "canary",
      backup_before_write: true,
    });

    const nowIso = this.deps.now().toISOString();
    roundState.deployed = {
      ...(pushRes.backup_id !== undefined ? { backup_id: pushRes.backup_id } : {}),
      request_id: requestId,
      deployed_at: nowIso,
      override: isOverride,
    };
    roundState.status = "deployed";
    row.status = "deployed";
    await this.saveExperiment(row, nowIso);

    recordAudit(this.deps.repo, this.deps.now, {
      projectId: row.projectId,
      sourceId: source.sourceId,
      actor: auth.actor,
      tokenId: auth.token.tokenId,
      action: isOverride ? "experiment.override" : "experiment.deploy",
      proofSha256: proof.proof_sha256,
      backupId: pushRes.backup_id ?? null,
      result: "deployed",
      details: {
        exp_id: row.expId,
        round,
        candidate_hash: roundState.candidate_hash,
        gate_decision: proof.gate_decision,
        rollout_stage: body.rollout_stage ?? "canary",
        ...(isOverride
          ? {
              override_reason: body.override?.reason ?? null,
              acknowledged_regressions: body.override?.acknowledged_regressions ?? [],
            }
          : {}),
      },
    });

    return {
      push: pushRes,
      proof_sha256: proof.proof_sha256,
      gate_decision: proof.gate_decision,
    };
  }

  async exportProofBundle(
    auth: ConsoleAuthContext,
    expId: string,
    round: number,
  ): Promise<Record<string, unknown>> {
    const row = this.assertExperimentOwned(auth, expId);
    await this.loadCurrentBenchmark(row);
    const roundState = this.stateOf(row).rounds[String(round)];
    if (
      roundState === undefined ||
      roundState.candidate_bundle === undefined ||
      roundState.verification_proof === undefined
    ) {
      throw new ConsoleError(
        409,
        "proof_not_available",
        "This round does not have a signed VerificationProof to export.",
      );
    }
    const keyInfo = this.deps.proofKeys
      .listPublicKeys()
      .find((k) => k.key_id === roundState.verification_proof?.signature?.key_id);
    return {
      protocol_version: "v1",
      exp_id: row.expId,
      round,
      source_id: row.sourceId,
      skill_bundle: roundState.candidate_bundle,
      base_hashes: { [row.skillName]: roundState.base_hash ?? "absent" },
      verification_proof: roundState.verification_proof,
      ...(keyInfo !== undefined
        ? {
            proof_public_key: {
              key_id: keyInfo.key_id,
              alg: keyInfo.alg,
              public_key: keyInfo.public_key,
            },
          }
        : {}),
    };
  }

  async flushActiveRuns(): Promise<void> {
    if (this.inFlightRuns.size === 0) return;
    await Promise.allSettled([...this.inFlightRuns]);
  }

  private async executeStageRun(
    runRow: RsiExperimentRunRow,
    auth: ConsoleAuthContext,
    requestedStage: ExperimentStage,
  ): Promise<void> {
    const emit = (event: string, data: Record<string, unknown>) => {
      const ts = this.deps.now().toISOString();
      const rec = this.deps.eventBus.emit(runRow.runId, event, data, ts);
      runRow.events.push(rec);
      runRow.updatedAt = ts;
      this.deps.repo.upsertExperimentRun(runRow);
    };

    try {
      runRow.status = "running";
      emit("run.started", {
        run_id: runRow.runId,
        exp_id: runRow.expId,
        round: runRow.round,
        stage: requestedStage,
        actor: auth.actor,
        token_id: auth.token.tokenId,
      });

      const stagesToRun: readonly StageSlotName[] =
        requestedStage === "auto" ? AUTO_STAGE_ORDER : [requestedStage];

      for (const stage of stagesToRun) {
        const exp = this.assertExperimentOwned(auth, runRow.expId);
        const source = this.assertSourceOwned(auth, exp.sourceId);
        const benchmark = await this.deps.benchmarks.getBenchmarkDetail(
          exp.projectId,
          exp.benchmarkId,
        );
        this.assertBenchmarkCurrent(exp, benchmark.content_sha256);
        const state = this.stateOf(exp);
        const split = state.split ?? benchmark.split;
        const roundState = (state.rounds[String(runRow.round)] ??= emptyRoundState(runRow.round));

        roundState.stages[stage] = {
          status: "running",
          updated_at: this.deps.now().toISOString(),
        };
        if (stage === "diagnose_eval") exp.splitLocked = true;
        exp.status = "running";
        await this.saveExperiment(exp, this.deps.now().toISOString());

        emit("stage.started", { exp_id: exp.expId, round: runRow.round, stage });
        try {
          if (stage === "diagnose_eval") {
            await this.runDiagnoseEvalStage(exp, source, benchmark, split, roundState, emit);
          } else if (stage === "diagnose") {
            await this.runDiagnoseStage(exp, source, roundState);
          } else if (stage === "propose") {
            await this.runProposeStage(exp, source, benchmark, split, roundState);
          } else {
            await this.runHoldoutEvalStage(exp, source, benchmark, split, roundState, emit);
          }
          roundState.stages[stage] = {
            status: "completed",
            updated_at: this.deps.now().toISOString(),
          };
          roundState.status =
            stage === "holdout_eval"
              ? roundState.gate_status === "approved"
                ? "awaiting_deploy"
                : "gate_rejected"
              : `${stage}_done`;
          exp.status = stage === "holdout_eval" ? roundState.status : "ready";
          exp.state = state as unknown as Record<string, unknown>;
          await this.saveExperiment(exp, this.deps.now().toISOString());
          emit("stage.completed", {
            exp_id: exp.expId,
            round: runRow.round,
            stage,
            gate_status: roundState.gate_status,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          roundState.stages[stage] = {
            status: "failed",
            updated_at: this.deps.now().toISOString(),
            error: message,
          };
          exp.status = "failed";
          exp.state = state as unknown as Record<string, unknown>;
          await this.saveExperiment(exp, this.deps.now().toISOString());
          throw err;
        }
      }

      const finalExp = this.deps.repo.getExperiment(runRow.expId)!;
      const finalRound = this.stateOf(finalExp).rounds[String(runRow.round)]!;
      runRow.status = "completed";
      runRow.result = {
        round: runRow.round,
        gate_status: finalRound.gate_status ?? null,
        candidate_hash: finalRound.candidate_hash ?? null,
        proof_sha256: finalRound.verification_proof?.proof_sha256 ?? null,
      };
      emit("run.completed", {
        run_id: runRow.runId,
        exp_id: runRow.expId,
        round: runRow.round,
        stage: requestedStage,
        ...runRow.result,
      });
    } catch (err) {
      const code =
        err instanceof RsiError || err instanceof ConsoleError ? err.code : "experiment_failed";
      const message = err instanceof Error ? err.message : String(err);
      runRow.status = "failed";
      runRow.error = { code, message };
      emit("run.failed", {
        run_id: runRow.runId,
        exp_id: runRow.expId,
        round: runRow.round,
        stage: requestedStage,
        code,
        message,
        actor: auth.actor,
        token_id: auth.token.tokenId,
      });
    } finally {
      this.deps.eventBus.complete(runRow.runId);
    }
  }

  private async runDiagnoseEvalStage(
    exp: RsiExperimentRow,
    source: RsiSourceRow,
    benchmark: Awaited<ReturnType<BenchmarkStore["getBenchmarkDetail"]>>,
    split: BenchmarkSplit,
    roundState: ExperimentRoundState,
    emit: (event: string, data: Record<string, unknown>) => void,
  ): Promise<void> {
    const diagCases = benchmark.cases.filter((c) => split.diagnostic.includes(c.case_id));
    if (diagCases.length === 0) {
      throw new ConsoleError(
        409,
        "stage_precondition_failed",
        "The diagnostic split has no cases.",
      );
    }
    const baseEval = await this.requireDriver("evaluateSide")({
      experiment: exp,
      source,
      round: roundState.round,
      splitName: "diagnostic",
      side: "baseline",
      cases: diagCases,
      skillBundle: null,
      onCaseDone: (caseId, score) =>
        emit("case.completed", {
          round: roundState.round,
          stage: "diagnose_eval",
          case_id: caseId,
          score,
        }),
    });
    roundState.diagnostic_baseline = baseEval;

    await this.deps.benchmarks.appendEvaluation(exp.projectId, exp.benchmarkId, {
      time: this.deps.now().toISOString(),
      agentId: source.agentId,
      version: baseEval.agent_state_version,
      provider: exp.runtime.provider,
      modelId: exp.runtime.model_id,
      thinkingLevel: exp.runtime.thinking,
      summaryTitle: baseEval.summary_title ?? `Diagnostic baseline round ${roundState.round}`,
      summary: baseEval.summary,
      score: baseEval.metrics.score,
      cost: baseEval.metrics.cost_usd ?? null,
      durationMs: baseEval.metrics.duration_ms ?? 0,
      cases: toScoreboardCases(baseEval.case_scores),
    });

    // Pin any matching stored revisions for auditability & GC immunity.
    for (const cs of baseEval.case_scores) {
      for (const r of cs.runs) {
        const stored = this.deps.repo.getSession(source.sourceId, r.session_id);
        if (stored !== null) {
          this.deps.repo.pinRevision({
            pinId: `pin_${randomBytes(10).toString("base64url")}`,
            sourceId: source.sourceId,
            sessionId: stored.sessionId,
            revision: stored.storedRevision,
            contentSha256: stored.contentSha256,
            benchmarkId: exp.benchmarkId,
            createdAt: this.deps.now().toISOString(),
          });
        }
      }
    }
  }

  private async runDiagnoseStage(
    exp: RsiExperimentRow,
    source: RsiSourceRow,
    roundState: ExperimentRoundState,
  ): Promise<void> {
    if (roundState.diagnostic_baseline === undefined) {
      throw new ConsoleError(
        409,
        "stage_precondition_failed",
        "Run diagnose_eval before diagnose.",
      );
    }
    const diagnosis = await this.requireDriver("diagnoseDefects")({
      experiment: exp,
      source,
      round: roundState.round,
      baselineEval: roundState.diagnostic_baseline,
    });
    roundState.clusters = diagnosis.clusters;
    roundState.diagnosis_summary = diagnosis.summary;
    roundState.comparability_warnings = coverageWarningsOf(
      source,
      roundState.diagnostic_baseline.data_coverage,
    );
  }

  private async runProposeStage(
    exp: RsiExperimentRow,
    source: RsiSourceRow,
    benchmark: Awaited<ReturnType<BenchmarkStore["getBenchmarkDetail"]>>,
    split: BenchmarkSplit,
    roundState: ExperimentRoundState,
  ): Promise<void> {
    if (roundState.clusters === undefined) {
      throw new ConsoleError(409, "stage_precondition_failed", "Run diagnose before propose.");
    }
    let baseBundle: SkillBundle | null = null;
    if (source.connectionModes.includes("pull") && source.endpointUrl !== null) {
      try {
        const pulled = await this.deps.adapterClient.pullSkills(source, {
          ...(source.agentId !== null ? { agent_id: source.agentId } : {}),
          names: [exp.skillName],
        });
        baseBundle = pulled.skills.find((s) => s.name === exp.skillName) ?? null;
      } catch (err) {
        // A missing skill is the only pull failure that means "no baseline"; auth, connectivity
        // and protocol failures must fail the stage instead of silently degrading to absent.
        if (!(err instanceof RsiError) || String(err.code) !== "skill_not_found") {
          throw err;
        }
      }
    }
    const baseHash = baseBundle === null ? "absent" : baseBundle.content_sha256;
    const proposed = await this.requireDriver("proposeCandidate")({
      experiment: exp,
      source,
      round: roundState.round,
      baseBundle,
      clusters: roundState.clusters,
    });
    const decoded = validateAndDecodeSkillBundle(proposed.skill_bundle);
    if (!decoded.ok || decoded.name !== exp.skillName) {
      throw new RsiError(
        "skill_invalid_format",
        `Proposed Skill bundle failed validation: ${decoded.ok ? "name_mismatch" : decoded.reason}.`,
        { phase: "push" },
      );
    }

    roundState.base_bundle = baseBundle;
    roundState.base_hash = baseHash;
    roundState.candidate_bundle = proposed.skill_bundle;
    roundState.candidate_hash = decoded.content_sha256;
    roundState.candidate_diff = diffBundlePaths(baseBundle, proposed.skill_bundle);
    roundState.propose_rationale = proposed.rationale;

    const diagCases = benchmark.cases.filter((c) => split.diagnostic.includes(c.case_id));
    if (diagCases.length === 0) {
      throw new ConsoleError(
        409,
        "stage_precondition_failed",
        "The diagnostic split has no cases.",
      );
    }
    roundState.diagnostic_candidate = await this.requireDriver("evaluateSide")({
      experiment: exp,
      source,
      round: roundState.round,
      splitName: "diagnostic",
      side: "candidate",
      cases: diagCases,
      skillBundle: proposed.skill_bundle,
    });
  }

  private async runHoldoutEvalStage(
    exp: RsiExperimentRow,
    source: RsiSourceRow,
    benchmark: Awaited<ReturnType<BenchmarkStore["getBenchmarkDetail"]>>,
    split: BenchmarkSplit,
    roundState: ExperimentRoundState,
    emit: (event: string, data: Record<string, unknown>) => void,
  ): Promise<void> {
    if (roundState.candidate_bundle === undefined || roundState.candidate_hash === undefined) {
      throw new ConsoleError(409, "stage_precondition_failed", "Run propose before holdout_eval.");
    }
    const holdoutCases = benchmark.cases.filter((c) => split.holdout.includes(c.case_id));
    if (holdoutCases.length === 0) {
      throw new ConsoleError(409, "stage_precondition_failed", "The holdout split has no cases.");
    }

    const baseOut = await this.requireDriver("evaluateSide")({
      experiment: exp,
      source,
      round: roundState.round,
      splitName: "holdout",
      side: "baseline",
      cases: holdoutCases,
      skillBundle: roundState.base_bundle ?? null,
      onCaseDone: (caseId, score) =>
        emit("case.completed", {
          round: roundState.round,
          stage: "holdout_eval",
          side: "baseline",
          case_id: caseId,
          score,
        }),
    });
    const candOut = await this.requireDriver("evaluateSide")({
      experiment: exp,
      source,
      round: roundState.round,
      splitName: "holdout",
      side: "candidate",
      cases: holdoutCases,
      skillBundle: roundState.candidate_bundle,
      onCaseDone: (caseId, score) =>
        emit("case.completed", {
          round: roundState.round,
          stage: "holdout_eval",
          side: "candidate",
          case_id: caseId,
          score,
        }),
    });

    roundState.holdout_baseline = baseOut;
    roundState.holdout_candidate = candOut;

    const holdoutIds = holdoutCases.map((c) => c.case_id);
    const expectedIds = new Set(holdoutIds);
    const baseIds = new Set(baseOut.case_scores.map((c) => c.case_id));
    const candIds = new Set(candOut.case_scores.map((c) => c.case_id));
    if (
      baseIds.size !== candIds.size ||
      [...baseIds].some((id) => !candIds.has(id)) ||
      [...baseIds, ...candIds].some((id) => !expectedIds.has(id))
    ) {
      throw new ConsoleError(
        409,
        "stage_precondition_failed",
        "Baseline and candidate evaluated different holdout case sets.",
      );
    }

    const candMap = new Map(candOut.case_scores.map((c) => [c.case_id, c.score]));
    const comparisons: CaseScoreComparison[] = baseOut.case_scores.map((b) => ({
      case_id: b.case_id,
      baseline_score: b.score,
      candidate_score: candMap.get(b.case_id) ?? 0,
    }));
    roundState.case_comparisons = comparisons;

    const nowIso = this.deps.now().toISOString();
    await this.deps.benchmarks.appendEvaluation(exp.projectId, exp.benchmarkId, {
      time: nowIso,
      agentId: source.agentId,
      version: candOut.agent_state_version,
      provider: exp.runtime.provider,
      modelId: exp.runtime.model_id,
      thinkingLevel: exp.runtime.thinking,
      summaryTitle: candOut.summary_title ?? `Holdout candidate round ${roundState.round}`,
      summary: candOut.summary,
      score: candOut.metrics.score,
      cost: candOut.metrics.cost_usd ?? null,
      durationMs: candOut.metrics.duration_ms ?? 0,
      cases: toScoreboardCases(candOut.case_scores),
    });

    const baseHash = roundState.base_hash ?? "absent";
    const issued = issueVerificationProof(
      {
        target: {
          agent_id: source.agentId ?? "default_agent",
          source_id: source.sourceId,
          harness_type: source.harnessType,
        },
        benchmark_id: exp.benchmarkId,
        benchmark_content_sha256: exp.benchmarkContentSha256,
        benchmark_status: benchmark.manifest.status,
        runtime: exp.runtime,
        eval_environment: exp.evalEnvironment,
        evaluator: { kind: "rsi_server", version: "1", isolation: "temporary_agent_state" },
        skill_name: exp.skillName,
        candidate_bundle_sha256: roundState.candidate_hash,
        base_hash: baseHash,
        baseline: {
          time: nowIso,
          agent_state_version: baseOut.agent_state_version,
          bundle_sha256: baseHash === "absent" ? null : baseHash,
          metrics: baseOut.metrics,
          runs_per_case: exp.runsPerCase,
          data_coverage: baseOut.data_coverage,
          case_runs: caseRunsOf(baseOut, holdoutIds),
        },
        candidate: {
          time: nowIso,
          agent_state_version: candOut.agent_state_version,
          bundle_sha256: roundState.candidate_hash,
          metrics: candOut.metrics,
          runs_per_case: exp.runsPerCase,
          data_coverage: candOut.data_coverage,
          case_runs: caseRunsOf(candOut, holdoutIds),
        },
        case_scores: comparisons,
        gate_policy: exp.gatePolicy,
      },
      this.deps.proofKeys,
    );

    roundState.delta = issued.delta;
    roundState.regressions = issued.regressions;
    roundState.pareto_improved = issued.pareto_improved;
    roundState.comparability_warnings = [
      ...coverageWarningsOf(source, candOut.data_coverage),
      ...(issued.ok ? [] : issued.reasons),
    ];

    if (issued.ok) {
      roundState.gate_status = "approved";
      roundState.gate_reasons = [];
      roundState.verification_proof = issued.proof;
      emit("proof.issued", {
        exp_id: exp.expId,
        round: roundState.round,
        proof_sha256: issued.proof.proof_sha256,
        gate_decision: issued.proof.gate_decision,
      });
    } else {
      roundState.gate_status = "rejected";
      roundState.gate_reasons = issued.reasons;
      delete roundState.verification_proof;
    }
  }

  /**
   * Serializes state-mutating operations per experiment. Tails never reject, so a failed
   * operation cannot break the chain for the next one.
   */
  private async withExperimentLock<T>(expId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.expTails.get(expId) ?? Promise.resolve();
    let release!: () => void;
    const tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.expTails.set(expId, tail);
    try {
      await previous.catch(() => undefined);
      return await work();
    } finally {
      release();
      if (this.expTails.get(expId) === tail) this.expTails.delete(expId);
    }
  }

  private assertNoActiveRun(expId: string): void {
    const active = this.deps.repo
      .listExperimentRuns(expId)
      .find((run) => run.status === "queued" || run.status === "running");
    if (active !== undefined) {
      throw new ConsoleError(
        409,
        "experiment_run_in_progress",
        `Experiment already has an active run (${active.runId}); wait for it to finish.`,
      );
    }
  }

  private assertSourceOwned(auth: ConsoleAuthContext, sourceId: string): RsiSourceRow {
    const source = this.deps.repo.getSource(sourceId);
    if (source === null || source.projectId !== auth.projectId) {
      throw new ConsoleError(404, "source_not_found", "No source with that id.");
    }
    if (auth.agentId !== null && source.agentId !== auth.agentId) {
      throw new ConsoleError(
        403,
        "permission_denied",
        "This console token is bound to another Agent.",
      );
    }
    return source;
  }

  private assertExperimentOwned(auth: ConsoleAuthContext, expId: string): RsiExperimentRow {
    const row = this.deps.repo.getExperiment(expId);
    if (row === null || row.projectId !== auth.projectId) {
      throw new ConsoleError(404, "experiment_not_found", "No experiment with that id.");
    }
    if (auth.agentId !== null && row.agentId !== auth.agentId) {
      throw new ConsoleError(
        403,
        "permission_denied",
        "This console token is bound to another Agent.",
      );
    }
    return row;
  }

  private assertBenchmarkCurrent(exp: RsiExperimentRow, contentSha256: string): void {
    if (contentSha256 !== exp.benchmarkContentSha256) {
      throw new ConsoleError(
        409,
        "benchmark_drift",
        "The Benchmark content changed after this experiment was created; import it under a new benchmark_id and create a new experiment.",
      );
    }
  }

  private recordDeployAudit(
    auth: ConsoleAuthContext,
    row: RsiExperimentRow | null,
    expId: string,
    round: number,
    body: DeployRoundBody,
    err: unknown,
  ): void {
    const denied =
      (err instanceof ConsoleError &&
        (err.status === 403 || err.status === 404 || err.status === 409 || err.status === 422)) ||
      (err instanceof RsiError && err.status === 422);
    const code = errorCodeOf(err);
    try {
      recordAudit(this.deps.repo, this.deps.now, {
        projectId: row?.projectId ?? auth.projectId,
        sourceId: row?.sourceId ?? null,
        actor: auth.actor,
        tokenId: auth.token.tokenId,
        action: body.override !== undefined ? "experiment.override" : "experiment.deploy",
        proofSha256: null,
        backupId: null,
        result: denied ? "denied" : "failed",
        details: {
          exp_id: expId,
          round,
          candidate_hash: body.candidate_hash,
          code,
          override_reason: body.override?.reason ?? null,
          acknowledged_regressions: body.override?.acknowledged_regressions ?? [],
          rollout_stage: body.rollout_stage ?? "canary",
        },
      });
    } catch {
      // Auditing must not mask the deploy failure.
    }
  }

  private async loadCurrentBenchmark(exp: RsiExperimentRow): Promise<BenchmarkSummary> {
    const benchmark = await this.deps.benchmarks.getBenchmarkSummary(
      exp.projectId,
      exp.benchmarkId,
    );
    this.assertBenchmarkCurrent(exp, benchmark.content_sha256);
    return benchmark;
  }

  private stateOf(row: RsiExperimentRow): ExperimentState {
    const raw = row.state as Partial<ExperimentState>;
    return {
      rounds: raw.rounds ? { ...raw.rounds } : { "1": emptyRoundState(1) },
      ...(raw.split !== undefined ? { split: raw.split } : {}),
    };
  }

  private async saveExperiment(row: RsiExperimentRow, nowIso: string): Promise<RsiExperimentRow> {
    const source = this.deps.repo.getSource(row.sourceId)!;
    const split =
      this.stateOf(row).split ??
      (await this.deps.benchmarks.readSplit(row.projectId, row.benchmarkId));
    const runs = this.deps.repo.listExperimentRuns(row.expId);
    row.updatedAt = nowIso;
    const overview = this.buildOverview(row, source, split, runs);
    row.etag = computeEtag(overview);
    const saved = this.deps.repo.upsertExperiment(row);
    await this.deps.benchmarks.writeExperimentSidecar(
      saved.projectId,
      saved.benchmarkId,
      saved.expId,
      overview,
    );
    return saved;
  }

  private buildOverview(
    row: RsiExperimentRow,
    source: RsiSourceRow,
    split: BenchmarkSplit,
    runs: readonly RsiExperimentRunRow[],
  ): Record<string, unknown> {
    const state = this.stateOf(row);
    const roundSummaries = Object.values(state.rounds)
      .sort((a, b) => a.round - b.round)
      .map((r) => ({
        round: r.round,
        status: r.status,
        stages: r.stages,
        baseline_score:
          r.holdout_baseline?.metrics.score ?? r.diagnostic_baseline?.metrics.score ?? null,
        candidate_score:
          r.holdout_candidate?.metrics.score ?? r.diagnostic_candidate?.metrics.score ?? null,
        delta: r.delta ?? null,
        regressions: r.regressions ?? [],
        pareto_improved: r.pareto_improved ?? null,
        gate_status: r.gate_status ?? "pending",
        gate_reasons: r.gate_reasons ?? [],
        comparability_warnings: r.comparability_warnings ?? [],
        candidate_hash: r.candidate_hash ?? null,
        candidate_diff: r.candidate_diff ?? null,
        clusters: r.clusters ?? [],
        diagnosis_summary: r.diagnosis_summary ?? null,
        propose_rationale: r.propose_rationale ?? null,
        case_comparisons: r.case_comparisons ?? [],
        proof_sha256: r.verification_proof?.proof_sha256 ?? null,
        proof_key_id: r.verification_proof?.signature?.key_id ?? null,
        deployed: r.deployed ?? null,
      }));
    const activeRun = runs.find((r) => r.status === "queued" || r.status === "running") ?? null;
    return {
      exp_id: row.expId,
      project_id: row.projectId,
      source_id: row.sourceId,
      agent_id: row.agentId,
      connection_modes: source.connectionModes,
      default_visibility: source.defaultVisibility,
      benchmark_id: row.benchmarkId,
      benchmark_content_sha256: row.benchmarkContentSha256,
      skill_name: row.skillName,
      eval_environment: row.evalEnvironment,
      runs_per_case: row.runsPerCase,
      runtime: row.runtime,
      gate_policy: row.gatePolicy,
      split_locked: row.splitLocked,
      split,
      current_round: row.currentRound,
      status: row.status,
      rounds: roundSummaries,
      active_run:
        activeRun === null
          ? null
          : {
              run_id: activeRun.runId,
              round: activeRun.round,
              stage: activeRun.stage,
              status: activeRun.status,
              events_count: activeRun.events.length,
            },
      updated_at: row.updatedAt,
    };
  }
}
