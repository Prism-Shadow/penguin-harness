/**
 * The link a Project this build creates leaves at its old place, `<root>/<id>`, the same link the
 * migration leaves for a Project it moves (link.ts).
 *
 * A build from before the `projects/` level (0.2.18 and earlier) still opens `<root>/<id>` for
 * every Project web.db lists. With the link there its writes land in the Project's folder under
 * `projects/`; without it, its first write — a rename, a model saved, an Agent created — makes a
 * second, real folder at the top level with its own `.project_config.toml`, and the next start of
 * this build stops on two folders for one Project (issue #2192). A fresh data root is the usual
 * case: nothing moved, so the migration left no link, and its `default_project` was seeded under
 * `projects/` alone.
 *
 * The link is only left where nothing is: a top-level name the server or a person already uses
 * is never replaced, and that Project stays out of an older build's reach, as it would be anyway.
 * And it is only left for an id with an underscore (`default_project`, `<user>-default_project`,
 * `my_team`): the server and its plugins make their own top-level folders later, as they need
 * them (`uploads`, `machines`, `computer-use`, …), always named in one word or kebab-case, and a
 * link already holding such a name would take that folder into the Project's. A Project without
 * one is reached by the conflict handling instead (conflict.ts) if an older build writes to it.
 *
 * Every start also leaves the link for each Project under `projects/` that has none, so a
 * Project a 0.2.19–0.2.22 build created gets it too (product owner, 2026-12-14).
 *
 * Compatibility owner: core's `state/layout-migration/`; removed with the migration at 1.0, when
 * the cleanup step deletes these links with the migration's own.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { legacyProjectDir, projectDir } from "../paths.js";
import { listProjectDirs } from "../project-dirs.js";
import { linkDir, linkTarget } from "./link.js";
import { lstatOrNull } from "./move.js";

/** Whether a Project of this id gets a link at its old place: its id holds an underscore. */
export function linksOldPlace(projectId: string): boolean {
  return projectId.includes("_");
}

/**
 * Leaves the link at the Project's old place when nothing is there and the id takes one
 * ({@link linksOldPlace}). Answers whether the link is there; one already reaching the Project's
 * folder counts.
 */
export async function linkProjectOldPlace(root: string, projectId: string): Promise<boolean> {
  if (!linksOldPlace(projectId)) return false;
  const at = legacyProjectDir(root, projectId);
  const target = projectDir(root, projectId);
  const existing = await linkTarget(at);
  if (existing !== null) return path.resolve(existing) === path.resolve(target);
  if ((await lstatOrNull(at)) !== null) return false;
  try {
    await linkDir(at, target);
  } catch (err) {
    // Something took the name between the look and the link: it is not ours to replace.
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  }
  return true;
}

/** Removes the link at the Project's old place when it reaches the Project's folder; nothing else. */
export async function unlinkProjectOldPlace(root: string, projectId: string): Promise<void> {
  const at = legacyProjectDir(root, projectId);
  const existing = await linkTarget(at);
  if (existing === null) return;
  if (path.resolve(existing) !== path.resolve(projectDir(root, projectId))) return;
  await fs.unlink(at);
}

/**
 * Every start's pass: the link at the old place of each Project under `projects/` that has
 * nothing there. A link that cannot be made is reported and skipped; it is no reason to stop.
 */
export async function linkProjectsOldPlaces(
  root: string,
  log: (line: string) => void,
): Promise<void> {
  for (const { id } of await listProjectDirs(root)) {
    if (!linksOldPlace(id)) continue;
    const at = legacyProjectDir(root, id);
    // Only where nothing is: something there, or a look that fails, leaves the name alone.
    if ((await lstatOrNull(at).catch(() => undefined)) !== null) continue;
    try {
      if (await linkProjectOldPlace(root, id)) log(`[layout] linked ${at} to the Project ${id}`);
    } catch (err) {
      log(
        `[layout] could not link ${at} to the Project ${id} ` +
          `(${err instanceof Error ? err.message : String(err)})`,
      );
    }
  }
}
