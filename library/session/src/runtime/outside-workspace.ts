/**
 * Which paths of a waiting tool call lead outside the Session's workspace.
 *
 * A path says little about where it ends: `../notes` reads like a neighbour, and a folder inside
 * the workspace may be a link to one that is not. The answer is worked out here, on the machine
 * the call will run on, and travels with the approval request, so the person is told in words.
 * Only the arguments that name a place are looked at (`pathArguments`); what a command touches
 * cannot be known before it runs, and nothing here claims to know it.
 */
import fs from "node:fs";
import path from "node:path";
import { pathArguments, readToolRequest } from "@prismshadow/penguin-core/interfaces";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";

/** Links followed before a chain is taken for a loop. */
const MAX_LINKS = 40;

/** Where `target` leads once every link on the way is followed; what does not exist yet stays as named. */
function landsAt(target: string, links = MAX_LINKS): string {
  try {
    return fs.realpathSync.native(target);
  } catch {
    // Not there (a file to be created), or not readable: decided by its parent below.
  }
  const parent = path.dirname(target);
  if (parent === target) return target;
  const folder = landsAt(parent, links);
  let link: string | null = null;
  try {
    link = fs.readlinkSync(target);
  } catch {
    // No link: its own name in its parent.
  }
  // A link to something not there yet: writing through it creates that.
  if (link !== null && links > 0) return landsAt(path.resolve(folder, link), links - 1);
  return path.join(folder, path.basename(target));
}

/** The path arguments of the call of `tool` that lead outside `workspace`, with where they lead. */
export function outsideWorkspace(tool: string, argsJson: string, workspace: string): OutsidePath[] {
  const named = pathArguments(tool);
  if (named.length === 0) return [];
  const root = landsAt(path.resolve(workspace));
  return readToolRequest(tool, argsJson).fields.flatMap(({ name, kind, value }) => {
    // read_file fetches an http(s) URL: that is no place on this disk.
    if (kind !== "path" || value === "" || /^https?:\/\//i.test(value)) return [];
    const lands = landsAt(path.resolve(workspace, value));
    const inside = path.relative(root, lands);
    const outside =
      inside === ".." || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside);
    return outside ? [{ argument: name, path: lands }] : [];
  });
}
