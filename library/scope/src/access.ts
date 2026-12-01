/**
 * The effective capability projection over a scope (PRFC-0026's route grants intersected
 * with PRFC-0004's per-scope plugin activation, in PRFC-0030's formula). L1 keeps the
 * contract narrow: it says what an implementation answers, not what the capability strings
 * are — those are the names the loaded modules declare. The scope registry's `authorize`
 * is the per-request half; an implementation of this contract composes the per-dimension
 * answers into the actor's effective capabilities on the whole scope.
 */
import type { Scope } from "./scope.js";

/** One capability question about one scope. */
export interface ScopeCapabilityRequest {
  scope: Scope;
  /** The capability name, in the vocabulary the loaded modules declare. */
  capability: string;
  /** The acting principal, when the call carries one. */
  actorId?: string;
}

/** The effective capabilities an actor holds on a scope. */
export interface ScopeAccess {
  /** Every capability of the actor on the scope — the intersection PRFC-0030 defines. */
  capabilities(req: { scope: Scope; actorId?: string }): Promise<string[]>;
  /** Whether the actor holds one capability on the scope. */
  check(req: ScopeCapabilityRequest): Promise<boolean>;
}
