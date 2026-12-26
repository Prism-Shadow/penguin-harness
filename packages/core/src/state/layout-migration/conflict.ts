/**
 * A Project with two folders: a real one at its old place, `<root>/<id>`, and another under
 * `projects/`. A build from before the `projects/` level makes the first when it writes to a
 * Project a newer build created under `projects/` with no link at the old place (issue #2192).
 *
 * The product owner chose (2026-12-14): when one of the two is provably untouched — the folder a
 * build seeds and nothing more ({@link isUntouched}) — it is set aside in
 * `<root>/.layout-conflicts/<id>-<UTC time>/` and the start goes on; the top-level one when both
 * are. Otherwise the start stops before anything moves, saying what each folder holds and what to
 * do. Nothing is deleted: a set-aside folder is the user's data, and no build removes it.
 *
 * Every conflict of the run is decided before any folder is set aside, so a run that stops on a
 * Project whose two folders both hold work has set nothing aside. A folder that cannot be set
 * aside (Windows refusing while a program holds it open) stops the run too; whatever was set
 * aside before it stays there, and the next start settles the rest.
 *
 * Compatibility owner: core's `state/layout-migration/`, removed with the migration at 1.0.
 */
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { BUILTIN_AGENT_IDS } from "../builtin-agents.js";
import { legacyProjectDir, projectDir } from "../paths.js";
import { LayoutMigrationError } from "./error.js";
import { heldOpen, isRealDir, moveDir } from "./move.js";

/** The data root's folder that keeps a Project folder set aside: dot-led, so no Project and no listing takes it. */
export const LAYOUT_CONFLICTS_DIR_NAME = ".layout-conflicts";

/** What a Project folder holds beyond what a build seeds into it. */
export interface FolderUse {
  /** Agents other than the built-in ones a build seeds (and anything else under `agents/`). */
  agents: number;
  /** Files under any Agent's `traces/`: its conversations. */
  conversations: number;
  /** Entries under any Agent's `workspaces/`. */
  workspaces: number;
  /** Entries under any Agent's `scratchpad/`: a Session's drafts. */
  drafts: number;
  /** Non-empty files under any Agent's `agent_state/memory/` (a build seeds an empty `MEMORY.md`). */
  memories: number;
  /** Entries under `organizations/`. */
  organizations: number;
}

async function entries(dir: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

/** The files under `dir`, links not followed; with `nonEmpty`, only those holding a byte. */
async function countFiles(dir: string, nonEmpty = false): Promise<number> {
  let count = 0;
  for (const entry of await entries(dir)) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) count += await countFiles(p, nonEmpty);
    else if (!nonEmpty || (await fs.lstat(p)).size > 0) count += 1;
  }
  return count;
}

/** What the Project folder at `dir` holds beyond its seed. */
export async function folderUse(dir: string): Promise<FolderUse> {
  const use: FolderUse = {
    agents: 0,
    conversations: 0,
    workspaces: 0,
    drafts: 0,
    memories: 0,
    organizations: (await entries(path.join(dir, "organizations"))).length,
  };
  for (const agent of await entries(path.join(dir, "agents"))) {
    if (!agent.isDirectory() || !BUILTIN_AGENT_IDS.includes(agent.name)) {
      use.agents += 1;
      continue;
    }
    const at = path.join(dir, "agents", agent.name);
    use.conversations += await countFiles(path.join(at, "traces"));
    use.workspaces += (await entries(path.join(at, "workspaces"))).length;
    use.drafts += (await entries(path.join(at, "scratchpad"))).length;
    use.memories += await countFiles(path.join(at, "agent_state", "memory"), true);
  }
  return use;
}

/**
 * Whether a Project folder is untouched: built-in Agents only, and no conversation, Workspace,
 * draft, Memory or organization. Its `.project_config.toml` is not looked at: a rename or a saved
 * key does not make a folder used, and the folder set aside keeps it.
 */
export function isUntouched(use: FolderUse): boolean {
  return Object.values(use).every((n) => n === 0);
}

function describe(use: FolderUse): string {
  const parts = [
    `${use.agents} Agent(s) of its own`,
    `${use.conversations} conversation file(s)`,
    `${use.workspaces} Workspace(s)`,
  ];
  if (use.memories > 0) parts.push(`${use.memories} memory file(s)`);
  if (use.organizations > 0) parts.push(`${use.organizations} organization(s)`);
  return parts.join(", ");
}

/** `<root>/.layout-conflicts/<id>-<UTC time>`, made unique when a run sets aside twice in a second. */
async function asideDir(root: string, id: string, now: Date): Promise<string> {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");
  const base = path.join(root, LAYOUT_CONFLICTS_DIR_NAME, `${id}-${stamp}`);
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    try {
      await fs.lstat(candidate);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return candidate;
      throw err;
    }
  }
}

/** One Project's two folders and which of them goes aside. */
interface Decision {
  id: string;
  aside: string;
}

/**
 * Settles every Project of `ids` that has a folder both at its old place and under `projects/`:
 * sets the untouched one aside, or stops the run, with nothing moved, when neither is. A Project
 * whose `projects/` entry is not a real folder is left to the run's own check, which stops it.
 */
export async function settleFolderConflicts(
  root: string,
  ids: readonly string[],
  log: (line: string) => void,
  now: Date = new Date(),
): Promise<void> {
  const decisions: Decision[] = [];
  for (const id of ids) {
    const top = legacyProjectDir(root, id);
    const level = projectDir(root, id);
    if (!(await isRealDir(top)) || !(await isRealDir(level))) continue;
    const topUse = await folderUse(top);
    if (isUntouched(topUse)) {
      decisions.push({ id, aside: top });
      continue;
    }
    const levelUse = await folderUse(level);
    if (isUntouched(levelUse)) {
      decisions.push({ id, aside: level });
      continue;
    }
    const backup = path.join(root, LAYOUT_CONFLICTS_DIR_NAME);
    throw new LayoutMigrationError(
      "project_folder_conflict",
      `The Project "${id}" has two folders, and both hold work: ${top} (${describe(topUse)}) ` +
        `and ${level} (${describe(levelUse)}). This happens when a version from before 0.2.19 ` +
        `writes to this data folder after a newer version set the Project up. Nothing was moved ` +
        `or overwritten. Quit PenguinHarness, decide which folder to keep, move the other one ` +
        `into ${backup}, then start again; the kept one is used from then on.`,
    );
  }
  for (const { id, aside } of decisions) {
    const to = await asideDir(root, id, now);
    await fs.mkdir(path.dirname(to), { recursive: true });
    try {
      await moveDir(aside, to);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new LayoutMigrationError(
        heldOpen(err) ? "folder_in_use" : "step_failed",
        `The Project "${id}" has a second, unused folder at ${aside}, which could not be set ` +
          `aside to ${to} (${reason}). Close any program using it, then start again.`,
      );
    }
    log(
      `[layout] the Project ${id} had two folders; the unused one, ${aside}, was set aside at ${to}`,
    );
  }
}
