/**
 * The Codex harness driver: rollout discovery and capture for `traces.*`, the Codex Skills root,
 * plus the hook lifecycle and evaluation surface when those are wired. Every capability it
 * reports is one it actually performs — `eval.run` is false unless an isolation backend was
 * probed successfully.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type {
  HarnessCapabilities,
  HarnessType,
  RsiErrorPhase,
  SessionSnapshot,
  TraceListItem,
  TracesListResponse,
  TracesPullResponse,
} from "@prismshadow/rsi-protocol";
import { HOOK_EVENTS, RsiError } from "@prismshadow/rsi-protocol";
import type { AdapterConfig } from "../../config.js";
import type { AdapterDatabase } from "../../db.js";
import type { HarnessDriver, ListTracesArgs, PullTraceArgs, RevisionAssigner } from "../types.js";
import { CaptureQueue } from "../../queue/capture.js";
import { reconstructPushPayload } from "../../queue/deliver.js";
import type { QueueStore } from "../../queue/store.js";
import type { CodexHooks } from "./hooks.js";
import type { EvalRunner } from "./eval-runner.js";
import { normalizeRolloutEntries } from "./normalize.js";
import {
  discoverRolloutFiles,
  listDiscoveredRollouts,
  readRolloutIncremental,
  rolloutFileState,
} from "./rollout.js";

export interface CodexDriverOptions {
  config: AdapterConfig;
  db: AdapterDatabase;
  hooks?: CodexHooks;
  evalRunner?: EvalRunner;
  /** True only when an execution backend this build implements was probed successfully. */
  evalAvailable: boolean;
  capture?: CaptureQueue;
}

export class CodexDriver implements HarnessDriver {
  readonly harnessType: HarnessType = "codex";
  private readonly capture: CaptureQueue;

  constructor(private readonly options: CodexDriverOptions) {
    this.capture = options.capture ?? new CaptureQueue(options.db.queue);
  }

  capabilities(): HarnessCapabilities {
    const { hooks, evalRunner, evalAvailable } = this.options;
    return {
      traces: { list: true, pull: true, push: true, source_replay: true },
      skills: {
        pull: true,
        push: true,
        rollback: true,
        needs_manual_approval: false,
        scopes: [],
        writable: true,
      },
      hooks:
        hooks === undefined
          ? { install: false, events: [] }
          : { install: true, events: [...HOOK_EVENTS] },
      eval: { run: evalAvailable && evalRunner !== undefined },
    };
  }

  async listTraces(req: ListTracesArgs): Promise<TracesListResponse> {
    const rollouts = await discoverRolloutFiles(this.options.config.codexHome);
    const { items, hasMore } = listDiscoveredRollouts(rollouts, {
      ...(req.workspace !== undefined ? { workspace: req.workspace } : {}),
      ...(req.page !== undefined ? { page: req.page } : {}),
      ...(req.page_size !== undefined ? { pageSize: req.page_size } : {}),
    });
    const sessions: TraceListItem[] = items.map((item) => ({
      session_id: item.sessionId,
      source_id: this.options.config.sourceId,
      harness_type: "codex",
      status: "unknown",
      started_at: item.startedAt,
      source_updated_at: item.updatedAt,
      ...(item.workspace !== null ? { workspace: item.workspace } : {}),
    }));
    return {
      sessions,
      page: req.page ?? 1,
      page_size: req.page_size ?? 50,
      has_more: hasMore,
    };
  }

  async pullTrace(
    req: PullTraceArgs,
    _assignRevision: RevisionAssigner,
  ): Promise<TracesPullResponse> {
    const { config, db } = this.options;
    const existing = db.queue.getSession(config.sourceId, req.session_id);

    // A repeat pull of unchanged bytes needs neither discovery nor parsing: the stored cursor is
    // the whole answer. This is the common polling case.
    if (existing !== null && existsSync(existing.rolloutPath)) {
      const state = await rolloutFileState(existing.rolloutPath);
      if (
        state !== null &&
        state.size === existing.byteOffset &&
        state.identity === existing.fileIdentity
      ) {
        const snapshot = snapshotOf(db.queue, config.sourceId, req.session_id);
        if (snapshot !== null) return { snapshot };
      }
    }

    const rollouts = await discoverRolloutFiles(config.codexHome);
    const rollout = rollouts.find((item) => item.sessionId === req.session_id);
    if (rollout === undefined) {
      throw new RsiError("session_not_found", `No rollout for session ${req.session_id}.`, {
        phase: "pull_traces",
      });
    }

    const read = await readRolloutIncremental(rollout.filePath);
    const normalized = normalizeRolloutEntries(read.entries, rollout.sessionId, {
      sourceId: config.sourceId,
    });
    const result = await this.capture.captureSession({
      sourceId: config.sourceId,
      sessionId: rollout.sessionId,
      harnessType: "codex",
      ...(rollout.cliVersion !== null ? { harnessVersion: rollout.cliVersion } : {}),
      normalization: "normalized",
      ...(rollout.workspace !== null ? { workspace: rollout.workspace } : {}),
      childSessions: normalized.childSessions,
      startedAt: rollout.startedAt,
      startedAtSource: "rollout",
      updatedAt: rollout.updatedAt,
      status: "unknown",
      visibility: normalized.visibility,
      gaps: normalized.gaps,
      ...(normalized.activeSkills !== undefined ? { activeSkills: normalized.activeSkills } : {}),
      ...(normalized.skillEvidence !== undefined
        ? { skillEvidence: normalized.skillEvidence }
        : {}),
      homeRef: rollout.homeRef,
      rolloutPath: rollout.filePath,
      fileIdentity: read.fileIdentity,
      byteOffset: read.byteOffset,
      records: normalized.records,
      captureState: "active",
    });
    if (result.status === "quota_halted") {
      throw new RsiError(
        "not_synced_yet",
        `Capture is paused (${result.reason}); the session will sync after the queue drains.`,
        { phase: "pull_traces" },
      );
    }

    const snapshot = snapshotOf(db.queue, config.sourceId, rollout.sessionId);
    if (snapshot === null) {
      throw new RsiError("source_unavailable", "The captured revision is not readable.", {
        phase: "pull_traces",
      });
    }
    return { snapshot };
  }

  async resolveSkillsDir(_agentId: string, _phase: RsiErrorPhase): Promise<string> {
    return path.join(this.options.config.codexHome, "skills");
  }

  get hooks(): CodexHooks | undefined {
    return this.options.hooks;
  }

  evalRun(body: unknown) {
    const runner = this.options.evalRunner;
    if (runner === undefined) {
      throw new RsiError("unsupported_capability", "Evaluation is not configured.", {
        phase: "eval",
      });
    }
    return runner.run(body);
  }

  evalJob(jobId: string) {
    const runner = this.options.evalRunner;
    if (runner === undefined) {
      throw new RsiError("unsupported_capability", "Evaluation is not configured.", {
        phase: "eval",
      });
    }
    return runner.job(jobId);
  }
}

/** The full snapshot at a session's latest revision, with the queue's row-count integrity check. */
function snapshotOf(
  queue: QueueStore,
  sourceId: string,
  sessionId: string,
): SessionSnapshot | null {
  const latest = queue.getLatestRevision(sourceId, sessionId);
  if (latest === null) return null;
  const payload = reconstructPushPayload(queue, {
    ...latest,
    mode: "snapshot",
    baseRevision: null,
  });
  return payload.mode === "snapshot" ? payload.snapshot : null;
}
