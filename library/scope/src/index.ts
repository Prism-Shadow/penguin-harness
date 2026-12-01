/**
 * The L1 scope domain as one module: the PRFC-0029 identities (serverId, self-routing
 * instance ids, Scope, Qid), the ScopeRegistry module with its providers and lifecycle
 * slots, and the narrow ScopeAccess and ScopeLayout contracts the L1b/L2/L3 domains
 * address resources through. Dependencies: @prismshadow/penguin-core, and nothing else.
 */
export * from "./base58.js";
export * from "./server-id.js";
export * from "./instance-id.js";
export * from "./scope.js";
export * from "./resource-ref.js";
export * from "./qid.js";
export * from "./provider.js";
export * from "./registry.js";
export * from "./lifecycle.js";
export * from "./access.js";
export * from "./layout.js";
export * from "./errors.js";
export * from "./module.js";
