/**
 * The auth contracts and account storage ports. The user directory and Admin are
 * provided by @prismshadow/penguin-library-principal.
 */
export { AuthSessions, Auth } from "./auth.js";
export type { SessionVia } from "./auth.js";
export { Amr, assertValidAmrTag, hasConflictingSessionOrigins, isAmrTag } from "./amr.js";
export { createAuthContext, resolveRequestAmr } from "./app-env.js";
export type { AppEnv, AuthContext } from "./app-env.js";
export { Authenticator } from "./authenticator.js";
export { Authorizer } from "./authorizer.js";
export { UserDraftsStore, BackgroundImageStore } from "./account-data.js";
export type { DraftWrite } from "./account-data.js";
export { AUTH_SCHEMA, AuthSchema } from "./schema.js";
export type { AuthSessionRow, SessionViaValue } from "./repos/auth-sessions.js";
export { default } from "./plugin.js";
