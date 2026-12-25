/**
 * Principal directory contracts and public user projection for L1+.
 *
 * Extracted from `@prismshadow/penguin-library-auth` so durable identity records and lookup
 * contracts sit beside `@prismshadow/penguin-library-db` without authentication dependencies.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { UserRow } from "./repos/users.js";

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
}

/**
 * UserFinder: the narrow read contract route layers ask of the users store — who a session's user
 * id names. Avoids requiring the whole {@link Users} repository interface; {@link UsersRepo}
 * implements both.
 */
@Interface()
export abstract class UserFinder {
  abstract findById(userId: string): UserRow | null;
}

/** UserInfo DTO: public view of a user row (omits passwordHash and unset profile fields). */
export interface UserInfo {
  /** Semantic id, i.e. login name: `^[a-z][a-z0-9_-]{1,31}$`, immutable after creation. */
  userId: string;
  /** Built-in admin (seeded at startup). */
  isAdmin: boolean;
  /** Still using the initial password (seeded/set by admin): frontend prompts the user to change it soon. */
  passwordIsInitial: boolean;
  /**
   * Nickname the account chose (1-32 characters), shown wherever the id would otherwise be.
   * Omitted when unset — every account that predates the Profile page starts without one, and
   * a surface with no value falls back to `userId`.
   */
  displayName?: string;
  /**
   * Avatar as a `data:image/...;base64,` URL, at most 131072 characters. Omitted when unset,
   * and a surface with no value draws the letter placeholder instead.
   */
  avatar?: string;
  createdAt: string;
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
