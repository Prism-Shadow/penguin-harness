/**
 * Every refusal under `/v1` leaves as an `RsiErrorEnvelope`. Status codes that the error table
 * does not use on their own (404, 415) still carry the table's code and the HTTP status of the
 * guard that refused.
 */
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  RSI_ERROR_META,
  RsiError,
  toRsiErrorEnvelope,
  type RsiErrorCode,
  type RsiErrorPhase,
} from "@prismshadow/rsi-protocol";

export const SKILLS_PUSH_BODY_LIMIT = 20 * 1024 * 1024;

/** A guard whose HTTP status is not the code's table status (404 and 415). */
export class HttpRefusal extends Error {
  constructor(
    readonly status: 404 | 415,
    readonly code: RsiErrorCode,
    message: string,
    readonly phase: RsiErrorPhase,
  ) {
    super(message);
    this.name = "HttpRefusal";
  }
}

export function errorResponse(c: Context, error: unknown, status?: number): Response {
  if (error instanceof RsiError) {
    return c.json(toRsiErrorEnvelope(error), (status ?? error.status) as ContentfulStatusCode);
  }
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`[rsi-adapter] ${text}`);
  return c.json(
    toRsiErrorEnvelope(error),
    (status ?? RSI_ERROR_META.source_unavailable.status) as ContentfulStatusCode,
  );
}

export function refuse(
  c: Context,
  status: 404 | 415,
  code: RsiErrorCode,
  message: string,
  phase: RsiErrorPhase,
): Response {
  return errorResponse(c, new RsiError(code, message, { phase }), status);
}

export function inferPhase(path: string): RsiErrorPhase {
  if (path.includes("/traces")) return "pull_traces";
  if (path.includes("/skills/push")) return "push";
  if (path.includes("/skills/rollback")) return "rollback";
  if (path.includes("/skills")) return "skills";
  if (path.includes("/hooks")) return "hook";
  if (path.includes("/eval")) return "eval";
  return "discovery";
}

export function jsonMediaType(header: string | undefined): boolean {
  const essence = header?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return essence === "application/json";
}
