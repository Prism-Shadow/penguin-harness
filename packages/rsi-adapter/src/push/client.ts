/**
 * Outbound `POST /v1/traces/push` to an RSI server. The ingest token is sent as a Bearer and is
 * not written anywhere else. Supports both full `snapshot` and incremental `delta` payloads.
 */
import {
  RSI_ERROR_META,
  RsiError,
  type ConnectionSummary,
  type RsiErrorCode,
  type SessionSnapshot,
  type TracesPushPayload,
  type TracesPushResponse,
} from "@prismshadow/rsi-protocol";
import type { HarnessDriver, RevisionAssigner } from "../drivers/types.js";

export interface PushPayloadArgs {
  serverUrl: string;
  ingestToken: string;
  payload: TracesPushPayload;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

export interface PushSnapshotArgs {
  serverUrl: string;
  ingestToken: string;
  snapshot: SessionSnapshot;
  mode?: "snapshot";
  connection?: ConnectionSummary;
  strict?: boolean;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

export async function pushPayloadToRsiServer(args: PushPayloadArgs): Promise<TracesPushResponse> {
  const base = new URL(args.serverUrl);
  const baseWithSlash = base.href.endsWith("/") ? base.href : `${base.href}/`;
  const url = new URL("v1/traces/push", baseWithSlash);
  const response = await (args.fetch ?? fetch)(url.href, {
    method: "POST",
    redirect: "error",
    headers: {
      authorization: `Bearer ${args.ingestToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(args.payload),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text === "" ? undefined : (JSON.parse(text) as unknown);
  } catch {
    parsed = undefined;
  }
  if (!response.ok) {
    const envelope = errorEnvelope(parsed);
    if (envelope !== null) {
      throw new RsiError(envelope.code, envelope.message, {
        phase: "push_traces",
        retryable: envelope.retryable,
        repair_hint: envelope.repair_hint,
        ...(envelope.details !== undefined ? { details: envelope.details } : {}),
      });
    }
    throw nonEnvelopeHttpError(response.status);
  }
  if (!isPushResponse(parsed)) {
    throw new RsiError("source_unavailable", "The RSI server returned an unexpected body.", {
      phase: "push_traces",
      retryable: true,
    });
  }
  return parsed;
}

export async function pushSnapshotToRsiServer(args: PushSnapshotArgs): Promise<TracesPushResponse> {
  if (args.mode !== undefined && args.mode !== "snapshot") {
    throw new RsiError("invalid_request", 'mode must be "snapshot".', { phase: "push_traces" });
  }
  return pushPayloadToRsiServer({
    serverUrl: args.serverUrl,
    ingestToken: args.ingestToken,
    fetch: args.fetch,
    payload: {
      mode: "snapshot",
      source_id: args.snapshot.source_id,
      ...(args.strict !== undefined ? { strict: args.strict } : {}),
      ...(args.connection !== undefined ? { connection: args.connection } : {}),
      snapshot: args.snapshot,
    },
  });
}

export async function pushAllSessions(args: {
  serverUrl: string;
  ingestToken: string;
  driver: HarnessDriver;
  assignRevision: RevisionAssigner;
  connection?: ConnectionSummary;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<TracesPushResponse[]> {
  const seen = new Set<string>();
  const pushed: TracesPushResponse[] = [];
  for (let page = 1; page <= 10_000; page++) {
    const listed = await args.driver.listTraces({ page, page_size: 200 });
    if (listed.sessions.length === 0) break;
    for (const item of listed.sessions) {
      if (seen.has(item.session_id)) continue;
      seen.add(item.session_id);
      const pulled = await args.driver.pullTrace(
        { session_id: item.session_id },
        args.assignRevision,
      );
      pushed.push(
        await pushSnapshotToRsiServer({
          serverUrl: args.serverUrl,
          ingestToken: args.ingestToken,
          snapshot: pulled.snapshot,
          connection: args.connection,
          fetch: args.fetch,
        }),
      );
    }
    if (!listed.has_more) break;
  }
  return pushed;
}

function nonEnvelopeHttpError(status: number): RsiError {
  if (status === 401) {
    return new RsiError(
      "unauthorized",
      `The RSI server rejected authentication (HTTP ${status}).`,
      {
        phase: "push_traces",
        retryable: false,
      },
    );
  }
  if (status === 403) {
    return new RsiError(
      "permission_denied",
      `The RSI server denied access for this token (HTTP ${status}).`,
      { phase: "push_traces", retryable: false },
    );
  }
  if (status === 413) {
    return new RsiError(
      "payload_too_large",
      `The RSI server or gateway rejected the payload size (HTTP ${status}).`,
      { phase: "push_traces", retryable: false },
    );
  }
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return new RsiError(
      "invalid_request",
      `The RSI server rejected the request (HTTP ${status}).`,
      {
        phase: "push_traces",
        retryable: false,
      },
    );
  }
  return new RsiError("source_unavailable", `The RSI server refused the push (HTTP ${status}).`, {
    phase: "push_traces",
    retryable: true,
  });
}

function isPushResponse(value: unknown): value is TracesPushResponse {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as { accepted?: unknown; stored_revision?: unknown };
  const validAccepted =
    obj.accepted === "stored" || obj.accepted === "duplicate" || obj.accepted === "stale_ignored";
  return (
    validAccepted &&
    typeof obj.stored_revision === "number" &&
    Number.isInteger(obj.stored_revision) &&
    obj.stored_revision >= 0
  );
}

function errorEnvelope(value: unknown): {
  code: RsiErrorCode;
  message: string;
  retryable?: boolean;
  repair_hint?: string;
  details?: Record<string, unknown>;
} | null {
  if (typeof value !== "object" || value === null) return null;
  const error = (value as { error?: unknown }).error;
  if (typeof error !== "object" || error === null) return null;
  const record = error as Record<string, unknown>;
  if (typeof record.code !== "string" || typeof record.message !== "string") return null;
  if (!Object.prototype.hasOwnProperty.call(RSI_ERROR_META, record.code)) return null;
  const details =
    typeof record.details === "object" && record.details !== null && !Array.isArray(record.details)
      ? (record.details as Record<string, unknown>)
      : undefined;
  return {
    code: record.code as RsiErrorCode,
    message: record.message,
    ...(typeof record.retryable === "boolean" ? { retryable: record.retryable } : {}),
    ...(typeof record.repair_hint === "string" && record.repair_hint !== ""
      ? { repair_hint: record.repair_hint }
      : {}),
    ...(details !== undefined ? { details } : {}),
  };
}
