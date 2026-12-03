/**
 * The ScopeModule: the DI module owning the scope domain's two slots (see
 * ScopeRegistrySlots) and providing the two services the rest of the tree reads scopes
 * through. The server mounts it as a tree node; domains contribute upward — `project`
 * first, then whoever addresses resources by scope after it — and this module stays a leaf
 * that imports none of them.
 *
 * A contribution's data and its bound code must agree (the provider's `kind` against the
 * contribution's `kind`); a mismatch is a boot error, not a silent half-registration.
 *
 * The server's identity reaches the registry as optional inputs: a ServerIdentity answers
 * the root scope (`{ serverId }`), a ServerDataRoot answers its layout (the data root
 * itself). Either may be absent — a tree that provides neither gets a registry that
 * answers no root scope and no bare layout, and every consumer treats that as "change
 * nothing".
 */
import { Module, Provide, Use, type ClassCtx } from "@prismshadow/penguin-core/kernel";
import {
  DefaultScopeRegistry,
  type RegisteredScopeProvider,
  type ScopeRegistry,
} from "./registry.js";
import {
  DefaultScopeLifecycle,
  type RegisteredLifecycleParticipant,
  type ScopeLifecycle,
  type ScopeLifecycleParticipant,
} from "./lifecycle.js";
import type { ScopeProvider } from "./provider.js";
import type { ServerDataRoot, ServerIdentity } from "./server-identity.js";
import { isValidServerIdText } from "./server-id.js";

@Module({})
export class ScopeModule {
  @Use() private readonly identity?: ServerIdentity;
  @Use() private readonly dataRoot?: ServerDataRoot;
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
    const participants: RegisteredLifecycleParticipant[] = (contributions.lifecycle ?? [])
      .map((contribution, index) => {
        const label = contribution.data.label;
        if (typeof label !== "string") {
          throw new Error(
            `ScopeModule: contribution '${contribution.id}' to ScopeModule.lifecycle from ${contribution.from} must carry a string 'label'`,
          );
        }
        const order = typeof contribution.data.order === "number" ? contribution.data.order : 100;
        return {
          id: contribution.id,
          label,
          order,
          index,
          participant: contribution.code as ScopeLifecycleParticipant,
        };
      })
      .sort((a, b) => a.order - b.order || a.index - b.index)
      .map(({ id, label, order, participant }) => ({ id, label, order, participant }));
    // The server's own bare scope: `{ serverId }` alone, when the identity answered with a
    // usable id. A blank or malformed id answers no root scope — the consumer's "change
    // nothing" — rather than an address nothing can key on.
    const serverId = this.identity?.serverId ?? "";
    const rootScope =
      serverId !== "" && isValidServerIdText(serverId) ? { serverId, containers: [] } : null;
    const rootLayout =
      rootScope !== null && this.dataRoot !== undefined ? { dir: this.dataRoot.root } : null;
    this.registry = new DefaultScopeRegistry(providers, { rootScope, rootLayout });
    this.lifecycle = new DefaultScopeLifecycle(participants);
  }
}
