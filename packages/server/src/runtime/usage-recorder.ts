/**
 * Usage persistence.
 *
 * Consumes the Session output stream:
 *   - A subagent's `session_meta` (carrying origin) → registers the mapping "origin's
 *     last session_id → (provider, model_id)" (a subagent may use a different Model, so
 *     cost is priced against the actual Model used);
 *   - `token_usage` → inserts one usage_records row: the four token fields come from
 *     `payload.request` (per-Request increment; subagents are recorded one row at a
 *     time, with `session_id` attributed to their owning main Session). Only tokens are
 *     persisted, not cost — pricing may be added later, and cost is computed on the fly
 *     against current pricing when usage-service queries.
 * The attribution key is always the paired reference `(provider, model_id)` (the same
 * model_id name across different vendors is attributed separately).
 */
import { isEventMessage, isSessionMeta } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { formatLocalDate } from "@prismshadow/penguin-library-observability/dates";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Clock } from "../hmr/capabilities.js";
import type {
  UsageContext,
  UsageRecording,
  UsageStore,
} from "@prismshadow/penguin-library-observability";
import type { Projects } from "@prismshadow/penguin-library-project";

/** Attribution context for one record (top-level Session scope). */

/** Cap on the subagent attribution mapping: over the limit, evicts the oldest by insertion order (an evicted entry falls back to the main Session's Model attribution). */
export const ORIGIN_MODELS_MAX = 1000;

@Component()
export class UsageRecorder implements UsageRecording {
  /** Subagent model attribution mapping: origin's last session_id → paired reference (session_id is globally unique). */
  private readonly originModels = new Map<string, { provider: string; modelId: string }>();
  /** One request at a time per Session: whether its streamed request_begin has been metered. */
  private readonly requests = new Map<string, boolean>();
  /**
   * Sessions inside a compaction span: its requests bill their usage alone, no failed Request
   * row (a failed attempt is the compaction's, which its `compaction_end` reports).
   */
  private readonly compacting = new Set<string>();
  /** Explicit `(provider, modelId)` stamped on an active main-session `request_begin` (e.g. auxiliary `summarize.model`). */
  private readonly activeRequestModels = new Map<string, { provider: string; modelId: string }>();

  @Use() private readonly usage!: UsageStore;
  @Use() private readonly clock!: Clock;
  @Use() private readonly projects!: Projects;

  /**
   * Standalone usage — a request beside the Session's own (its title, or a tool request through
   * ProjectModelRequests) — never touches the Session's request bookkeeping: its `token_usage` is
   * one row, and its failed `request_end` one 0-token row with the status, even while the Session's
   * own request or compaction is in flight. `ctx.purpose` is written to the row as it is.
   */
  async record(
    ctx: UsageContext,
    msg: AmspRecord,
    source: "stream" | "standalone" = "stream",
  ): Promise<void> {
    if (isSessionMeta(msg) && msg.origin && msg.origin.length > 0) {
      const originSessionId = msg.origin[msg.origin.length - 1]!;
      // Bounded mapping (avoids unbounded growth over a long-running process): re-inserting refreshes insertion order, over the limit evicts the oldest.
      this.originModels.delete(originSessionId);
      this.originModels.set(originSessionId, {
        provider: msg.payload.provider,
        modelId: msg.payload.model_id,
      });
      if (this.originModels.size > ORIGIN_MODELS_MAX) {
        const oldest = this.originModels.keys().next().value;
        if (oldest !== undefined) this.originModels.delete(oldest);
      }
      return;
    }
    if (!isEventMessage(msg)) return;
    const payload = msg.payload as {
      type?: string;
      request?: { cache_read: number; cache_write: number; output: number; total: number };
      status?: string;
      error_code?: string;
      provider?: string;
      model_id?: string;
    };

    const originSessionId =
      msg.origin && msg.origin.length > 0 ? msg.origin[msg.origin.length - 1]! : null;
    const requestSessionId = originSessionId ?? ctx.sessionId;
    const standalone = source === "standalone";
    if (!standalone) {
      if (payload.type === "compaction_begin") {
        this.compacting.add(requestSessionId);
        this.activeRequestModels.delete(requestSessionId);
      } else if (payload.type === "compaction_end") {
        this.compacting.delete(requestSessionId);
        this.activeRequestModels.delete(requestSessionId);
      }
      if (payload.type === "request_begin") {
        if (typeof payload.provider === "string" && typeof payload.model_id === "string") {
          this.activeRequestModels.set(requestSessionId, {
            provider: payload.provider,
            modelId: payload.model_id,
          });
        } else {
          this.activeRequestModels.delete(requestSessionId);
        }
      }
      if (
        (payload.type === "request_begin" || payload.type === "request_end") &&
        this.compacting.has(requestSessionId)
      ) {
        return;
      }
      if (payload.type === "request_begin") {
        this.requests.set(requestSessionId, false);
        return;
      }
    }
    const metered = !standalone && this.requests.get(requestSessionId) === true;
    if (payload.type === "request_end" && !standalone) this.requests.delete(requestSessionId);
    // A request that outlived its Project's deletion (past the deletion's wait) is billed to
    // nothing: its row would outlive the Project, and count for a later one given its id.
    const billable = payload.type === "token_usage" || payload.type === "request_end";
    if (billable && this.projects.findById(ctx.projectId) === null) return;
    // Empty origin → explicit `request_begin.{provider, model_id}` (if any), else main session's Model;
    // non-empty origin → subagent mapping, falling back to the main Session's Model on a miss.
    const explicitMainModel =
      !standalone && originSessionId === null
        ? this.activeRequestModels.get(requestSessionId)
        : undefined;
    const ref =
      originSessionId === null
        ? (explicitMainModel ?? { provider: ctx.provider, modelId: ctx.modelId })
        : (this.originModels.get(originSessionId) ?? {
            provider: ctx.provider,
            modelId: ctx.modelId,
          });
    const now = this.clock.now();
    const base = {
      ts: now.toISOString(),
      date: formatLocalDate(now),
      projectId: ctx.projectId,
      agentId: ctx.agentId,
      sessionId: ctx.sessionId,
      originSessionId,
      provider: ref.provider,
      modelId: ref.modelId,
      ...(ctx.purpose !== undefined ? { purpose: ctx.purpose } : {}),
    };

    if (payload.type === "token_usage" && payload.request) {
      // A successful request: persist along with tokens (status defaults to completed).
      const r = payload.request;
      this.usage.insert({
        ...base,
        cacheRead: r.cache_read,
        cacheWrite: r.cache_write,
        output: r.output,
        total: r.total,
      });
      // A compaction's request boundaries are skipped above. Do not
      // retain state for those unpaired records after the compaction has finished.
      if (source === "stream" && this.requests.has(requestSessionId)) {
        this.requests.set(requestSessionId, true);
      }
      return;
    }
    // A failed request (request_end and not completed, with no token_usage): persist 0 tokens
    // + status, feeding the "model success rate" stat. A successful request is already counted
    // once via token_usage, even if an abnormal finish reason made it retryable. Preserve
    // the output-cap exception for streams that did not supply a request_begin as well.
    if (
      payload.type === "request_end" &&
      payload.status &&
      payload.status !== "completed" &&
      !metered &&
      payload.error_code !== "output_truncated"
    ) {
      this.usage.insert({
        ...base,
        cacheRead: 0,
        cacheWrite: 0,
        output: 0,
        total: 0,
        status: payload.status,
      });
    }
  }
}
