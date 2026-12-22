/**
 * Moved to the machines domain package (@prismshadow/penguin-library-machine/upgrade,
 * machines restack S16). Re-exported so the server's existing importers keep their spelling —
 * with the pushed-build reader this server binds: the library's `upgradeRemote` takes the
 * reader explicitly, and a caller on the old path passes none, so the shim supplies the
 * server's own (`readPushedBuild`) and the old two-argument shape keeps answering with the
 * pushed build instead of `no-build`.
 */
import {
  classifyUpgradeAnswer,
  refusalDetail,
  upgradeRemote as libraryUpgradeRemote,
} from "@prismshadow/penguin-library-machine/upgrade";
import type { UpgradeOutcome } from "@prismshadow/penguin-library-machine/upgrade";
import type { MachineBuildReader } from "@prismshadow/penguin-library-machine/ports";
import type http from "node:http";
import { pushedAssetsKey, readPushedBuild } from "../hmr/pushed-build.js";

// A carried selection is immutable. Share its one walk between this App and its install plan.
let selected: { dir: string; key: string } | undefined;
export function machineAssetsKey(dir: string): string {
  if (selected?.dir !== dir) selected = { dir, key: pushedAssetsKey(dir) };
  return selected.key;
}

export { classifyUpgradeAnswer, refusalDetail, readPushedBuild };
export type { UpgradeOutcome };

/** Applies this server's build on the machine reachable at `port`. Never throws. */
export async function upgradeRemote(opts: {
  /** A dial through the machine's connection, and its server's port over there. */
  agent: http.Agent;
  port: number;
  /** A session on that machine, as its own cookie (`penguin_session=…`). */
  cookie: string;
  dataRoot: string;
  /**
   * Reads this server's own pushed build (the assembly binds the server's push seam). Omitted
   * only where there is nothing to read — the packaged build — which answers `no-build`.
   */
  readBuild?: MachineBuildReader;
  onProgress?: (line: string) => void;
}): Promise<UpgradeOutcome> {
  return libraryUpgradeRemote({ ...opts, readBuild: opts.readBuild ?? readPushedBuild });
}
