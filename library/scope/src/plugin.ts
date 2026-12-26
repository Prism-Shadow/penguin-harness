import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { ScopeIds, ScopeIdsRepo } from "./resource-id.js";
import { ScopeNodes } from "./nodes.js";
import { ScopeSchema } from "./schema.js";
import { ScopeNodesRepo } from "./scope-nodes-repo.js";

/** ScopeNodes and ScopeIds repositories behind the `ScopeNodes` / `ScopeIds` contracts. */
@Module({
  children: [ScopeIdsRepo, ScopeNodesRepo],
  exports: [ScopeIds, ScopeNodes],
})
export class ScopeStoreModule {}

export default { modules: [ScopeSchema, ScopeStoreModule] } satisfies Plugin;
