import { Component, Interface } from "@prismshadow/penguin-core/kernel";
import { Amr } from "./app-env.js";
import type { AuthContext } from "./authenticator.js";

export type AuthRequirement =
  { readonly kind: "admin" } | { readonly kind: "amr"; readonly factor: string };

export type AuthzDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly status: 403;
      readonly code: string;
      readonly message: string;
    };

/** Authorization checks over verified identities, not raw credentials or Project membership. */
@Interface()
export abstract class Authorizer {
  abstract check(context: AuthContext, requirement: AuthRequirement): AuthzDecision;
}

function denied(code: string, message: string): AuthzDecision {
  return { allowed: false, status: 403, code, message };
}

@Component()
export class AuthorizerService implements Authorizer {
  check(context: AuthContext, requirement: AuthRequirement): AuthzDecision {
    let isAdmin: boolean;
    let parsed: Amr;
    try {
      if (context === null || typeof context !== "object") {
        return denied("invalid_auth_context", "Authentication context is missing.");
      }
      isAdmin = context.isAdmin === true;
      parsed = Amr.from(context.amr);
    } catch {
      return denied("invalid_auth_context", "Authentication context has invalid AMR evidence.");
    }
    if (parsed.values.length === 0) {
      return denied("invalid_auth_context", "Authentication context is missing AMR evidence.");
    }
    if (requirement.kind === "admin") {
      return isAdmin
        ? { allowed: true }
        : denied("admin_required", "Only an admin can perform this operation.");
    }
    const { factor } = requirement;
    if (factor === "human") {
      return parsed.isHuman
        ? { allowed: true }
        : denied(
            "human_required",
            "This takes a person's sign-in; the local API token cannot do it.",
          );
    }
    return parsed.has(factor)
      ? { allowed: true }
      : denied("factor_required", `This operation requires "${factor}" authentication.`);
  }
}
