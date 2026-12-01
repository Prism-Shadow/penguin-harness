/**
 * The ScopeProvider contract — the slot a domain registers itself upward through (the task
 * PRFC-0029 hands L1: "container kinds are registered dynamically by plugins rather than
 * hard-coded as a closed enum"). `project`, `machines`, `organization` each contribute one
 * per dimension they own; the scope package never imports them, and L1a stays a leaf.
 *
 * A provider answers five questions about ITS dimension: is this segment a well-formed id
 * (`parse`), does it exist (`resolve`), does this actor belong here at all
 * (`hasMembership?`), may this actor do this here (`authorize`), and — when the dimension
 * keeps files — where do they live (`resolveLayout?`). The registry composes the answers
 * across a scope's containers.
 *
 * Membership and capability are deliberately separate answers. `hasMembership` is the coarse
 * question — is this actor inside this scope at all, the check a scope picker or a listing
 * needs. `authorize` is the fine-grained question — may this actor exercise THIS capability,
 * answered per capability name against the vocabulary the loaded modules declare, and false
 * for any capability the provider does not explicitly know. Coarse membership never answers
 * the fine-grained question for it.
 */
import type { Scope, ScopeContainer } from "./scope.js";
import type { ScopeLayout } from "./layout.js";

/** What a resolve, authorize or membership call carries besides the addresses themselves. */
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

/**
 * The containers of a scope already resolved before the one a provider is being asked about —
 * the parent chain, outermost first, excluding the container itself. A nested provider (an
 * `org` under different projects) receives where it hangs from, so its answers can depend on
 * the whole chain rather than one segment.
 */
export type ScopeParentPrefix = readonly ResolvedContainer[];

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

/** The registry-level membership question: does this actor belong inside this scope at all. */
export interface ScopeMembershipRequest {
  scope: Scope;
  /** The acting principal, when the call carries one. */
  actorId?: string;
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
  /**
   * The container as a live entity, or null when nothing answers to it. `parentPrefix` is the
   * resolved parent chain before `container` — outermost first, excluding it.
   */
  resolve(
    container: ScopeContainer,
    parentPrefix: ScopeParentPrefix,
    ctx: ScopeResolutionContext,
  ): Promise<ResolvedContainer | null>;
  /**
   * Whether the actor belongs inside a scope descending through `container` — the coarse,
   * membership-level question (visibility, listing, entering the scope). False denies.
   * Answering capability questions is `authorize`'s job, never this one's.
   */
  hasMembership?(container: ScopeContainer, ctx: ScopeResolutionContext): Promise<boolean>;
  /**
   * Whether the actor holds the capability on a scope descending through `container`
   * (PRFC-0026's route-level grant, narrowed to one dimension). False denies — and the
   * answer for a capability the provider does not explicitly declare is false too: an
   * unknown or owner-only capability is never answered with a blanket grant.
   */
  authorize(req: ScopeDimensionAuthorizeRequest): Promise<boolean>;
  /**
   * The container's disk layout, when this dimension keeps one (PRFC-0030's static assets
   * and large files). `parentPrefix` is the resolved parent chain before `container`. Null —
   * or leaving the method off — when the dimension keeps no layout.
   */
  resolveLayout?(
    container: ScopeContainer,
    parentPrefix: ScopeParentPrefix,
    ctx: ScopeResolutionContext,
  ): Promise<ScopeLayout | null>;
}
