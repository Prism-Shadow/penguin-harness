/**
 * L1 principal identity and directory package (`@prismshadow/penguin-library-principal`).
 *
 * Hosts principal directory contracts (`Users`, `UserFinder`), the public user projection
 * (`UserInfo`, `toUserInfo`), and the SQLite repository (`UsersRepo`, `UserRow`) over
 * `@prismshadow/penguin-library-db`.
 *
 * Subpaths:
 * - `.` - directory contracts, public DTO projection, `UsersRepo`, and `UserRow`.
 * - `./repos/users` - `UsersRepo` and `UserRow` on their own.
 */
export { Users, UserFinder, toUserInfo } from "./users.js";
export type { UserInfo } from "./users.js";
export { UsersRepo } from "./repos/users.js";
export type { UserRow } from "./repos/users.js";
