import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { ScopeNodes } from "./nodes.js";
import { ScopeIds, ScopeIdsRepo } from "./resource-id.js";
import { ScopeNodesRepo } from "./scope-nodes-repo.js";

/** Scope resource ID allocator and ScopeNodes VFS repositories. */
@Module({
  children: [ScopeIdsRepo, ScopeNodesRepo],
  exports: [ScopeIds, ScopeNodes],
})
export class ScopeStoreModule {}

export default { modules: [ScopeStoreModule] } satisfies Plugin;
