import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { ScopeNodes } from "./nodes.js";
import { ScopeNodesRepo } from "./scope-nodes-repo.js";

/** ScopeNodes VFS repository behind the `ScopeNodes` contract. */
@Module({
  children: [ScopeNodesRepo],
  exports: [ScopeNodes],
})
export class ScopeStoreModule {}

export default { modules: [ScopeStoreModule] } satisfies Plugin;
