import { registerSizeCommand } from "./size.js";
import { Command, CommanderError } from "commander";
import { registerDocsCommand } from "./gen-docs/index.js";
import { registerBuildCommand, type GenIfacesHost } from "./gen-ifaces/index.js";
import { registerTestCommand } from "./test-cmd/index.js";
import { UsageError, type PenguinKitIo } from "./kit-context.js";

export type { GenIfacesHost } from "./gen-ifaces/index.js";
export type { PenguinKitIo } from "./kit-context.js";
export {
  findWorkspaceRoot,
  planTestRun,
  registerTestCommand,
  splitTestArgs,
  type PlannedTestStep,
} from "./test-cmd/index.js";

const DEFAULT_IO: PenguinKitIo = {
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
};

const USAGE_ERROR_CODES = new Set([
  "commander.unknownCommand",
  "commander.unknownOption",
  "commander.optionMissingArgument",
  "commander.missingArgument",
  "commander.excessArguments",
  "commander.invalidArgument",
]);

/** Build a fresh, isolated Commander program for one `penguin-kit` (alias: `pek`) invocation. */
export function createPenguinKitProgram(
  host: GenIfacesHost,
  io: PenguinKitIo = DEFAULT_IO,
): Command {
  const program = new Command();
  program
    .name("penguin-kit")
    .description("PenguinHarness plugin & harness toolchain (alias: pek)")
    .exitOverride()
    .showSuggestionAfterError(true)
    .configureOutput({
      writeOut: io.stdout,
      writeErr: io.stderr,
    });

  registerBuildCommand(program, host);
  registerSizeCommand(program, io);
  registerDocsCommand(program, io);
  registerTestCommand(program, io);
  return program;
}

/** Run `penguin-kit` against `argv` and return a POSIX exit code (`0`, `1`, or `2`). */
export function runPenguinKit(
  argv: readonly string[],
  host: GenIfacesHost,
  io: PenguinKitIo = DEFAULT_IO,
): number {
  const program = createPenguinKitProgram(host, io);
  if (argv.length === 0) {
    program.outputHelp();
    return 2;
  }
  try {
    program.parse([...argv], { from: "user" });
    return 0;
  } catch (err) {
    if (err instanceof CommanderError) {
      if (err.code === "commander.helpDisplayed" || err.code === "commander.version") {
        return 0;
      }
      if (err.code === "commander.help") {
        return err.exitCode === 0 ? 0 : 2;
      }
      return USAGE_ERROR_CODES.has(err.code) ? 2 : err.exitCode || 1;
    }
    if (err instanceof UsageError) {
      io.stderr(`error: ${err.message}\n`);
      return 2;
    }
    const exitCode =
      err instanceof Error && "exitCode" in err && typeof err.exitCode === "number"
        ? err.exitCode
        : 1;
    io.stderr(`${err instanceof Error ? err.message : String(err)}\n`);
    return exitCode;
  }
}
