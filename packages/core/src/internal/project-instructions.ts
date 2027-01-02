import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { modelVisiblePath } from "./model-visible-path.js";

/** The first of these with any text speaks for its directory. */
const FILENAMES = ["AGENTS.override.md", "AGENTS.md", "CLAUDE.md"];
/** For all directories together, the labels included. */
const MAX_BYTES = 32 * 1024;

/** From the nearest Git root (a linked worktree's `.git` is a file) down to `cwd`; outside Git, `cwd` alone. */
function projectDirectories(cwd: string): string[] {
  const dirs = [path.resolve(cwd)];
  while (!existsSync(path.join(dirs[0]!, ".git"))) {
    const parent = path.dirname(dirs[0]!);
    if (parent === dirs[0]) return dirs.slice(-1);
    dirs.unshift(parent);
  }
  return dirs;
}

/** A file's text; empty when it is missing, unreadable or no regular file (a link to a device never ends). */
async function readText(file: string): Promise<string> {
  try {
    return (await fs.stat(file)).isFile() ? (await fs.readFile(file, "utf8")).trimEnd() : "";
  } catch {
    return "";
  }
}

/** The instruction files a repository keeps for Agents, for the end of the system prompt; empty without any. */
export async function loadProjectInstructions(cwd: string): Promise<string> {
  let section = "";
  for (const dir of projectDirectories(cwd)) {
    for (const name of FILENAMES) {
      const file = path.join(dir, name);
      const text = await readText(file);
      if (text === "") continue;
      section += section === "" ? "# Project instructions\n\n" : "\n\n";
      section += `Instructions from ${modelVisiblePath(file)}:\n${text}`;
      break;
    }
  }
  // As a stream, the decoder leaves out a character that the cut went through.
  return new TextDecoder().decode(Buffer.from(section).subarray(0, MAX_BYTES), { stream: true });
}
