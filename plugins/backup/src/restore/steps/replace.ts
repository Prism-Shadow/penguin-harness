/**
 * Step 9: the staged data root takes the data root's place. What was there is renamed aside,
 * whole, to `<root>.before-restore-<time>` (never deleted: the Settings page lists it, to remove
 * or show in the file manager); then the staging folder is renamed to the data root. Both are
 * renames inside one filesystem. Windows refuses a rename while a program holds the folder open
 * (a terminal, an editor, an Explorer window): it is tried again for a few seconds, then the
 * restore stops with `folder_in_use` and nothing was replaced.
 *
 * Done again after an interruption, it picks up after whichever rename had happened.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { heldOpen, moveDir } from "@prismshadow/penguin-core/data-root";
import { RestoreError } from "../error.js";
import { EXTERNAL_STAGING_DIR, RESTORE_META_DIR } from "./unpack.js";

async function exists(p: string): Promise<boolean> {
  try {
    await fs.lstat(p);
    return true;
  } catch {
    return false;
  }
}

function inUse(root: string): RestoreError {
  return new RestoreError(
    "folder_in_use",
    `Windows would not move ${root}: a program has it, or a file in it, open (a terminal, an ` +
      `editor, an Explorer window). Close it, then restore again; nothing was replaced.`,
  );
}

export async function replaceRoot(
  root: string,
  staging: string,
  aside: string | null,
): Promise<void> {
  // The restore's own files leave the staged root before it becomes the data root.
  await fs.rm(path.join(staging, RESTORE_META_DIR), { recursive: true, force: true });
  await fs.rm(path.join(staging, EXTERNAL_STAGING_DIR), { recursive: true, force: true });
  if (await exists(root)) {
    if (aside !== null) {
      try {
        await moveDir(root, aside);
      } catch (err) {
        if (heldOpen(err)) throw inUse(root);
        throw err;
      }
    } else {
      // Nothing worth keeping: an empty folder.
      await fs.rmdir(root);
    }
  }
  try {
    await moveDir(staging, root);
  } catch (err) {
    if (heldOpen(err)) throw inUse(staging);
    throw err;
  }
  await fs.rm(path.join(root, "restore.json"), { force: true });
}
