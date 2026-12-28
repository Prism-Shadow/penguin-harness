/** What a failure of the MCP SDK means for the connection and for the call that met it. */
import {
  InsufficientScopeError,
  MissingRequiredClientCapabilityError,
  ProtocolError,
  ProtocolErrorCode,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  SseError,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { SIGN_IN_CHANGED, SIGN_IN_REQUIRED } from "./auth.js";

/** The HTTP status a server refused a request with, when that is what the error says. */
function httpStatus(err: unknown): number | undefined {
  if (err instanceof SdkHttpError) return err.status;
  if (err instanceof SseError) return err.code;
  return undefined;
}

/** The server wants a credential this connection doesn't have. */
export function wantsSignIn(err: unknown): boolean {
  if (err instanceof UnauthorizedError || httpStatus(err) === 401) return true;
  return err instanceof Error && (err as { code?: unknown }).code === SIGN_IN_REQUIRED;
}

/** Another credential took the place of the one this connection was opened with. */
export function signInChanged(err: unknown): boolean {
  return err instanceof Error && (err as { code?: unknown }).code === SIGN_IN_CHANGED;
}

/**
 * The request certainly had no effect, so it may be sent once more over a new connection: it
 * never left (`NotConnected`), or the server no longer knows the session it named (404 to a
 * request that carried a session id). Anything else that went wrong after sending leaves open
 * whether the server acted, and a tool call isn't repeated on a guess.
 */
export function wasNotRun(err: unknown, sessionId: string | undefined): boolean {
  if (err instanceof SdkError && err.code === SdkErrorCode.NotConnected) return true;
  return sessionId !== undefined && httpStatus(err) === 404;
}

/**
 * The server refused the session with a 400, as many do that were restarted, where the protocol
 * says 404. They are told apart from other bad requests by their words, so the call isn't sent
 * again: only the next one opens a new session.
 */
export function refusedSession(err: unknown, sessionId: string | undefined): boolean {
  if (sessionId === undefined || !(err instanceof SdkHttpError) || err.status !== 400) return false;
  return SESSION_REFUSED.test(err.message);
}

/** "No valid session ID provided", "Session not found", "Server not initialized" and their like; not a tool's `session_name`. */
const SESSION_REFUSED =
  /\bsession[ -]?id\b|\b(?:invalid|expired|unknown|no valid) session\b|\bsession (?:is |was |has )?(?:not found|invalid|expired|unknown|terminated|closed)\b|\bserver not initialized\b/i;

/** The connection ended while the request was open. */
export function connectionClosed(err: unknown): boolean {
  return err instanceof SdkError && err.code === SdkErrorCode.ConnectionClosed;
}

/** An HTTP answer that may be different a moment later; only asked for requests that change nothing. */
export function mayPass(err: unknown): boolean {
  const status = httpStatus(err);
  if (status === undefined) return false;
  return status === 408 || status === 429 || (status >= 500 && status !== 501);
}

/**
 * The server answered `initialize` and refused it, as one does that speaks only revision
 * 2026-07-28. Not a credential, an outage or a server that never answered: asking such a one a
 * second way tells nothing new.
 */
export function initializeRefused(err: unknown): boolean {
  if (err instanceof ProtocolError) return true;
  const status = err instanceof SdkHttpError ? err.status : undefined;
  if (status === undefined || status < 400 || status >= 500) return false;
  return ![401, 403, 407, 408, 429].includes(status);
}

/**
 * The sentence for a failure whose own words say little to a model or a user; undefined when
 * the original message serves.
 */
export function explainCallError(err: unknown): string | undefined {
  if (
    (err instanceof SdkError &&
      err.code === SdkErrorCode.UnsupportedResultType &&
      (err.data as { resultType?: unknown } | undefined)?.resultType === "input_required") ||
    (err instanceof ProtocolError && err.code === ProtocolErrorCode.UrlElicitationRequired) ||
    err instanceof MissingRequiredClientCapabilityError
  ) {
    return "This tool asks for input during the call, from the user or the model (MCP elicitation or sampling), which PenguinHarness doesn't support. The call was not completed.";
  }
  if (err instanceof InsufficientScopeError) {
    const scope = err.requiredScope !== undefined ? ` (${err.requiredScope})` : "";
    return `The server refused this call: the sign-in lacks a permission it needs${scope}.`;
  }
  return undefined;
}
