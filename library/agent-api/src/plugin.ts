import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { AgentApi } from "./agent-api.js";
import { AgentApiRepo } from "./agent-api-repo.js";
import { AgentApiSchema } from "./schema.js";

/** Per-Agent API settings and keys repository behind the AgentApi contract. */
@Module({
  children: [AgentApiRepo],
  exports: [AgentApi],
})
export class AgentApiStoreModule {}

export default { modules: [AgentApiSchema, AgentApiStoreModule] } satisfies Plugin;
