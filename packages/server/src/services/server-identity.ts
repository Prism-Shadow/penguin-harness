/**
 * The server identity's assembly: the two providers the scope domain's optional inputs bind
 * to. `ServerIdentityProvider` persists the root's 48-bit `serverId` at `<root>/server-id`
 * (PRFC-0029, "Two node identities") — minted on the first boot of a data root, stable ever
 * after, so every scope address and Qid this server has ever minted keeps keying on it.
 * `ServerDataRootProvider` answers the folder the scope domain's bare server-root layout
 * resolves to: the data root itself.
 *
 * Where the id is stored is this assembly's decision — the scope package keeps the encoding
 * and the file rule, and knows nothing of the tree (see library/scope's server-identity.ts).
 * A root whose id cannot be read or written answers an empty id: the scope domain treats
 * that as "identity unknown", and answers no root scope rather than guessing.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import {
  ensureServerId,
  ServerDataRoot,
  ServerIdentity,
} from "@prismshadow/penguin-library-scope/server-identity";
import type { Paths } from "../hmr/capabilities.js";

@Component({ name: "ServerIdentityImpl", key: "@prismshadow/penguin-library-scope#ServerIdentity" })
export class ServerIdentityProvider implements ServerIdentity {
  @Use() private readonly paths!: Paths;
  /** Empty until setup; empty means "identity unknown" to every consumer. */
  serverId = "";

  setup() {
    this.serverId = ensureServerId(this.paths.root) ?? "";
  }
}

@Component({ name: "ServerDataRootImpl", key: "@prismshadow/penguin-library-scope#ServerDataRoot" })
export class ServerDataRootProvider implements ServerDataRoot {
  @Use() private readonly paths!: Paths;
  root = "";

  setup() {
    this.root = this.paths.root;
  }
}
