/**
 * Which npm versions an Agent's plugin detail and its Use library version confirmation name.
 *
 * An install from 2026-12-08 on records the plugin's npm version in every part it writes, so
 * the Agent's copy has a version of its own (`AgentPluginGroup.installedVersion`). Where it has
 * one, the detail names it; a copy newer than the library's then reads as the move reinstalling
 * makes, `0.3.0 → 0.2.0`. A copy installed earlier records none, and reads exactly as before:
 * the detail names the library's version, except beside a copy newer than it, where that version
 * would read as the Agent's.
 */
import type { AgentPluginGroup } from "@prismshadow/penguin-web/internal-hub";

/** The two npm versions a reinstall moves an Agent's copy between. */
export interface VersionChange {
  from: string;
  to: string;
}

/**
 * For a copy newer than the library's that recorded its npm version, and a library version
 * that differs from it: the move Use library version makes. Null otherwise — the copy recorded
 * none, or the two are the same release (its parts' dated versions differ, not the plugin's).
 */
export function aheadVersionChange(
  entry: Pick<AgentPluginGroup, "status" | "libraryVersion" | "installedVersion">,
): VersionChange | null {
  const { status, libraryVersion, installedVersion } = entry;
  if (status !== "ahead" || libraryVersion === null || installedVersion === null) return null;
  if (libraryVersion === installedVersion) return null;
  return { from: installedVersion, to: libraryVersion };
}

/**
 * The version the detail shows: the Agent's copy's own when it recorded one; else the library's
 * (`libraryRowVersion`), but not beside a copy newer than it.
 */
export function agentCopyVersion(
  entry: Pick<AgentPluginGroup, "status" | "installedVersion">,
  libraryRowVersion: string | undefined,
): string | undefined {
  if (entry.installedVersion !== null) return entry.installedVersion;
  return entry.status === "ahead" ? undefined : libraryRowVersion;
}
