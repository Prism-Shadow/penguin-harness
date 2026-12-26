/**
 * Public entry of the auth domain package: contracts, shared types, and repos.
 *
 * Subpaths for callers that want one piece without the rest:
 * - `./auth` - Users, AuthSessions, Auth, Admin, SessionVia, UserInfo.
 * - `./authenticator` - Authenticator, AuthFactor, AuthContext, VerifiedAuth.
 * - `./authorizer` - Authorizer, AuthRequirement, AuthzDecision.
 * - `./account-data` - the drafts/background contracts module on its own.
 * - `./repos` (and per-file) - the storing components.
 */
export { Users, AuthSessions, Auth, Admin } from "./auth.js";
export type { SessionVia, UserInfo } from "./auth.js";
export {
  Authenticator,
  AuthenticatorService,
  AuthFactor,
  AuthFactorHost,
} from "./authenticator.js";
export type {
  AuthContext,
  VerifiedAuth,
  RequestCredentials,
  AuthOutcome,
  AuthFactorHostSlots,
} from "./authenticator.js";
export { Authorizer, AuthorizerService } from "./authorizer.js";
export type { AuthRequirement, AuthzDecision } from "./authorizer.js";
export { UserDraftsStore, BackgroundImageStore } from "./account-data.js";
export type { DraftWrite } from "./account-data.js";
export type { UserRow } from "./repos/users.js";
export { AUTH_SCHEMA, AuthSchema } from "./schema.js";
export type { AuthSessionRow, SessionViaValue } from "./repos/auth-sessions.js";
export { default } from "./plugin.js";
