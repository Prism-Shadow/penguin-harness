import fs from "node:fs/promises";
import path from "node:path";

/**
 * Workbench data-dir path helpers live in `@prismshadow/penguin-library-http/data-dirs` so
 * both `library/setting` and `library/workbench` share one implementation without a circular
 * dependency; re-exported here to preserve `@prismshadow/penguin-library-workbench/data-dirs`.
 */
export {
  agentWritableRoots,
  ensureDir,
  levelFolders,
  MAX_SOCKET_PATH_BYTES,
  realDirs,
  removeBelow,
  socketPathIn,
  WorkbenchDirError,
  type WorkbenchDataLevel,
  type WorkbenchDataPaths,
  type WorkbenchPlace,
} from "@prismshadow/penguin-library-http/data-dirs";

/**
 * Keeps the old place's link leading somewhere: while `<agentDir>/workbenches` is a link, its
 * target exists. For whatever replaces `agent_state/` wholesale.
 */
export async function ensureWorkbenchLinkTarget(agentDir: string): Promise<void> {
  const kind = await fs.lstat(path.join(agentDir, "workbenches")).catch(() => null);
  if (kind?.isSymbolicLink()) {
    await fs.mkdir(path.join(agentDir, "agent_state", "workbenches"), { recursive: true });
  }
}
