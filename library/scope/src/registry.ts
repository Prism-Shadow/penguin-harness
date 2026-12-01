/**
 * The ScopeRegistry (PRFC-0029's resolution flow, L1 half): the service that resolves and
 * validates scopes across the registered ScopeProviders, and the DI module's own face. It
 * knows every dimension by what registered — never by import — so `project`, `machines` and
 * `organization` register themselves upward and this package stays a leaf.
 *
 * Authorization composes the per-dimension grants as an intersection, outermost container
 * first (PRFC-0030's effective view is the intersection of its layers); a scope with no
 * containers is the bare server root, where no dimension provider has a say, so the answer
 * is granted. Layout resolution asks the innermost provider that keeps a layout.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { Slot } from "@prismshadow/penguin-core/kernel";
import { formatScope, parseScope, isValidScope, type Scope, type ScopeContainer } from "./scope.js";
import { ScopeParseError, UnknownScopeDimensionError, UnresolvedScopeError } from "./errors.js";
import type {
  ResolvedContainer,
  ScopeAuthorizeRequest,
  ScopeDimensionAuthorizeRequest,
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

/** The scope registry: parse, validate, resolve, authorize and lay out scopes across the registered dimensions. */
@Interface()
export abstract class ScopeRegistry {
  /** Every registered dimension, in contribution order. */
  abstract providers(): RegisteredScopeProvider[];
  /** The provider owning one dimension, or undefined when none registered it. */
  abstract providerOf(kind: string): ScopeProvider | undefined;
  /** Parses a canonical scope text and validates it against the registered dimensions. */
  abstract parse(text: string): Scope;
  /** Validates a scope: well-formed, and every dimension registered with the id well-formed for it. */
  abstract validate(scope: Scope): void;
  /** Resolves every container through its provider; throws on an unknown dimension or a container nothing answers for. */
  abstract resolve(scope: Scope, ctx: ScopeResolutionContext): Promise<ResolvedScope>;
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

  providers(): RegisteredScopeProvider[] {
    return [...this.entries];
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

  async resolve(scope: Scope, ctx: ScopeResolutionContext): Promise<ResolvedScope> {
    this.validate(scope);
    const containers: ResolvedContainer[] = [];
    for (const container of scope.containers) {
      const provider = this.providerOf(container.kind)!;
      const resolved = await provider.resolve(container, ctx);
      if (resolved === null) {
        throw new UnresolvedScopeError(container);
      }
      containers.push(resolved);
    }
    return { scope, containers };
  }

  async authorize(req: ScopeAuthorizeRequest): Promise<boolean> {
    for (const container of req.scope.containers) {
      const provider = this.providerOf(container.kind);
      if (provider === undefined) {
        throw new UnknownScopeDimensionError(container.kind);
      }
      const question: ScopeDimensionAuthorizeRequest = { ...req, container };
      if (!(await provider.authorize(question))) return false;
    }
    return true;
  }

  async layout(scope: Scope, ctx: ScopeResolutionContext): Promise<ScopeLayout | null> {
    this.validate(scope);
    for (const container of [...scope.containers].reverse()) {
      const provider = this.providerOf(container.kind);
      if (provider?.resolveLayout === undefined) continue;
      const layout = await provider.resolveLayout(scope, ctx);
      if (layout !== null) return layout;
    }
    return null;
  }
}

export { ScopeParseError, UnknownScopeDimensionError, UnresolvedScopeError };
