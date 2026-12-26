/**
 * Pure agent subprocess path helpers shared by `SessionManager` and the server's CLI-shim
 * module (`services/cli-shim.ts`). Outbound `NO_PROXY` helpers (`LOOPBACK_NO_PROXY`,
 * `LOCAL_NETWORKS`, `mergedNoProxy`, `agentNoProxy`) live in `@prismshadow/penguin-library-net`.
 */

import path from "node:path";

/** `<root>/bin`, the directory the shim is written to and the Session puts on PATH. */
export function cliShimDir(root: string): string {
  return path.join(root, "bin");
}
