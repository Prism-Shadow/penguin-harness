/**
 * The ScopeProvider contract — the slot a domain registers itself upward through (the task
 * PRFC-0029 hands L1: "container kinds are registered dynamically by plugins rather than
 * hard-coded as a closed enum"). `project`, `machines`, `organization` each contribute one
 * per dimension they own; the scope package never imports them, and L1a stays a leaf.
 *
 * A provider answers three questions about ITS dimension: is this segment a well-formed id
 * (`parse`), does it exist (`resolve`), and — when the dimension keeps files — where do they
 * live (`resolveLayout?`). The registry composes the answers across a scope's containers.
 * Authorization is not one of the questions: it belongs to the PRFC-0026 layer above and is
 * deliberately absent from this L1a addressing contract.
 */
import type { Scope, ScopeContainer } from "./scope.js";
import type { ScopeLayout } from "./layout.js";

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
  ): Promise<ResolvedContainer | null>;
  /**
   * The container's disk layout, when this dimension keeps one (PRFC-0030's static assets
   * and large files). `parentPrefix` is the resolved parent chain before `container`. Null —
   * or leaving the method off — when the dimension keeps no layout.
   */
  resolveLayout?(
    container: ScopeContainer,
    parentPrefix: ScopeParentPrefix,
  ): Promise<ScopeLayout | null>;
}
