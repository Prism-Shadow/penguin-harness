/**
 * L1 storage identity and hierarchical scope VFS (`@prismshadow/penguin-library-scope`).
 *
 * Provides `DataRoot` (`DataRootModule`), canonical 48-bit Base58 `ServerIdentity`
 * (`ServerIdentityModule`), scoped resource IDs (`ScopeIds`, `ScopeIdsRepo`), inode/dentry
 * scope tree (`ScopeNodes`, `ScopeNodesRepo`), and self-contained `ScopeSchema`
 * (`DbModule.migrations`).
 */
export * from "./data-root.js";
export * from "./server-id.js";
export * from "./server-identity.js";
export * from "./resource-id.js";
export * from "./legacy-machine-id.js";
export * from "./scope.js";
export * from "./nodes.js";
export * from "./scope-nodes-repo.js";
export * from "./schema.js";
