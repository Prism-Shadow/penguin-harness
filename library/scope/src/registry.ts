/** L1 ScopeRegistry: resolves Scope layouts across registered ScopeProviders. */
import { Interface, type Slot } from "@prismshadow/penguin-core/kernel";
import type { ScopeLayout } from "./layout.js";
import type { ScopeLifecycleParticipant } from "./lifecycle.js";
import type { ScopeProvider } from "./provider.js";
import type { Scope } from "./scope.js";

export interface ScopeProviderContribution {
  kind: string;
}

export interface ScopeLifecycleContribution {
  label: string;
  order?: number;
}

export interface ScopeRegistrySlots {
  providers: Slot<ScopeProviderContribution, ScopeProvider>;
  lifecycle: Slot<ScopeLifecycleContribution, ScopeLifecycleParticipant>;
}

export interface RegisteredScopeProvider {
  id: string;
  from?: string;
  kind: string;
  provider: ScopeProvider;
}

@Interface()
export abstract class ScopeRegistry {
  abstract layout(scope: Scope): Promise<ScopeLayout | null>;
}

export class DefaultScopeRegistry implements ScopeRegistry {
  private readonly byKind = new Map<string, ScopeProvider>();

  constructor(entries: RegisteredScopeProvider[]) {
    const seen = new Map<string, string>();
    for (const entry of entries) {
      const prior = seen.get(entry.kind);
      if (prior !== undefined) {
        throw new Error(
          `ScopeRegistry: dimensions '${prior}' and '${entry.id}' both own kind '${entry.kind}'`,
        );
      }
      seen.set(entry.kind, entry.id);
      this.byKind.set(entry.kind, entry.provider);
    }
  }

  async layout(scope: Scope): Promise<ScopeLayout | null> {
    for (let i = scope.containers.length - 1; i >= 0; i--) {
      const container = scope.containers[i]!;
      const provider = this.byKind.get(container.kind);
      if (provider?.resolveLayout === undefined) continue;
      const layout = await provider.resolveLayout(container);
      if (layout !== null) return layout;
    }
    return null;
  }
}
