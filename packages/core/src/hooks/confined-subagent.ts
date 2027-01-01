/**
 * A background agent that a stop hook limits to one command and some folders (the answer's
 * `subagent.only`). The harness decides each of its tool calls here, before the Session's own
 * approval does, so the limit holds whatever the agent reads or is told. What it lets through
 * takes the approval mode of the conversation, as every other tool call does:
 *
 * - `exec_command` runs one call of `command` and nothing else: no second command, no pipe, no
 *   redirection, no variable, substitution or file pattern. What the command itself does, the
 *   network included, is the hook author's to check. `input_command` only waits for it or ends it.
 * - `read_file` opens files below `readDirs`, `edit_file` and `write_file` below `writeDirs` and
 *   not below `sealedDirs`. A web address is no file below any.
 * - Every other tool is refused: MCP servers, subagents, whatever a plugin adds.
 *
 * The limit is on what the agent does by itself. Whoever writes to its Session afterwards starts
 * an ordinary run.
 */
import fs from "node:fs";
import path from "node:path";
import type { ApproveFn } from "../interfaces/shared.js";

export interface SubagentLimits {
  /** As it is typed: a path in quotes when it needs them. Must not lie where the agent may write. */
  command: string;
  readDirs: readonly string[];
  writeDirs: readonly string[];
  /** Parts of `writeDirs` that are not to be written: what the command itself runs, when it lies there. */
  sealedDirs: readonly string[];
}

/** Ctrl-C, as input_command takes it. */
const INTERRUPT = "\u0003";

/** One argument: single quotes hold anything, double quotes nothing a shell reads, bare words even less. */
const ARGUMENT = String.raw`(?:'[^']*'|"[^"$\x60\\]*"|[\w@+=:,./#-]+)`;
const ONLY_ARGUMENTS = new RegExp(`^(?:[ \\t]+${ARGUMENT})*[ \\t]*$`);
const ERRORS_TOO = /[ \t]+2>&1[ \t]*$/;
/**
 * cmd.exe runs a .cmd file and reads the line once more, after the shell took the quotes off: what
 * it takes for an operator or a variable would start a second command, as in `look.cmd 'x|whoami'`.
 */
const BATCH_FILE = /\.(?:cmd|bat)"?$/i;
const CMD_READS = /[&|<>^%!\r\n]|'[^']*"[^']*'/;

/** Whether `cmd` is one call of `command` with plain arguments, in a POSIX shell and in PowerShell. */
export function isOneCallOf(cmd: string, command: string): boolean {
  const text = cmd.trim();
  const typed = [command, `"${command}"`].find((form) => text.startsWith(form));
  if (typed === undefined) return false;
  // PowerShell takes a typographic quote for a plain one.
  if (process.platform === "win32" && /[\u2018-\u201f]/.test(text)) return false;
  const args = text.slice(typed.length).replace(ERRORS_TOO, "");
  if (BATCH_FILE.test(command) && CMD_READS.test(args)) return false;
  return ONLY_ARGUMENTS.test(args);
}

/**
 * Where `file` really is, links on the way resolved and in the letter case the disk has, so that
 * another spelling of a folder is the same folder. Null when that cannot be told.
 */
function realPlace(file: unknown): string | null {
  if (typeof file !== "string" || !path.isAbsolute(file)) return null;
  try {
    let at = path.resolve(file);
    const rest: string[] = [];
    while (!fs.existsSync(at)) {
      // A link to nothing does not exist, but a write goes where it points.
      if (fs.lstatSync(at, { throwIfNoEntry: false }) !== undefined) return null;
      rest.unshift(path.basename(at));
      const up = path.dirname(at);
      if (up === at) return null;
      at = up;
    }
    return path.join(fs.realpathSync.native(at), ...rest);
  } catch {
    return null;
  }
}

function isBelow(file: unknown, dirs: readonly string[]): boolean {
  const real = realPlace(file);
  if (real === null) return false;
  return dirs.some((dir) => {
    const root = realPlace(dir);
    return root !== null && real.startsWith(root + path.sep);
  });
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
      return isBelow(args.file_path, limits.readDirs);
    case "edit_file":
    case "write_file":
      return (
        isBelow(args.file_path, limits.writeDirs) && !isBelow(args.file_path, limits.sealedDirs)
      );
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
