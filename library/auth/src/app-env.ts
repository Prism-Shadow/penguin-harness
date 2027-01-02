/**
 * Hono env and verified auth context injected by auth middleware: `AppEnv`, `AuthContext`,
 * `Amr`, `createAuthContext`, and `resolveRequestAmr`. Owned by `library/auth` so HTTP
 * plumbing (`library/http`) carries zero authentication domain concepts.
 */
import type { UserRow } from "@prismshadow/penguin-library-principal";
import { Amr, assertValidAmrTag, hasConflictingSessionOrigins, isAmrTag } from "./amr.js";

export { Amr, assertValidAmrTag, hasConflictingSessionOrigins, isAmrTag };

/** Verified identity context attached to an authenticated request. */
export interface AuthContext {
  readonly principalId: string;
  readonly isAdmin: boolean;
  /** Authentication Methods References (RFC 8176), e.g. `["password"]`, `["token"]`. */
  readonly amr: readonly string[];
}

export type AppEnv = {
  Variables: {
    user: UserRow;
    /** Verified identity context attached by `authMiddleware` (absent on public routes). */
    authContext?: AuthContext;
    /** Frozen AMR value object for the request (absent on public routes). */
    amr?: Amr;
  };
};

/** Creates a frozen {@link AuthContext} backed by a validated {@link Amr}'s frozen values. */
export function createAuthContext(principalId: string, isAdmin: boolean, amr: Amr): AuthContext {
  return Object.freeze({ principalId, isAdmin, amr: amr.values });
}

/**
 * Resolves validated, non-empty AMR from Hono context variables (`c.var.amr`, falling back to
 * `c.var.authContext.amr` for hosts that populate only `authContext.amr`). Returns `null` when
 * evidence is absent, empty, or invalid.
 */
export function resolveRequestAmr(vars: {
  readonly amr?: Amr;
  readonly authContext?: AuthContext;
}): Amr | null {
  try {
    const rawAmr = vars.amr;
    const raw = rawAmr !== undefined ? rawAmr.values : vars.authContext?.amr;
    if (raw === undefined) return null;
    const amr = rawAmr instanceof Amr ? rawAmr : Amr.from(raw);
    return amr.values.length > 0 ? amr : null;
  } catch {
    return null;
  }
}
