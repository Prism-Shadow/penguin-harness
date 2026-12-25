/**
 * Authorization contract (`Authorizer`).
 *
 * Centralizes system-level authorization decisions (admin checks, human-only writes, and
 * required authentication factors) behind one contract so routes and relays do not scatter
 * ad-hoc role or session-origin checks.
 */
import { Component, Interface, Use } from "@prismshadow/penguin-core/kernel";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { UserFinder } from "./auth.js";
import { isHumanAuthContext } from "./authenticator.js";
import type { AuthContext } from "./authenticator.js";

/** Authorization requirement evaluated against an authenticated {@link AuthContext}. */
export type AuthRequirement =
  | { readonly kind: "admin" }
  | { readonly kind: "human" }
  | { readonly kind: "amr"; readonly factor: string };

/** Structured authorization decision returned by {@link Authorizer.check}. */
export type AuthzDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly status: 403;
      readonly code: string;
      readonly message: string;
    };

/** Authorization contract: evaluates whether an authenticated principal may perform an action. */
@Interface()
export abstract class Authorizer {
  abstract check(context: AuthContext, requirement: AuthRequirement): AuthzDecision;
  abstract require(context: AuthContext, requirement: AuthRequirement): void;
}

@Component({ name: "Authorizer" })
export class AuthorizerService implements Authorizer {
  @Use() private readonly users!: UserFinder;

  check(context: AuthContext, requirement: AuthRequirement): AuthzDecision {
    switch (requirement.kind) {
      case "admin": {
        if (this.users.findById(context.principalId)?.isAdmin === true) return { allowed: true };
        return {
          allowed: false,
          status: 403,
          code: "admin_required",
          message: "Only an admin can perform this operation.",
        };
      }
      case "human": {
        if (isHumanAuthContext(context)) return { allowed: true };
        return {
          allowed: false,
          status: 403,
          code: "human_required",
          message: "This takes a person's sign-in; the local API token cannot do it.",
        };
      }
      case "amr": {
        if (context.amr.includes(requirement.factor)) return { allowed: true };
        return {
          allowed: false,
          status: 403,
          code: "factor_required",
          message: `This operation requires "${requirement.factor}" authentication.`,
        };
      }
    }
  }

  require(context: AuthContext, requirement: AuthRequirement): void {
    const decision = this.check(context, requirement);
    if (!decision.allowed) {
      throw new HttpError(decision.status, decision.code, decision.message);
    }
  }
}
