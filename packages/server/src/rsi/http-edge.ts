/**
 * What the platform's global HTTP guards owe `/api/rsi/v1` (PRFC-0028): a body cap sized for
 * the protocol rather than the admin's attachment budget, and the protocol's own error body on
 * every refusal, including the ones that answer before the group runs.
 *
 * The group is mounted `origin: "own"` and answers its callers with a Bearer alone. It sends no
 * CORS header, ever: an adapter is a program on the source machine, not a page.
 */
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { RSI_ERROR_META, RsiError, toRsiErrorEnvelope } from "@prismshadow/rsi-protocol";
import type { RsiErrorCode, RsiErrorPhase } from "@prismshadow/rsi-protocol";
import { isHttpError } from "../http/errors.js";
import type { HttpError } from "../http/errors.js";
import { MAX_SESSION_BYTES } from "./ingest.js";

export const RSI_PREFIX = "/api/rsi/v1";

const MB = 1024 * 1024;

/**
 * `traces.push` carries up to 16 MB (PRFC-0028); `skills.push` a 14 MB bundle in a 20 MB JSON
 * body. The in-process `sessions/import` route takes what the platform's own `traces.pull`
 * returned, and a legal Session holds up to 64 MB, so it gets that ceiling (plus envelope
 * headroom) rather than the push cap.
 */
const TRACES_PUSH_BYTES = 16 * MB;
const SKILLS_PUSH_BYTES = 20 * MB;
const SESSIONS_IMPORT_BYTES = MAX_SESSION_BYTES + 4 * MB;
const SESSIONS_IMPORT_PATH = /^\/api\/projects\/[^/]+\/rsi\/sessions\/import$/;

export function isRsiPath(path: string): boolean {
  return path === RSI_PREFIX || path.startsWith(`${RSI_PREFIX}/`);
}

/** The body cap of the protocol's large push/import endpoints; null for every other request. */
export function rsiBodyLimitBytes(method: string, path: string): number | null {
  if (method !== "POST") return null;
  if (path === `${RSI_PREFIX}/traces/push`) return TRACES_PUSH_BYTES;
  if (SESSIONS_IMPORT_PATH.test(path)) return SESSIONS_IMPORT_BYTES;
  if (path === `${RSI_PREFIX}/skills/push`) return SKILLS_PUSH_BYTES;
  return null;
}

/** The phase a failure on this path belongs to, for a refusal made before any handler said. */
function inferPhase(path: string): RsiErrorPhase {
  const rest = path.slice(RSI_PREFIX.length);
  if (rest.startsWith("/traces/push")) return "push_traces";
  if (rest.startsWith("/traces")) return "pull_traces";
  if (rest.startsWith("/skills/push")) return "push";
  if (rest.startsWith("/skills/rollback")) return "rollback";
  if (rest.startsWith("/skills")) return "skills";
  if (rest.startsWith("/hooks")) return "hook";
  if (rest.startsWith("/eval")) return "eval";
  return "discovery";
}

interface Refusal {
  code: RsiErrorCode;
  status: number;
}

/** A guard's HttpError as a protocol code; null for a server failure, which is not the caller's. */
function refusalOf(err: HttpError, path: string): Refusal | null {
  if (err.status >= 500) return null;
  switch (err.status) {
    case 401:
      return { code: "unauthorized", status: 401 };
    case 403:
      return { code: "permission_denied", status: 403 };
    case 413:
      return {
        code: path.startsWith(`${RSI_PREFIX}/skills/push`)
          ? "skill_too_large"
          : "payload_too_large",
        status: 413,
      };
    default:
      // 415 (not JSON), 400 and the 404 of a path nothing serves: the request is malformed.
      return { code: "invalid_request", status: err.status };
  }
}

/**
 * The answer to any failure under `/api/rsi/v1`, always an `RsiErrorEnvelope`. A foreign
 * exception becomes the fixed `source_unavailable` body: its text may hold paths or rubric
 * fragments the protocol must not send.
 */
export function rsiErrorResponse(err: unknown, c: Context): Response {
  if (err instanceof RsiError) {
    return c.json(toRsiErrorEnvelope(err), err.status as ContentfulStatusCode);
  }
  if (isHttpError(err)) {
    const refusal = refusalOf(err, c.req.path);
    if (refusal !== null) {
      const phase = inferPhase(c.req.path);
      const mapped = new RsiError(refusal.code, err.message, { phase });
      return c.json(toRsiErrorEnvelope(mapped), refusal.status as ContentfulStatusCode);
    }
  }
  const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
  console.error(`[server] Unhandled exception under ${RSI_PREFIX}: ${text}`);
  return c.json(
    toRsiErrorEnvelope(err),
    RSI_ERROR_META.source_unavailable.status as ContentfulStatusCode,
  );
}
