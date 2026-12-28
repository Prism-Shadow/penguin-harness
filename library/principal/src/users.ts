/**
 * Principal directory contract and public user projection over `@prismshadow/penguin-library-db`.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { UserInfo } from "./types.js";
import type { UserRow } from "./repos/users.js";

/** Built-in admin user_id. */
export const ADMIN_USER_ID = "admin";

/** Users: the durable user directory contract implemented by {@link UsersRepo}. */
@Interface()
export abstract class Users {
  abstract insert(row: UserRow): void;
  abstract findById(userId: string): UserRow | null;
  abstract list(): UserRow[];
  abstract count(): number;
  abstract updatePassword(userId: string, passwordHash: string, isInitial: boolean): void;
  abstract updateProfile(
    userId: string,
    patch: { displayName?: string | null; avatar?: string | null },
  ): void;
  abstract delete(userId: string): void;
  /** Notes who set the account's password last: a program (the local API token, or a sign-in made from it) or a person. */
  abstract notePasswordSetBy(userId: string, program: boolean): void;
  abstract passwordSetByProgram(userId: string): boolean;
}

/** Admin: the user-management service contract (list, create, password reset, delete). */
@Interface()
export abstract class Admin {
  abstract listUsers(): UserInfo[];
  /** `byProgram` says that no person's sign-in is behind the call; the same for a reset. */
  abstract createUser(userId: string, password: string, byProgram: boolean): Promise<UserInfo>;
  abstract resetPassword(userId: string, password: string, byProgram: boolean): Promise<void>;
  abstract deleteUser(userId: string, byPerson?: boolean): Promise<void>;
}

/** Row -> DTO. The two profile columns are omitted rather than sent as null when unset. */
export function toUserInfo(row: UserRow): UserInfo {
  return {
    userId: row.userId,
    isAdmin: row.isAdmin,
    passwordIsInitial: row.passwordIsInitial,
    ...(row.displayName !== null ? { displayName: row.displayName } : {}),
    ...(row.avatar !== null ? { avatar: row.avatar } : {}),
    createdAt: row.createdAt,
  };
}
