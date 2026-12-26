/**
 * «Back up» on each row of Settings › Server › Backup & move: the part's backup goes through the
 * app's one downloader (the face's `startDownload`), so it is listed in the download panel like
 * every export, and the row follows that same download in place (backup-section.tsx). The row
 * knows the file is there only when the downloader says so: the browser wrote and saved the last
 * byte, or the desktop shell reported the file complete. A click alone proves nothing.
 *
 * Which download each row started last is kept for the page's life, outside the Settings dialog:
 * closing and opening it again finds a backup still packing, and its row still unable to start a
 * second one. A reload forgets it, like the restore's result line.
 */
import { createStore } from "zustand/vanilla";
import { startDownload } from "@prismshadow/penguin-web-plugin";
import { backupFileName } from "../format/format";
import type { BackupScope } from "../types";
import { backupDownloadUrl } from "./api";

/** The download each row started last, by its scope. */
export type BackupDownloads = Partial<Record<BackupScope, string>>;

export const backupDownloads = createStore<BackupDownloads>(() => ({}));

/**
 * Starts the row's backup; call it from the click itself (the save dialog needs the gesture). A
 * dismissed save dialog starts nothing and leaves the row as it was.
 */
export async function backUp(scope: BackupScope): Promise<void> {
  const id = await startDownload({
    url: backupDownloadUrl(scope),
    // What the save dialog suggests; the server's Content-Disposition names the file otherwise.
    name: backupFileName(scope, new Date()),
  });
  if (id !== null) backupDownloads.setState({ [scope]: id });
}
