import type { McpSignInErrorCode } from "./types.js";
import {
  IssuerMismatchError,
  OAuthError,
  OAuthErrorCode,
  RegistrationRejectedError,
} from "@modelcontextprotocol/client";
import { UnreachableError, UnsafeAddressError } from "./guarded-fetch.js";

/** A sign-in that cannot go on, by the reason the person is told. Holds no text a remote server wrote. */
export class McpSignInError extends Error {
  override readonly name = "McpSignInError";
  constructor(
    readonly code: McpSignInErrorCode,
    /** With `issuer_needed`: the issuer whose metadata was found. */
    readonly issuer?: string,
  ) {
    super(code);
  }
}

/** Whether a token endpoint refused the client itself: unknown, or not with this secret. */
export function isUnknownClient(err: unknown): boolean {
  return (
    err instanceof OAuthError &&
    (err.code === OAuthErrorCode.InvalidClient || err.code === OAuthErrorCode.UnauthorizedClient)
  );
}

/** Whether a refresh failed for good: the grant is gone. */
export function isGrantGone(err: unknown): boolean {
  return err instanceof OAuthError && err.code === OAuthErrorCode.InvalidGrant;
}

/** Whatever a step threw, as the reason shown for it; `otherwise` names the step's own refusal. */
export function signInError(err: unknown, otherwise: McpSignInErrorCode): McpSignInError {
  if (err instanceof McpSignInError) return err;
  if (err instanceof UnsafeAddressError) return new McpSignInError("unsafe_address");
  if (err instanceof UnreachableError) return new McpSignInError("unreachable");
  if (err instanceof IssuerMismatchError) return new McpSignInError("issuer_mismatch");
  if (err instanceof RegistrationRejectedError) return new McpSignInError("registration_refused");
  return new McpSignInError(otherwise);
}
