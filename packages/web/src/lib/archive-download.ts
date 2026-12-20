/**
 * "Export as zip" for Skill, hook package, workbench, plugin, theme-pack, Agent and memory-group
 * rows: the archive goes through the app's one downloader (lib/downloads/), so it is listed in
 * the download panel with its progress, and a refusal shows there with the server's reason and a
 * Retry instead of being saved as a file of error JSON. The server's Content-Disposition is the
 * authority on the filename (it appends -v<version> when the installed copy declares one);
 * `<fallbackName>.zip` is what the save dialog suggests and what covers a missing header.
 *
 * Resolves once the download is listed (to its id; null when the save dialog was dismissed): the
 * transfer and its outcome are the panel's from there.
 */
import { startDownload } from "./downloads";

export function downloadArchive(url: string, fallbackName: string): Promise<string | null> {
  return startDownload({ url, name: `${fallbackName}.zip` });
}
