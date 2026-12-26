/**
 * The folder a stop hook names as the Workspace of the subagents its next Task starts. Hook
 * packages sit in agent-writable state, so a hook must not be able to point a subagent at a place
 * its Session has nothing to do with: only a folder inside the Session's own scratchpad will do,
 * judged by where it really lies, whatever `..` or links its path goes through.
 */
import fs from "node:fs";
import path from "node:path";

/** The real path of `dir`; throws, with the reason, when it is not a folder inside `scratchpad`. */
export function subagentWorkspaceIn(scratchpad: string, dir: string): string {
  if (!path.isAbsolute(dir)) throw new Error(`${dir} is not an absolute path`);
  let real: string;
  try {
    // The native one: on Windows the other leaves a short name (`RUNNER~1`) as it is.
    real = fs.realpathSync.native(dir);
  } catch {
    throw new Error(`${dir} does not exist`);
  }
  let home: string;
  try {
    home = fs.realpathSync.native(scratchpad);
  } catch {
    throw new Error("the Session has no scratchpad");
  }
  const rel = path.relative(home, real);
  if (rel === "" || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))
    throw new Error(`${dir} does not lie inside the Session's scratchpad`);
  if (!fs.statSync(real).isDirectory()) throw new Error(`${dir} is not a folder`);
  return real;
}
