/**
 * The L1 scope domain as one module: the PRFC-0029 identities (serverId, self-routing
 * instance ids, Scope, the dual ResourceRef/Qid resource identity), the ScopeRegistry module
 * with its providers and lifecycle slots, and the narrow ScopeLayout contract the L1b/L2/L3
 * domains address resources through. Authorization lives in the PRFC-0026 layer above, not
 * here. Dependencies: @prismshadow/penguin-core and @scure/base, and nothing else.
 */
export * from "./base58.js";
export * from "./server-id.js";
export * from "./server-identity.js";
export * from "./instance-id.js";
export * from "./scope.js";
export * from "./nodes.js";
export * from "./resource-ref.js";
export * from "./qid.js";
export * from "./provider.js";
export * from "./registry.js";
export * from "./lifecycle.js";
export * from "./layout.js";
export * from "./errors.js";
export * from "./module.js";
