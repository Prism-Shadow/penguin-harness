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
 *
 * Compatibility owner: core's `state/layout-migration/`; removed with the migration at 1.0, when
 * the cleanup step deletes these links with the migration's own.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { legacyProjectDir, projectDir } from "../paths.js";
import { linkDir, linkTarget } from "./link.js";
import { lstatOrNull } from "./move.js";

/**
 * Leaves the link at the Project's old place when nothing is there. Answers whether it left one;
 * a link already reaching the Project's folder counts.
 */
export async function linkProjectOldPlace(root: string, projectId: string): Promise<boolean> {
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
