/**
 * Principal directory contract (`Users`), user-management contract (`Admin`), built-in admin
 * identifier (`ADMIN_USER_ID`), public user projection (`UserInfo`, `toUserInfo`), and SQLite
 * repository (`UsersRepo`, `UserRow`) over `@prismshadow/penguin-library-db`.
 */
export { ADMIN_USER_ID, Admin, Users, toUserInfo } from "./users.js";
export type { UserInfo } from "./types.js";
export { UsersRepo, pendingInitialProjectOwner, finishInitialProject } from "./repos/users.js";
export type { UserRow } from "./repos/users.js";
