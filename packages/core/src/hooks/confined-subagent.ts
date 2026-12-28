/**
 * A background agent that a stop hook limits to one command and two folders (the answer's
 * `subagent.only`). The harness decides each of its tool calls here, before the Session's own
 * approval does, so the limit holds whatever the agent reads or is told:
 *
 * - `exec_command` runs one call of `command` and nothing else: no second command, no pipe, no
 *   redirection, no variable, substitution or file pattern. What the command itself does, the
 *   network included, is the hook author's to check. `input_command` only waits for it or ends it.
 * - `read_file` opens files below `readDir`, `edit_file` and `write_file` below `writeDir`. A web
 *   address is no file below either.
 * - Every other tool is refused: MCP servers, subagents, whatever a plugin adds.
 *
 * The limit is on what the agent does by itself. Whoever writes to its Session afterwards starts
 * an ordinary run.
 */
import fs from "node:fs";
import path from "node:path";
import type { ApproveFn } from "../interfaces/shared.js";

export interface SubagentLimits {
  /** As it is typed: a path in quotes when it needs them. Must not lie below `writeDir`. */
  command: string;
  readDir: string;
  writeDir: string;
}

/** Ctrl-C, as input_command takes it. */
const INTERRUPT = "\u0003";

/** One argument: single quotes hold anything, double quotes nothing a shell reads, bare words even less. */
const ARGUMENT = String.raw`(?:'[^']*'|"[^"$\x60\\]*"|[\w@+=:,./#-]+)`;
const ONLY_ARGUMENTS = new RegExp(`^(?:[ \\t]+${ARGUMENT})*[ \\t]*(?:2>&1[ \\t]*)?$`);

/** Whether `cmd` is one call of `command` with plain arguments, in a POSIX shell and in PowerShell. */
export function isOneCallOf(cmd: string, command: string): boolean {
  const text = cmd.trim();
  const typed = [command, `"${command}"`].find((form) => text.startsWith(form));
  if (typed === undefined) return false;
  // cmd.exe, which runs a .cmd file, reads a variable between percent signs even inside quotes,
  // and PowerShell takes a typographic quote for a plain one.
  if (process.platform === "win32" && /[%\u2018-\u201f]/.test(text)) return false;
  return ONLY_ARGUMENTS.test(text.slice(typed.length));
}

/** Whether `file` is below `dir`, with symbolic links on the way resolved. */
function isBelow(file: unknown, dir: string): boolean {
  if (typeof file !== "string" || !path.isAbsolute(file)) return false;
  try {
    const root = fs.realpathSync(dir);
    let at = path.resolve(file);
    const rest: string[] = [];
    while (!fs.existsSync(at)) {
      // A link to nothing does not exist, but a write goes where it points.
      if (fs.lstatSync(at, { throwIfNoEntry: false }) !== undefined) return false;
      rest.unshift(path.basename(at));
      const up = path.dirname(at);
      if (up === at) return false;
      at = up;
    }
    const real = path.join(fs.realpathSync(at), ...rest);
    return real.startsWith(root + path.sep);
  } catch {
    return false;
  }
}

function permitted(name: string, argsJson: string, limits: SubagentLimits): boolean {
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(argsJson) as Record<string, unknown>;
  } catch {
    return false;
  }
  if (args === null || typeof args !== "object") return false;
  switch (name) {
    case "exec_command":
      return typeof args.cmd === "string" && isOneCallOf(args.cmd, limits.command);
    case "input_command":
      return args.chars === undefined || args.chars === "" || args.chars === INTERRUPT;
    case "read_file":
      return isBelow(args.file_path, limits.readDir);
    case "edit_file":
    case "write_file":
      return isBelow(args.file_path, limits.writeDir);
    default:
      return false;
  }
}

/** `approve` for an agent with limits: a call outside them never reaches it. */
export function withSubagentLimits(approve: ApproveFn, limits: SubagentLimits): ApproveFn {
  return async (toolCall, context) => {
    const { name, arguments: args } = toolCall.payload;
    return permitted(name, args, limits) ? approve(toolCall, context) : "forbidden";
  };
}
