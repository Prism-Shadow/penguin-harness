/** Persists the server's 48-bit serverId at `<root>/server-id` for ScopeModule. */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { ensureServerId, ServerIdentity } from "@prismshadow/penguin-library-scope";
import type { Paths } from "../hmr/capabilities.js";

@Component({ name: "ServerIdentityImpl", key: "@prismshadow/penguin-server#ServerIdentity" })
export class ServerIdentityProvider implements ServerIdentity {
  @Use() private readonly paths!: Paths;
  serverId = "";

  setup() {
    this.serverId = ensureServerId(this.paths.root) ?? "";
  }
}
