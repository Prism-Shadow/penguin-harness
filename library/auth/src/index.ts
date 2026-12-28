/**
 * The auth domain as a library package: the AuthSessions mechanism (the storage contract
 * its repo implements), the Auth mechanism (the service contract the server's auth stack
 * implements), the SessionVia vocabulary, and what an account keeps beside its preferences —
 * the UserDraftsStore and BackgroundImageStore mechanisms. User identity and the Admin
 * contract live in `@prismshadow/penguin-library-principal`. One package, no server
 * dependencies — packages/server imports these; nothing here imports the server. The repos
 * take the Db capability from `@prismshadow/penguin-library-db`.
 *
 * Subpaths:
 * - `.` - the mechanism contracts plus SessionVia.
 * - `./auth` - the identity contracts module on its own.
 * - `./account-data` - the drafts/background contracts module on its own.
 * - `./repos` (and per-file) - the storing components.
 */
export { AuthSessions, Auth } from "./auth.js";
export type { SessionVia } from "./auth.js";
export { UserDraftsStore, BackgroundImageStore, UserFontsStore } from "./account-data.js";
export type { DraftWrite } from "./account-data.js";
