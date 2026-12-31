/**
 * Which npm version an Agent's plugin detail names: the copy's own where its install recorded one,
 * else the library's, except beside a copy newer than it, where that would read as the Agent's.
 */
import type { AgentPluginGroup } from "@prismshadow/penguin-web/internal-hub";

/** The two npm versions a reinstall moves an Agent's copy between. */
export interface VersionChange {
  from: string;
  to: string;
}

/**
 * The move Use library version makes; null when the copy recorded none or the two are the same
 * release.
 */
export function aheadVersionChange(
  entry: Pick<AgentPluginGroup, "status" | "libraryVersion" | "installedVersion">,
): VersionChange | null {
  const { status, libraryVersion, installedVersion } = entry;
  if (status !== "ahead" || libraryVersion === null || installedVersion === null) return null;
  if (libraryVersion === installedVersion) return null;
  return { from: installedVersion, to: libraryVersion };
}

export function agentCopyVersion(
  entry: Pick<AgentPluginGroup, "status" | "installedVersion">,
  libraryRowVersion: string | undefined,
): string | undefined {
  if (entry.installedVersion !== null) return entry.installedVersion;
  return entry.status === "ahead" ? undefined : libraryRowVersion;
}
