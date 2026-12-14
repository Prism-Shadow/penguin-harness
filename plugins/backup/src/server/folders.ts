/**
 * Where the backup dialog proposes to save, on the server's computer: the folder the last backup
 * went into (remembered in the server's settings, so every admin's page proposes the same one),
 * otherwise the person's Documents folder, otherwise their home folder. And how much room is there.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** The server setting that remembers the last folder a backup was saved in. */
export const LAST_FOLDER_KEY = "backup:last-folder";

/** The part of the server's settings this reads and writes. */
export interface FolderSettings {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

async function isDir(dir: string): Promise<boolean> {
  return (await fs.stat(dir).catch(() => null))?.isDirectory() === true;
}

/** The folder the dialog proposes. */
export async function proposedFolder(
  settings: FolderSettings,
  home: string = os.homedir(),
): Promise<string> {
  const last = settings.get(LAST_FOLDER_KEY);
  if (last !== null && last !== "" && path.isAbsolute(last)) return last;
  const documents = path.join(home, "Documents");
  return (await isDir(documents)) ? documents : home;
}

export function rememberFolder(settings: FolderSettings, folder: string): void {
  settings.set(LAST_FOLDER_KEY, folder);
}

/** Free bytes on the disk `folder` would be on: its own, or its nearest existing parent's. */
export async function freeBytesAt(folder: string): Promise<number | null> {
  let at = path.resolve(folder);
  for (;;) {
    const st = await fs.statfs(at).catch(() => null);
    if (st !== null) return Number(st.bavail) * Number(st.bsize);
    const up = path.dirname(at);
    if (up === at) return null;
    at = up;
  }
}
