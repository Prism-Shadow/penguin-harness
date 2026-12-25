/**
 * Built-in password authentication factor (`PasswordFactor`, factor id `"password"`).
 *
 * Implements {@link AuthFactor} with per-account exponential backoff throttling and timing-safe
 * dummy scrypt derivation so missing accounts and wrong passwords cost the same time and return
 * the same 401 error.
 */
import { randomBytes } from "node:crypto";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { Users } from "../auth.js";
import type { AuthFactor } from "../authenticator.js";
import { verifyAccountPassword } from "../password.js";
import type { PasswordHasher } from "../password.js";
import type { AuthClock } from "../service.js";

const LOGIN_FREE_ATTEMPTS = 5;
const LOGIN_BACKOFF_START_MS = 1000;
const LOGIN_BACKOFF_CAP_MS = 60_000;
const LOGIN_FAILURE_IDLE_MS = 15 * 60_000;

export interface PasswordFactorPayload {
  readonly userId?: string;
  readonly password: string;
}

@Component({ name: "PasswordFactor" })
export class PasswordFactor implements AuthFactor {
  readonly id = "password";

  @Use() private readonly users!: Users;
  @Use() private readonly hasher!: PasswordHasher;
  @Use() private readonly clock!: AuthClock;

  private readonly loginFailures = new Map<string, { failures: number; lastFailureAt: number }>();
  private dummyHash: string | null = null;

  resetThrottle(userId: string): void {
    this.loginFailures.delete(userId);
  }

  async verify(input: {
    readonly payload: unknown;
    readonly principalId?: string;
  }): Promise<{ readonly principalId: string; readonly amr: string }> {
    const body = input.payload as Partial<PasswordFactorPayload> | null | undefined;
    const password = typeof body?.password === "string" ? body.password : "";
    const givenUserId = typeof body?.userId === "string" ? body.userId : undefined;
    const userId = input.principalId ?? givenUserId;
    if (!userId || password === "") {
      throw new HttpError(400, "invalid_credentials", "Username and password are required.");
    }
    if (
      input.principalId !== undefined &&
      givenUserId !== undefined &&
      givenUserId !== input.principalId
    ) {
      throw new HttpError(
        403,
        "principal_mismatch",
        "Credential user does not match active principal.",
      );
    }

    const nowMs = this.clock.now().getTime();
    for (const [key, entry] of this.loginFailures) {
      if (nowMs - entry.lastFailureAt > LOGIN_FAILURE_IDLE_MS) this.loginFailures.delete(key);
    }
    const failed = this.loginFailures.get(userId);
    if (failed) {
      const readyAt = failed.lastFailureAt + this.loginDelayMs(failed.failures);
      if (nowMs < readyAt) {
        throw new HttpError(
          429,
          "too_many_attempts",
          `Too many failed sign-in attempts. Try again in ${Math.ceil((readyAt - nowMs) / 1000)}s.`,
        );
      }
    }

    const row = this.users.findById(userId);
    const ok = await verifyAccountPassword(password, row?.passwordHash ?? null, () =>
      this.loginDummyHash(),
    );
    if (!row || !ok) {
      this.loginFailures.set(userId, {
        failures: (failed?.failures ?? 0) + 1,
        lastFailureAt: this.clock.now().getTime(),
      });
      throw new HttpError(401, "invalid_credentials", "Incorrect username or password.");
    }

    this.loginFailures.delete(userId);
    return { principalId: row.userId, amr: "password" };
  }

  private async loginDummyHash(): Promise<string> {
    this.dummyHash ??= await this.hasher.hash(randomBytes(18).toString("base64url"));
    return this.dummyHash;
  }

  private loginDelayMs(failures: number): number {
    const excess = failures - LOGIN_FREE_ATTEMPTS;
    if (excess <= 0) return 0;
    return Math.min(LOGIN_BACKOFF_START_MS * 2 ** (excess - 1), LOGIN_BACKOFF_CAP_MS);
  }
}
