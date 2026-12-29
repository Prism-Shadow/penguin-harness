/**
 * A backup goes through the app's one downloader, so the download panel lists it like every export
 * and the card follows the same download (backup-section.tsx). Which one was started last is kept
 * outside the page, for the app's life: opening Settings again finds a backup still packing.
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
