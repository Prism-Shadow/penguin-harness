/**
 * The ScopeProvider contract — the slot a domain registers itself upward through (the task
 * PRFC-0029 hands L1: "container kinds are registered dynamically by plugins rather than
 * hard-coded as a closed enum"). `project`, `machines`, `organization` each contribute one
 * per dimension they own; the scope package never imports them, and L1a stays a leaf.
 *
 * A provider answers four questions about ITS dimension: is this segment a well-formed id
 * (`parse`), does it exist (`resolve`), may this actor do this here (`authorize`), and —
 * when the dimension keeps files — where do they live (`resolveLayout?`). The registry
 * composes the answers across a scope's containers.
 */
import type { Scope, ScopeContainer } from "./scope.js";
import type { ScopeLayout } from "./layout.js";

/** What a resolve or authorize call carries besides the addresses themselves. */
export interface ScopeResolutionContext {
  /** The acting principal (a user id), when the call carries one. */
  actorId?: string;
}

/** One container resolved to a live entity. */
export interface ResolvedContainer {
  kind: string;
  id: string;
  /** The entity's display name, when the provider has one at hand. */
  title?: string;
}

/** The registry-level authorize question: may this actor do this on this scope at all. */
export interface ScopeAuthorizeRequest {
  scope: Scope;
  /** The capability name, in the vocabulary the loaded modules declare. */
  capability: string;
  /** The acting principal, when the call carries one. */
  actorId?: string;
}

/** The provider-level authorize question: the registry hands the provider its own container. */
export interface ScopeDimensionAuthorizeRequest extends ScopeAuthorizeRequest {
  container: ScopeContainer;
}

/**
 * One dimension's half of scope addressing. The `kind` a provider declares is the same
 * string its slot contribution carries; the registry rejects a mismatch at boot.
 */
export interface ScopeProvider {
  /** The dimension this provider owns, e.g. `project`. */
  readonly kind: string;
  /**
   * Whether `segment` is a well-formed id of this dimension: the container to address with,
   * or null when the segment is not this dimension's shape at all.
   */
  parse(segment: string): ScopeContainer | null;
  /** The container as a live entity, or null when nothing answers to it. */
  resolve(
    container: ScopeContainer,
    ctx: ScopeResolutionContext,
  ): Promise<ResolvedContainer | null>;
  /**
   * Whether the actor holds the capability on a scope descending through `container`
   * (PRFC-0026's route-level grant, narrowed to one dimension). False denies.
   */
  authorize(req: ScopeDimensionAuthorizeRequest): Promise<boolean>;
  /**
   * The scope's disk layout, when this dimension keeps one (PRFC-0030's static assets and
   * large files). Null — or leaving the method off — when it does not.
   */
  resolveLayout?(scope: Scope, ctx: ScopeResolutionContext): Promise<ScopeLayout | null>;
}
