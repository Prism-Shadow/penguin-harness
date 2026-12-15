/** ScopeModule: wires ScopeModule.providers into ScopeRegistry. */
import { Module, Provide, Use, type ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { ScopeProvider } from "./provider.js";
import { DefaultScopeRegistry, ScopeRegistry, type RegisteredScopeProvider } from "./registry.js";
import { isValidServerIdText } from "./server-id.js";
import type { ServerIdentity } from "./server-identity.js";

@Module({})
export class ScopeModule {
  @Use() private readonly identity?: ServerIdentity;
  @Provide() registry!: ScopeRegistry;

  setup(ctx: ClassCtx) {
    const providers: RegisteredScopeProvider[] = (ctx.contributions.providers ?? []).map((c) => {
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
    const serverId = this.identity?.serverId ?? "";
    const rootScope =
      serverId !== "" && isValidServerIdText(serverId) ? { serverId, containers: [] } : null;
    this.registry = new DefaultScopeRegistry(providers, rootScope);
  }
}
