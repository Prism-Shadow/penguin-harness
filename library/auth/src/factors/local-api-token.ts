/**
 * Built-in local API token verifier (`LocalApiTokenVerifier`, id `"local-api-token"`).
 *
 * Implements {@link TokenVerifier} over the boot-scoped `<root>/api-token` held in
 * {@link AuthRuntimeState}, authenticating machine-local callers as the built-in admin with
 * `amr: ["token"]`. Principal lookup stays in the inbound middleware/caller to avoid
 * querying the users store twice per request.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { tokensEqual } from "../api-token.js";
import type { AuthContext, TokenVerifier } from "../authenticator.js";
import type { AuthRuntimeState } from "../runtime-state.js";
import { ADMIN_USER_ID } from "../service.js";
import type { AuthClock } from "../service.js";

@Component({ name: "LocalApiTokenVerifier" })
export class LocalApiTokenVerifier implements TokenVerifier {
  readonly id = "local-api-token";

  @Use() private readonly state!: AuthRuntimeState;
  @Use() private readonly clock!: AuthClock;

  verifyBearer(token: string): AuthContext | null {
    const expected = this.state.apiToken;
    if (expected === null || token.length === 0) return null;
    if (!tokensEqual(token, expected)) return null;
    return {
      principalId: ADMIN_USER_ID,
      amr: ["token"],
      authTime: this.clock.now().toISOString(),
    };
  }
}
