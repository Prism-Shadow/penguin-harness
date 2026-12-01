/**
 * The ScopeModule: the DI module owning the scope domain's two slots (see
 * ScopeRegistrySlots) and providing the two services the rest of the tree reads scopes
 * through. The server mounts it as a tree node; domains contribute upward — `project`
 * first, then whoever addresses resources by scope after it — and this module stays a leaf
 * that imports none of them.
 *
 * A contribution's data and its bound code must agree (the provider's `kind` against the
 * contribution's `kind`); a mismatch is a boot error, not a silent half-registration.
 */
import { Module, Provide, type ClassCtx } from "@prismshadow/penguin-core/kernel";
import { DefaultScopeRegistry, type RegisteredScopeProvider } from "./registry.js";
import type { ScopeRegistry } from "./registry.js";
import {
  DefaultScopeLifecycle,
  type RegisteredLifecycleParticipant,
  type ScopeLifecycle,
} from "./lifecycle.js";
import type { ScopeLifecycleParticipant } from "./lifecycle.js";
import type { ScopeProvider } from "./provider.js";

@Module({})
export class ScopeModule {
  @Provide() registry!: ScopeRegistry;
  @Provide() lifecycle!: ScopeLifecycle;

  setup({ contributions }: ClassCtx) {
    const providers: RegisteredScopeProvider[] = (contributions.providers ?? []).map(
      (contribution) => {
        const kind = contribution.data.kind;
        if (typeof kind !== "string") {
          throw new Error(
            `ScopeModule: contribution '${contribution.id}' to ScopeModule.providers from ${contribution.from} must carry a string 'kind'`,
          );
        }
        const provider = contribution.code as ScopeProvider;
        if (provider.kind !== kind) {
          throw new Error(
            `ScopeModule: contribution '${contribution.id}' declares the kind '${kind}' but its provider carries '${provider.kind}'`,
          );
        }
        return { id: contribution.id, from: contribution.from, kind, provider };
      },
    );
    const participants: RegisteredLifecycleParticipant[] = (
      contributions.lifecycle ?? []
    ).map((contribution) => {
      const label = contribution.data.label;
      if (typeof label !== "string") {
        throw new Error(
          `ScopeModule: contribution '${contribution.id}' to ScopeModule.lifecycle from ${contribution.from} must carry a string 'label'`,
        );
      }
      return {
        id: contribution.id,
        label,
        participant: contribution.code as ScopeLifecycleParticipant,
      };
    });
    this.registry = new DefaultScopeRegistry(providers);
    this.lifecycle = new DefaultScopeLifecycle(participants);
  }
}
