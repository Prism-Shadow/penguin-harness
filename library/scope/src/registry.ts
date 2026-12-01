/**
 * The ScopeRegistry (PRFC-0029's resolution flow, L1 half): the service that resolves and
 * validates scopes across the registered ScopeProviders, and the DI module's own face. It
 * knows every dimension by what registered — never by import — so `project`, `machines` and
 * `organization` register themselves upward and this package stays a leaf.
 *
 * Authorization composes the per-dimension grants as an intersection, outermost container
 * first (PRFC-0030's effective view is the intersection of its layers); a scope with no
 * containers is the bare server root, where no dimension provider has a say, so the answer
 * is granted. Membership composes the same way over the providers that declare it. Layout
 * resolution resolves the whole chain first, then asks the innermost provider that keeps a
 * layout — with the parent chain in hand, so a nested dimension can answer for itself.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { Slot } from "@prismshadow/penguin-core/kernel";
import { formatScope, parseScope, isValidScope, type Scope, type ScopeContainer } from "./scope.js";
import { ScopeParseError, UnknownScopeDimensionError, UnresolvedScopeError } from "./errors.js";
import type {
  ResolvedContainer,
  ScopeAuthorizeRequest,
  ScopeDimensionAuthorizeRequest,
  ScopeMembershipRequest,
  ScopeParentPrefix,
  ScopeProvider,
  ScopeResolutionContext,
} from "./provider.js";
import type { ScopeLayout } from "./layout.js";
import type { ScopeLifecycleParticipant } from "./lifecycle.js";

/** The data half of a `ScopeModule.providers` contribution. */
export interface ScopeProviderContribution {
  /** The dimension the provider owns — the same string the provider's `kind` carries. */
  kind: string;
}

/** The data half of a `ScopeModule.lifecycle` contribution. */
export interface ScopeLifecycleContribution {
  /** A display label the cascade's outcome and logs name the participant by. */
  label: string;
}

/**
 * The ScopeModule's slots (the `<Name>Slots` companion the interface generator attaches to
 * `ScopeRegistry`). Every domain registers upward here; the slot keys are
 * `ScopeModule.providers` and `ScopeModule.lifecycle`.
 */
export interface ScopeRegistrySlots {
  /** One scope dimension: the kind as data, the provider as code. */
  providers: Slot<ScopeProviderContribution, ScopeProvider>;
  /** One cascade participant: the label as data, the participant as code. */
  lifecycle: Slot<ScopeLifecycleContribution, ScopeLifecycleParticipant>;
}

/** One registered dimension, as the registry holds and answers with it. */
export interface RegisteredScopeProvider {
  /** The contribution id. */
  id: string;
  /** The contributing module's name. */
  from?: string;
  /** The dimension, from the contribution data and the provider, checked equal at registration. */
  kind: string;
  provider: ScopeProvider;
}

/** A whole scope resolved: every container answered for, outermost first. */
export interface ResolvedScope {
  scope: Scope;
  containers: ResolvedContainer[];
}

/** The scope registry: parse, validate, resolve, authorize, check membership and lay out scopes across the registered dimensions. */
@Interface()
export abstract class ScopeRegistry {
  /** Every registered dimension, in contribution order. */
  abstract providers(): ReadonlyArray<Readonly<RegisteredScopeProvider>>;
  /** The provider owning one dimension, or undefined when none registered it. */
  abstract providerOf(kind: string): ScopeProvider | undefined;
  /** Parses a canonical scope text and validates it against the registered dimensions. */
  abstract parse(text: string): Scope;
  /** Validates a scope: well-formed, and every dimension registered with the id well-formed for it. */
  abstract validate(scope: Scope): void;
  /** Resolves every container through its provider; throws on an unknown dimension or a container nothing answers for. */
  abstract resolve(scope: Scope, ctx: ScopeResolutionContext): Promise<ResolvedScope>;
  /**
   * Whether the actor belongs inside the scope at all: the intersection of the dimensions
   * that declare `hasMembership` (the ones without it take no part), and the bare server
   * root is inside for everyone. This is the coarse question — capability grants are
   * `authorize`'s, and membership never answers those for them.
   */
  abstract membership(req: ScopeMembershipRequest): Promise<boolean>;
  /** The intersection of the dimensions' grants, outermost first; a bare server-root scope is granted. */
  abstract authorize(req: ScopeAuthorizeRequest): Promise<boolean>;
  /** The scope's disk layout, from the innermost provider that keeps one; null when no dimension does. */
  abstract layout(scope: Scope, ctx: ScopeResolutionContext): Promise<ScopeLayout | null>;
}

