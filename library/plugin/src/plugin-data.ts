/**
 * The data a plugin's workbenches keep on an Agent — `<agentDir>/app/data/<workbench>` each
 * (core `workbenchDataDir`) — measured for the uninstall confirm, which keeps it unless asked to
 * delete it and names what it holds either way.
 *
 * A folder is walked without following a link (one the Agent left points wherever it points, and
 * the uninstall never follows it either), counting regular files and summing their sizes. The walk
 * stops after {@link MAX_ENTRIES} entries so a folder of a million small files cannot hold the
 * confirm: its figures are then "at least" (`complete: false`). A folder that is missing, empty or
 * not a directory is left out — there is nothing of it to keep.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { workbenchDataDir } from "@prismshadow/penguin-core";
import type { PluginDataFolder } from "./types.js";

/** Entries a measure visits before it stops and reports what it counted so far. */
export const MAX_ENTRIES = 50_000;

/** Regular files under `dir` and their bytes, links not followed; `complete` false at the bound. */
export async function measureFolder(
  dir: string,
  maxEntries = MAX_ENTRIES,
): Promise<{ files: number; bytes: number; complete: boolean }> {
  let files = 0;
  let bytes = 0;
  let visited = 0;
  const pending = [dir];
  while (pending.length > 0) {
    const current = pending.pop()!;
    const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (++visited > maxEntries) return { files, bytes, complete: false };
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(full);
      else if (entry.isFile()) {
        const stat = await fs.lstat(full).catch(() => null);
        if (stat !== null) {
          files += 1;
          bytes += stat.size;
        }
      }
    }
  }
  return { files, bytes, complete: true };
}

/** Whether `dir` is a real directory holding at least one entry (a link to one is not). */
async function holdsAnything(dir: string): Promise<boolean> {
  const stat = await fs.lstat(dir).catch(() => null);
  if (stat === null || !stat.isDirectory()) return false;
  return (await fs.readdir(dir).catch(() => [])).length > 0;
}

/** The data folders of `workbenches` on the Agent that hold anything, measured. */
export async function pluginDataOn(
  root: string,
  projectId: string,
  agentId: string,
  workbenches: readonly string[],
): Promise<PluginDataFolder[]> {
  const out: PluginDataFolder[] = [];
  for (const workbench of workbenches) {
    const dir = workbenchDataDir(root, projectId, agentId, workbench);
    if (!(await holdsAnything(dir))) continue;
    out.push({ workbench, path: dir, ...(await measureFolder(dir)) });
  }
  return out;
}

/** The data folders of `workbenches` on the Agent that hold anything, unmeasured: what an uninstall keeps. */
export async function keptDataOn(
  root: string,
  projectId: string,
  agentId: string,
  workbenches: readonly string[],
): Promise<Array<{ workbench: string; path: string }>> {
  const out: Array<{ workbench: string; path: string }> = [];
  for (const workbench of workbenches) {
    const dir = workbenchDataDir(root, projectId, agentId, workbench);
    if (await holdsAnything(dir)) out.push({ workbench, path: dir });
  }
  return out;
}
