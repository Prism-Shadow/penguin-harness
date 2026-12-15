/**
 * Shell steps: the CLI as a desktop shell runs it for its page, started with
 * `PENGUIN_SHELL_STEP=1` (and `PENGUIN_SHELL_SERVER_PID`, the shell's own server while it still
 * runs).
 *
 * A page may ask its shell to run a command — a step only a process outside the server can take,
 * such as one that needs the server stopped. Which commands may run that way is the command's own
 * declaration (`CliCommandData.shellStep`), so the gate is here, in the host that registers them:
 *
 * - only shipped commands that declare shell steps are registered, and under each only the
 *   declared paths can run — any other subcommand is taken off, and a node on the way to a
 *   declared path that is not itself declared refuses;
 * - the CLI's own commands, the plugin commands a server would run, and the bare program refuse;
 * - with no words at all, it answers the declared steps, so the shell can refuse an undeclared
 *   one before it stops anything.
 *
 * Every answer is one JSON object per line on stdout — `{"event": …}`, then `{"result": …}` or
 * `{"error": {"code", "message"}}` — which is what the shell reads.
 */
import type { Command } from "commander";
import type { CliShellStep } from "@prismshadow/penguin-core/cli";

const SHELL_STEP_ENV = "PENGUIN_SHELL_STEP";
const SHELL_SERVER_PID_ENV = "PENGUIN_SHELL_SERVER_PID";

/** The shell step this process runs, read from its environment; null when it runs none. */
export function shellStepOf(env: NodeJS.ProcessEnv): CliShellStep | null {
  if (env[SHELL_STEP_ENV] !== "1") return null;
  const pid = Number(env[SHELL_SERVER_PID_ENV]);
  return { serverPid: Number.isSafeInteger(pid) && pid > 0 ? pid : null };
}

/** Writes one answer line for the shell. */
export function writeShellStepLine(line: object): void {
  process.stdout.write(`${JSON.stringify(line)}\n`);
}

/** The exit code of a refused shell step: commander's for a command line typed wrong. */
const REFUSED = 2;

/** Answers that this command line is not a declared shell step; the invocation's exit code. */
export function refuseShellStep(argv: readonly string[]): number {
  writeShellStepLine({
    error: {
      code: "not_a_shell_step",
      message: `'${argv.join(" ")}' is not a command this CLI runs as a shell step.`,
    },
  });
  return REFUSED;
}

/** The command line of each declared path under `key`: its words, space-joined (`backup restore`). */
export function shellStepCommands(key: string, paths: readonly string[]): string[] {
  const head = key.split(".");
  return paths.map((p) => [...head, ...(p === "" ? [] : p.split("."))].join(" "));
}

const startsWith = (path: readonly string[], prefix: readonly string[]): boolean =>
  prefix.length <= path.length && prefix.every((segment, i) => segment === path[i]);

/** Whether the words of `argv` before its first option begin with one of the `steps` command lines. */
export function namesShellStep(argv: readonly string[], steps: readonly string[]): boolean {
  const words: string[] = [];
  for (const arg of argv) {
    if (arg.startsWith("-")) break;
    words.push(arg);
  }
  return steps.some((step) => startsWith(words, step.split(" ")));
}

/**
 * Leaves only the declared `paths` runnable under `node`, the command at a shell step's key: a
 * subcommand on the way to no declared path is taken off, and a command on the way that is not
 * declared itself runs `refuse` instead of its action.
 */
export function limitToShellSteps(
  node: Command,
  paths: readonly string[],
  refuse: () => void,
): void {
  const declared = paths.map((p) => (p === "" ? [] : p.split(".")));
  const walk = (cmd: Command, at: readonly string[]): void => {
    const children = cmd.commands as Command[];
    for (const child of [...children]) {
      const childAt = [...at, child.name()];
      if (declared.some((d) => startsWith(d, childAt))) walk(child, childAt);
      else children.splice(children.indexOf(child), 1);
    }
    if (!declared.some((d) => d.length === at.length && startsWith(d, at))) cmd.action(refuse);
  };
  walk(node, []);
}
