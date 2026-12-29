/**
 * Unified HTTP error: `{error: {code, message, details?}}` response body,
 * with message in English.
 *
 * Routes and services express business errors via throw HttpError; app-level onError
 * uniformly converges these into a JSON response, with unknown errors converged to 500
 * (never leaking internal details to the client).
 *
 * `details` carries the facts a client acts on beside the code — the id a 409 is about, say — so
 * that no client has to parse them out of the message, which is prose and may change.
 *
 * An HttpError is recognised by its brand, not by `instanceof`: a code plugin bundles its own copy
 * of this class (it reaches it through `@prismshadow/penguin-server/plugin`), and `instanceof`
 * against the host's class would miss every refusal its routes throw and answer them 500. The
 * brand is a key in the global symbol registry, so every copy of this module stamps and reads the
 * same one.
 */
import type { Context } from "hono";
import type { ErrorBody, ErrorDetails } from "./types.js";

export type { ErrorBody, ErrorDetails };

const HTTP_ERROR_BRAND = Symbol.for("penguin.http-error");

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds?: number,
    readonly details?: ErrorDetails,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
Object.defineProperty(HttpError.prototype, HTTP_ERROR_BRAND, { value: true });

/**
 * Whether `err` is an HttpError from any copy of this module: it carries the brand and the fields
 * a response is built from. A look-alike without the brand (an error that merely calls itself
 * HttpError) is not one, and stays an unknown error.
 */
export function isHttpError(err: unknown): err is HttpError {
  if (typeof err !== "object" || err === null) return false;
  const e = err as Partial<HttpError> & { [HTTP_ERROR_BRAND]?: unknown };
  return (
    e[HTTP_ERROR_BRAND] === true &&
    typeof e.status === "number" &&
    typeof e.code === "string" &&
    typeof e.message === "string"
  );
}

/**
 * The HttpError an error is answered as, if there is one: itself, or the refusal inside core's
 * `ProjectConfigReadError` (matched by its code, like every error of a plugin's own copy of core).
 * The host's reader refuses a config file it cannot read with the file and the line, and core, which
 * asked for the config, wraps what the reader threw.
 */
export function httpErrorOf(err: unknown): HttpError | undefined {
  if (isHttpError(err)) return err;
  const { code, cause } = (err ?? {}) as { code?: unknown; cause?: unknown };
  return code === "project_config_read_failed" && isHttpError(cause) ? cause : undefined;
}

/** A 400 for a request the route cannot take as it is; validate.ts re-exports it beside its checks. */
export function badRequest(message: string): HttpError {
  return new HttpError(400, "bad_request", message);
}

export function errorBody(code: string, message: string, details?: ErrorDetails): ErrorBody {
  return { error: { code, message, ...(details !== undefined ? { details } : {}) } };
}

/**
 * Model missing a credential: the provider SDK throws this at **client-construction
 * time** (hit by both creating a Session and resuming a Session); the original message
 * is full of environment variable names, meaningless to a user — uniformly replaced
 * with a single actionable sentence. The frontend produces localized text by code
 * (message is only a fallback); see web's lib/api-error.ts.
 */
export function isMissingCredential(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /missing credentials|api[_ ]?key/i.test(message);
}

export function modelCredentialMissing(modelId: string): HttpError {
  return new HttpError(
    400,
    "model_credential_missing",
    `Model ${modelId} has no API key yet. Configure it on the Models page first.`,
  );
}

/** Whether a write failed because the disk is full: a file's error, or SQLite's code for it. */
export function isDiskFull(err: unknown): boolean {
  const { code, errcode } = (err ?? {}) as { code?: unknown; errcode?: unknown };
  return (
    code === "ENOSPC" || code === "EDQUOT" || (typeof errcode === "number" && errcode % 256 === 13)
  );
}

/** SQLite's codes for a disk that takes nothing: read-only, an I/O error, full, not to be opened. */
const DISK_REFUSALS = new Set([8, 10, 13, 14]);

/** Whether the database refused a write for its disk's sake, so that the same write can go through later. */
export function refusedByDisk(err: unknown): boolean {
  const code = (err as { errcode?: unknown } | null)?.errcode;
  return typeof code === "number" && DISK_REFUSALS.has(code & 0xff);
}

/**
 * The one question the HTTP core's error handling asks of the error store — where a failed
 * request goes. A contribution to `HttpModule.errorSink` binds it so HTTP core does not
 * require the observability group to record an error.
 */
export interface HttpErrorSink {
  record(args: { source: "http"; err: unknown; ctx?: { projectId?: string } }): void;
}

/**
 * app.onError handler: maps HttpError (any copy, see httpErrorOf) through as-is; a full disk is
 * answered as one (507 `disk_full`), everything else is logged and converged to 500.
 */
export function handleError(err: Error, c: Context): Response {
  const http = httpErrorOf(err);
  if (http) {
    if (http.retryAfterSeconds !== undefined) {
      c.header("Retry-After", String(http.retryAfterSeconds));
    }
    return c.json(errorBody(http.code, http.message, http.details), http.status as 400);
  }
  // Unknown error: print the stack for diagnosis, but never expose details externally.
  console.error(`[server] Unhandled exception: ${err.stack ?? err.message}`);
  if (isDiskFull(err)) {
    const message = "The disk is full on the computer PenguinHarness runs on. Free some space.";
    return c.json(errorBody("disk_full", message), 507);
  }
  return c.json(errorBody("internal", "Internal server error."), 500);
}