/** The default registry: the registered providers, composed. */
export class DefaultScopeRegistry implements ScopeRegistry {
  constructor(private readonly entries: RegisteredScopeProvider[]) {
    const seen = new Map<string, string>();
    for (const entry of entries) {
      const prior = seen.get(entry.kind);
      if (prior !== undefined) {
        throw new Error(
          `ScopeRegistry: dimensions '${prior}' and '${entry.id}' both own the kind '${entry.kind}'`,
        );
      }
      seen.set(entry.kind, entry.id);
    }
  }

  providers(): ReadonlyArray<Readonly<RegisteredScopeProvider>> {
    // frozen copies: a caller trimming or retitling an entry must not reach the registry's own state
    return Object.freeze(this.entries.map((entry) => Object.freeze({ ...entry })));
  }

  providerOf(kind: string): ScopeProvider | undefined {
    return this.entries.find((entry) => entry.kind === kind)?.provider;
  }

  parse(text: string): Scope {
    const scope = parseScope(text);
    this.validate(scope);
    return scope;
  }

  validate(scope: Scope): void {
    if (!isValidScope(scope)) {
      throw new ScopeParseError(`not a well-formed scope: ${JSON.stringify(scope)}`);
    }
    for (const container of scope.containers) {
      const provider = this.providerOf(container.kind);
      if (provider === undefined) {
        throw new UnknownScopeDimensionError(container.kind);
      }
      if (provider.parse(container.id) === null) {
        throw new ScopeParseError(
          `'${container.id}' is not a well-formed ${container.kind} id in '${formatScope(scope)}'`,
        );
      }
    }
  }

  /** Resolves the whole chain, outermost first; each provider sees its exclusive parent prefix. */
  private async resolveContainers(
    scope: Scope,
    ctx: ScopeResolutionContext,
  ): Promise<ResolvedContainer[]> {
    this.validate(scope);
    const containers: ResolvedContainer[] = [];
    for (const container of scope.containers) {
      const provider = this.providerOf(container.kind)!;
      const parentPrefix: ScopeParentPrefix = [...containers];
      const resolved = await provider.resolve(container, parentPrefix, ctx);
      if (resolved === null) {
        throw new UnresolvedScopeError(container);
      }
      containers.push(resolved);
    }
    return containers;
  }

  async resolve(scope: Scope, ctx: ScopeResolutionContext): Promise<ResolvedScope> {
    const containers = await this.resolveContainers(scope, ctx);
    return { scope, containers };
  }

  async membership(req: ScopeMembershipRequest): Promise<boolean> {
    // Provider-free structural & scalar validation runs first so malformed inputs never reach provider code.
    if (req === null || typeof req !== "object") {
      throw new TypeError(`membership requires a well-formed scope`);
    }
    const { scope, actorId } = req;
    if (!isValidScope(scope)) {
      throw new TypeError(`membership requires a well-formed scope`);
    }
    if (actorId !== undefined && (typeof actorId !== "string" || actorId === "")) {
      throw new TypeError(`an actorId is a non-empty string or undefined, got ${typeof actorId}`);
    }
    this.validate(scope);
    for (const container of scope.containers) {
      const provider = this.providerOf(container.kind)!;
      if (provider.hasMembership === undefined) continue;
      if (!(await provider.hasMembership(container, { actorId }))) return false;
    }
    return true;
  }

  async authorize(req: ScopeAuthorizeRequest): Promise<boolean> {
    // Provider-free structural & scalar validation runs first so malformed inputs never reach provider code.
    if (req === null || typeof req !== "object") {
      throw new TypeError(`authorize requires a well-formed scope`);
    }
    const { scope, capability, actorId } = req;
    if (!isValidScope(scope)) {
      throw new TypeError(`authorize requires a well-formed scope`);
    }
    if (typeof capability !== "string" || capability === "") {
      throw new TypeError(`a capability is a non-empty string, got ${JSON.stringify(capability)}`);
    }
    if (actorId !== undefined && (typeof actorId !== "string" || actorId === "")) {
      throw new TypeError(`an actorId is a non-empty string or undefined, got ${typeof actorId}`);
    }
    this.validate(scope);
    for (const container of scope.containers) {
      const provider = this.providerOf(container.kind)!;
      const question: ScopeDimensionAuthorizeRequest = { scope, capability, actorId, container };
      if (!(await provider.authorize(question))) return false;
    }
    return true;
  }

  async layout(scope: Scope, ctx: ScopeResolutionContext): Promise<ScopeLayout | null> {
    const containers = await this.resolveContainers(scope, ctx);
    for (let i = containers.length - 1; i >= 0; i--) {
      const container = containers[i]!;
      const provider = this.providerOf(container.kind);
      if (provider?.resolveLayout === undefined) continue;
      const parentPrefix: ScopeParentPrefix = containers.slice(0, i);
      const layout = await provider.resolveLayout(container, parentPrefix, ctx);
      if (layout !== null) return layout;
    }
    return null;
  }
}

export { ScopeParseError, UnknownScopeDimensionError, UnresolvedScopeError };
