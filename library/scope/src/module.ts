/** ScopeModule: wires ScopeModule.providers and ScopeModule.lifecycle slots into ScopeRegistry & ScopeLifecycle. */
import { Module, Provide, Use, type ClassCtx } from "@prismshadow/penguin-core/kernel";
import {
  DefaultScopeLifecycle,
  ScopeLifecycle,
  type RegisteredLifecycleParticipant,
  type ScopeLifecycleParticipant,
} from "./lifecycle.js";
import type { ScopeProvider } from "./provider.js";
import { DefaultScopeRegistry, ScopeRegistry, type RegisteredScopeProvider } from "./registry.js";
import { isValidServerIdText } from "./server-id.js";
import type { ServerIdentity } from "./server-identity.js";

@Module({})
export class ScopeModule {
  @Use() private readonly identity?: ServerIdentity;
  @Provide() registry!: ScopeRegistry;
  @Provide() lifecycle!: ScopeLifecycle;

  setup(ctx: ClassCtx) {
    const contributions = ctx.contributions;
    const providers: RegisteredScopeProvider[] = (contributions.providers ?? []).map((c) => {
      const kind = c.data.kind;
      if (typeof kind !== "string" || kind.length === 0) {
        throw new Error(
          `ScopeModule: contribution '${c.id}' from ${c.from} needs a non-empty string 'kind'`,
        );
      }
      const provider = c.code as ScopeProvider;
      if (provider.kind !== kind) {
        throw new Error(
          `ScopeModule: contribution '${c.id}' declared kind '${kind}', provider owns '${provider.kind}'`,
        );
      }
      return { id: c.id, from: c.from, kind, provider };
    });
    const participants: RegisteredLifecycleParticipant[] = (contributions.lifecycle ?? [])
      .map((c, index) => {
        const label = c.data.label;
        if (typeof label !== "string") {
          throw new Error(
            `ScopeModule: contribution '${c.id}' from ${c.from} needs a string 'label'`,
          );
        }
        const order = typeof c.data.order === "number" ? c.data.order : 100;
        return { id: c.id, label, order, index, participant: c.code as ScopeLifecycleParticipant };
      })
      .sort((a, b) => a.order - b.order || a.index - b.index)
      .map(({ id, label, order, participant }) => ({ id, label, order, participant }));
    const serverId = this.identity?.serverId ?? "";
    const rootScope =
      serverId !== "" && isValidServerIdText(serverId) ? { serverId, containers: [] } : null;
    this.registry = new DefaultScopeRegistry(providers, rootScope);
    this.lifecycle = new DefaultScopeLifecycle(participants);
  }
}
