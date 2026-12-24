/**
 * The backup on Settings › Storage & backup goes through the app's one downloader (the face's
 * `startDownload`), so it is listed in the download panel like every export, and the card follows
 * that same download in place (backup-section.tsx). The card knows the file is there only when the
 * downloader says so: the browser wrote and saved the last byte, or the desktop shell reported the
 * file complete. A click alone proves nothing.
 *
 * Which download was started last is kept for the app's life, outside the page: closing Settings
 * and opening it again finds a backup still packing, and its button still waiting. A reload forgets
 * it, like the restore's result line.
 */
import { createStore } from "zustand/vanilla";
import { startDownload } from "@prismshadow/penguin-web-plugin";
import { backupFileName } from "../format/format";
import { choiceName, type BackupPart } from "../types";
import { backupDownloadUrl } from "./api";

/** The backup started last, by its download; null before any. */
export const backupDownload = createStore<{ id: string | null }>(() => ({ id: null }));

/**
 * Starts a backup of `parts`; call it from the click itself (the save dialog needs the gesture). A
 * dismissed save dialog starts nothing and leaves the card as it was.
 */
export async function backUp(parts: readonly BackupPart[]): Promise<void> {
  const id = await startDownload({
    url: backupDownloadUrl(parts),
    // What the save dialog suggests; the server's Content-Disposition names the file otherwise.
    name: backupFileName(choiceName(parts), new Date()),
  });
  if (id !== null) backupDownload.setState({ id });
}
