/**
 * Whether a library plugin on this server is an author's own directory.
 *
 * Linking a directory (`penguin plugin link`, or the same from the Plugins page) makes npm put a
 * symbolic link to it at `<root>/plugins/node_modules/<name>`; a package from a registry or an
 * archive is unpacked there as a real folder. That link is the whole record: an app an agent
 * builds as a plugin is installed this way, and is nobody else's until it is published.
 */
import fsp from "node:fs/promises";
import path from "node:path";

export async function isLinkedPlugin(root: string, name: string): Promise<boolean> {
  const entry = path.join(root, "plugins", "node_modules", ...name.split("/"));
  return (await fsp.lstat(entry).catch(() => null))?.isSymbolicLink() ?? false;
}
