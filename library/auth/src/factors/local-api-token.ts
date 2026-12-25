/**
 * Built-in local API token verifier (`LocalApiTokenVerifier`, id `"local-api-token"`).
 *
 * Implements {@link TokenVerifier} over the boot-scoped `<root>/api-token` held in
 * {@link AuthRuntimeState}, authenticating machine-local callers as the built-in admin with
 * `amr: ["token"]`.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { tokensEqual } from "../api-token.js";
import type { UserFinder } from "../auth.js";
import type { AuthContext, TokenVerifier } from "../authenticator.js";
import type { AuthRuntimeState } from "../runtime-state.js";
import { ADMIN_USER_ID } from "../service.js";
import type { AuthClock } from "../service.js";

/** Verifier id for the process-local `<root>/api-token` credential. */
export const LOCAL_API_TOKEN_VERIFIER_ID = "local-api-token";

@Component({ name: "LocalApiTokenVerifier" })
export class LocalApiTokenVerifier implements TokenVerifier {
  readonly id = LOCAL_API_TOKEN_VERIFIER_ID;

  @Use() private readonly state!: AuthRuntimeState;
  @Use() private readonly users!: UserFinder;
  @Use() private readonly clock!: AuthClock;

  verifyBearer(token: string): AuthContext | null {
    const expected = this.state.apiToken;
    if (expected === null || token.length === 0) return null;
    if (!tokensEqual(token, expected)) return null;
    const admin = this.users.findById(ADMIN_USER_ID);
    if (admin === null) return null;
    return {
      principalId: admin.userId,
      amr: ["token"],
      authTime: this.clock.now().toISOString(),
    };
  }
}
