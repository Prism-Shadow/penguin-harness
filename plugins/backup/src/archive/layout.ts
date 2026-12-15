/**
 * Where the backup finds each part of the data root. The server half hands over the host's own
 * `DataLayout` (the plugin face), so every path follows the host's helpers wherever a folder
 * moves. `penguin backup` runs with no server — it reads the data root directly, the way
 * `penguin server reset-admin-password` does — and builds the same layout from core's helpers;
 * the three folders core does not define are named as their owners name them (the plugin
 * library's `pluginsPrefix`, the workbench library's `agentStateRepoDir`, the agent library's
 * `deletingDir`), which the CLI does not load for this.
 */
import path from "node:path";
import {
  agentAppDir,
  agentDir,
  agentStateDir,
  agentsDir,
  projectConfigPath,
  projectDir,
  projectsDir,
  scratchpadDir,
  sharedEnvDir,
  snapshotsDir,
  tracesDir,
  workspacesDir,
} from "@prismshadow/penguin-core/data-root";

/** The part of the host's `DataLayout` the backup reads. */
export interface BackupLayout {
  root(): string;
  projectsDir(): string;
  projectDir(projectId: string): string;
  projectConfigPath(projectId: string): string;
  agentsDir(projectId: string): string;
  agentDir(projectId: string, agentId: string): string;
  tracesDir(projectId: string, agentId: string): string;
  agentStateDir(projectId: string, agentId: string): string;
  agentStateRepoDir(projectId: string, agentId: string): string;
  snapshotsDir(projectId: string, agentId: string): string;
  scratchpadDir(projectId: string, agentId: string): string;
  workspacesDir(projectId: string, agentId: string): string;
  sharedEnvDir(projectId: string, agentId: string): string;
  workbenchCachesDir(projectId: string, agentId: string): string;
  deletingDir(projectId: string): string;
  pluginsDir(): string;
}

/** The layout of the data root at `root`, without a server. */
export function rootLayout(root: string): BackupLayout {
  return {
    root: () => root,
    projectsDir: () => projectsDir(root),
    projectDir: (p) => projectDir(root, p),
    projectConfigPath: (p) => projectConfigPath(root, p),
    agentsDir: (p) => agentsDir(root, p),
    agentDir: (p, a) => agentDir(root, p, a),
    tracesDir: (p, a) => tracesDir(root, p, a),
    agentStateDir: (p, a) => agentStateDir(root, p, a),
    agentStateRepoDir: (p, a) => path.join(agentDir(root, p, a), "agent_state.git"),
    snapshotsDir: (p, a) => snapshotsDir(root, p, a),
    scratchpadDir: (p, a) => scratchpadDir(root, p, a),
    workspacesDir: (p, a) => workspacesDir(root, p, a),
    sharedEnvDir: (p, a) => sharedEnvDir(root, p, a),
    workbenchCachesDir: (p, a) => path.join(agentAppDir(root, p, a), "cache"),
    deletingDir: (p) => path.join(agentsDir(root, p), ".deleting"),
    pluginsDir: () => path.join(root, "plugins"),
  };
}
