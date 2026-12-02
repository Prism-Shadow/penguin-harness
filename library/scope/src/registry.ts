/**
 * The ScopeRegistry (PRFC-0029's resolution flow, L1 half): the service that resolves and
 * validates scopes across the registered ScopeProviders, and the DI module's own face. It
 * knows every dimension by what registered — never by import — so `project`, `machines` and
 * `organization` register themselves upward and this package stays a leaf.
 *
 * Layout resolution resolves the whole chain first, then asks the innermost provider that
 * keeps a layout — with the parent chain in hand, so a nested dimension can answer for
 * itself. Authorization is deliberately absent: addressing and granting are different jobs
 * (PRFC-0029 vs PRFC-0026), and this registry only carries the addressing half.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { Slot } from "@prismshadow/penguin-core/kernel";
import { formatScope, parseScope, isValidScope, type Scope } from "./scope.js";
import { ScopeParseError, UnknownScopeDimensionError, UnresolvedScopeError } from "./errors.js";
import type { ResolvedContainer, ScopeParentPrefix, ScopeProvider } from "./provider.js";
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
  /** Optional ascending execution order (default 100; ties preserve contribution order). */
  order?: number;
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

/** The scope registry: parse, validate, resolve and lay out scopes across the registered dimensions. */
@Interface()
export abstract class ScopeRegistry {
  /** Every registered dimension, in contribution order. */
  abstract providers(): ReadonlyArray<Readonly<RegisteredScopeProvider>>;
  /** The provider owning one dimension, or undefined when none registered it. */
  abstract providerOf(kind: string): ScopeProvider | undefined;
  /**
   * The server's own bare scope (`{ serverId }`, no containers), from the ServerIdentity —
   * the root every scope address hangs from. Null when no identity answered (the root's
   * record could not be read or written): the caller treats that as "change nothing".
   */
  abstract rootScope(): Scope | null;
  /** Parses a canonical scope text and validates it against the registered dimensions. */
  abstract parse(text: string): Scope;
  /** Validates a scope: well-formed, and every dimension registered with the id well-formed for it. */
  abstract validate(scope: Scope): void;
  /** Resolves every container through its provider; throws on an unknown dimension or a container nothing answers for. */
  abstract resolve(scope: Scope): Promise<ResolvedScope>;
  /** The scope's disk layout, from the innermost provider that keeps one; null when no dimension does. */
  abstract layout(scope: Scope): Promise<ScopeLayout | null>;
}

/** The registry's root options, from the ServerIdentity the server assembly provides. */
export interface ScopeRegistryRootOptions {
  /** The server's own bare scope; null or absent when no identity answered. */
  rootScope?: Scope | null;
  /** The bare scope's layout — the data root itself; absent when no data root answered. */
  rootLayout?: ScopeLayout | null;
}

/** The default registry: the registered providers, composed. */
export class DefaultScopeRegistry implements ScopeRegistry {
  constructor(
    private readonly entries: RegisteredScopeProvider[],
    private readonly root: ScopeRegistryRootOptions = {},
  ) {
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

  rootScope(): Scope | null {
    return this.root.rootScope ?? null;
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
  private async resolveContainers(scope: Scope): Promise<ResolvedContainer[]> {
    this.validate(scope);
    const containers: ResolvedContainer[] = [];
    for (const container of scope.containers) {
      const provider = this.providerOf(container.kind)!;
      const parentPrefix: ScopeParentPrefix = [...containers];
      const resolved = await provider.resolve(container, parentPrefix);
      if (resolved === null) {
        throw new UnresolvedScopeError(container);
      }
      containers.push(resolved);
    }
    return containers;
  }

  async resolve(scope: Scope): Promise<ResolvedScope> {
    const containers = await this.resolveContainers(scope);
    return { scope, containers };
  }

  async layout(scope: Scope): Promise<ScopeLayout | null> {
    const containers = await this.resolveContainers(scope);
    // The bare server root has no container to ask a provider for: its folder is the data
    // root itself, which the server assembly answered for at registration.
    if (containers.length === 0) return this.root.rootLayout ?? null;
    for (let i = containers.length - 1; i >= 0; i--) {
      const container = containers[i]!;
      const provider = this.providerOf(container.kind);
      if (provider?.resolveLayout === undefined) continue;
      const parentPrefix: ScopeParentPrefix = containers.slice(0, i);
      const layout = await provider.resolveLayout(container, parentPrefix);
      if (layout !== null) return layout;
    }
    return null;
  }
}

export { ScopeParseError, UnknownScopeDimensionError, UnresolvedScopeError };
