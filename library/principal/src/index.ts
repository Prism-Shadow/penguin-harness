/**
 * Principal directory contract (`Users`), public user projection (`UserInfo`, `toUserInfo`),
 * and SQLite repository (`UsersRepo`, `UserRow`) over `@prismshadow/penguin-library-db`.
 */
export { Users, toUserInfo } from "./users.js";
export type { UserInfo } from "./users.js";
export { UsersRepo } from "./repos/users.js";
export type { UserRow } from "./repos/users.js";
