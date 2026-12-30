import { Component, Interface } from "@prismshadow/penguin-core/kernel";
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
  check({ isAdmin, amr }: AuthContext, requirement: AuthRequirement): AuthzDecision {
    if (requirement.kind === "admin") {
      return isAdmin
        ? { allowed: true }
        : denied("admin_required", "Only an admin can perform this operation.");
    }
    const { factor } = requirement;
    if (factor === "human") {
      return amr.length > 0 && !amr.includes("token")
        ? { allowed: true }
        : denied(
            "human_required",
            "This takes a person's sign-in; the local API token cannot do it.",
          );
    }
    return amr.includes(factor)
      ? { allowed: true }
      : denied("factor_required", `This operation requires "${factor}" authentication.`);
  }
}
