import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { AgentStateHistoryModule } from "./engines.js";
export {
  AgentStateHistory,
  AgentStateEngines,
  type AgentStateEnginesSlots,
  type VersionStore,
} from "./engines.js";
export { agentStateRepoDir, blobOid, treeId, isGitName, type SourceFile } from "./repo.js";
export type { VersionAuthor } from "./git-identity.js";
export { removeLeftovers } from "./leftovers.js";
export default { modules: [AgentStateHistoryModule] } satisfies Plugin;
