/**
 * The auth mechanisms: what a node may require, declared apart from what implements it.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { UserInfo, UserRow } from "@prismshadow/penguin-library-principal";
import type { AuthSessionRow, SessionViaValue } from "./repos/auth-sessions.js";

/** AuthSessions: the mechanism AuthSessionsRepo implements. */
@Interface()
export abstract class AuthSessions {
  abstract issue(opts: {
    userId: string;
    via: SessionViaValue;
    now: Date;
    ttlMs: number;
    maxTtlMs?: number;
  }): { token: string; expiresAt: string };
  abstract insert(row: AuthSessionRow): void;
  abstract findByTokenHash(tokenHash: string): AuthSessionRow | null;
  abstract touch(tokenHash: string, expiresAt: string): void;
  abstract delete(tokenHash: string): void;
  abstract deleteExpired(nowIso: string): void;
  abstract anyOfPerson(): boolean;
  abstract deleteByUser(userId: string): void;
  abstract deleteByUserAndVia(userId: string, via: SessionViaValue): void;
}

/** From packages/server: SessionVia (was auth/service.ts). The contract names it, so the type lives with the contract. */
export type SessionVia = "password" | "desktop" | "setup" | "remote" | "token";

/** Auth: the mechanism AuthService implements. */
@Interface()
export abstract class Auth {
  abstract readonly sessionTtlMs: number;
  abstract mintFirstLogin(): string | null;
  abstract adminPasswordIs(password: string): Promise<boolean>;
  abstract seedAdmin(): Promise<void>;
  abstract redeemFirstLogin(given: string): string | null;
  abstract adminPasswordIsInitial(): boolean;
  abstract login(userId: string, password: string): Promise<{ user: UserInfo; token: string }>;
  abstract issueRemoteSession(): { token: string; expiresAt: string; maxAgeSeconds: number };
  abstract changePassword(userId: string, oldPassword: string, newPassword: string): Promise<void>;
  abstract setInitialPassword(userId: string, newPassword: string): Promise<void>;
  abstract logout(token: string): void;
  abstract localApiToken(): string | null;
  abstract authenticateApiToken(token: string): { user: UserRow; via: SessionVia } | null;
  abstract authenticateWithMeta(
    token: string,
  ): { user: UserRow; via: SessionVia; byPerson: boolean; renewed: boolean } | null;
  abstract sessionIsLive(token: string): boolean;
  abstract isAdmin(userId: string): boolean;
}

/** Admin: the mechanism AdminService implements. */
@Interface()
export abstract class Admin {
  abstract listUsers(): UserInfo[];
  /** `byProgram` says that no person's sign-in is behind the call; the same for a reset. */
  abstract createUser(userId: string, password: string, byProgram: boolean): Promise<UserInfo>;
  abstract resetPassword(userId: string, password: string, byProgram: boolean): Promise<void>;
  abstract deleteUser(userId: string, byPerson?: boolean): Promise<void>;
}
