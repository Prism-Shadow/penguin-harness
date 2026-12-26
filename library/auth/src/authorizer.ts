/**
 * Authorization contract (`Authorizer`).
 *
 * Evaluates principal privilege (`admin`) and authentication-method requirements (`amr`, including
 * `"human"` for interactive non-token sessions) against a verified {@link AuthContext}.
 */
import { Component, Interface } from "@prismshadow/penguin-core/kernel";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { AuthContext } from "./authenticator.js";

/** Authorization requirement evaluated against an authenticated {@link AuthContext}. */
export type AuthRequirement =
  | { readonly kind: "admin" }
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

function hasAmr(amr: readonly string[], factor: string): boolean {
  if (factor === "human") return amr.length > 0 && !amr.includes("token");
  return amr.includes(factor);
}

@Component()
export class AuthorizerService implements Authorizer {
  check(context: AuthContext, requirement: AuthRequirement): AuthzDecision {
    switch (requirement.kind) {
      case "admin":
        return context.isAdmin
          ? { allowed: true }
          : {
              allowed: false,
              status: 403,
              code: "admin_required",
              message: "Only an admin can perform this operation.",
            };
      case "amr":
        if (hasAmr(context.amr, requirement.factor)) return { allowed: true };
        return requirement.factor === "human"
          ? {
              allowed: false,
              status: 403,
              code: "human_required",
              message: "This takes a person's sign-in; the local API token cannot do it.",
            }
          : {
              allowed: false,
              status: 403,
              code: "factor_required",
              message: `This operation requires "${requirement.factor}" authentication.`,
            };
    }
  }

  require(context: AuthContext, requirement: AuthRequirement): void {
    const decision = this.check(context, requirement);
    if (!decision.allowed) {
      throw new HttpError(decision.status, decision.code, decision.message);
    }
  }
}
