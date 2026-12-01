import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  RSI_ERROR_META,
  RsiError,
  toRsiErrorEnvelope,
  type RsiErrorCode,
  type RsiErrorPhase,
} from "@prismshadow/rsi-protocol";
import { MAX_SESSION_BYTES } from "../service/ingest.js";

const MIB = 1024 * 1024;

export const TRACES_PUSH_MAX_BYTES = 16 * MIB;
export const SESSIONS_IMPORT_MAX_BYTES = MAX_SESSION_BYTES + 4 * MIB;

export class EdgeRefusal extends Error {
  readonly name = "EdgeRefusal";

  constructor(
    readonly status: number,
    readonly code: RsiErrorCode,
    message: string,
    readonly phase: RsiErrorPhase,
  ) {
    super(message);
  }
}

export function inferPhase(path: string): RsiErrorPhase {
  if (path.includes("/traces/push") || path.includes("/sessions/import")) return "push_traces";
  if (path.includes("/traces")) return "pull_traces";
  if (path.includes("/skills/push")) return "push";
  if (path.includes("/skills/rollback")) return "rollback";
  if (path.includes("/skills")) return "skills";
  if (path.includes("/hooks")) return "hook";
  if (path.includes("/eval")) return "eval";
  return "discovery";
}

export function isJsonContentType(header: string | undefined): boolean {
  if (header === undefined) return false;
  const essence = header.split(";", 1)[0]?.trim().toLowerCase();
  return essence === "application/json";
}

/** Every `/v1` failure, including 404 and 415, leaves as an `RsiErrorEnvelope`. */
export function v1ErrorResponse(err: unknown, c: Context): Response {
  if (err instanceof RsiError) {
    return c.json(toRsiErrorEnvelope(err), err.status as ContentfulStatusCode);
  }
  if (err instanceof EdgeRefusal) {
    const wrapped = new RsiError(err.code, err.message, { phase: err.phase });
    return c.json(toRsiErrorEnvelope(wrapped), err.status as ContentfulStatusCode);
  }
  const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
  console.error(`[rsi-server] Unhandled exception under /v1: ${text}`);
  return c.json(
    toRsiErrorEnvelope(err),
    RSI_ERROR_META.source_unavailable.status as ContentfulStatusCode,
  );
}
