/**
 * How much an Agent reads from each command's `--help`, for the Harness Map: the site's build reads
 * `packages/docs/map/cli-help.json` and does not start the CLI.
 *
 * - Given the commands this build ships, those a plugin runs on the server included, the file has
 *   the characters each one's help prints in English at the width of a pipe. When a help text
 *   changes this fails; `pnpm --filter @prismshadow/penguin-cli test help-size -u` writes the file.
 */
import { Command } from "commander";
import { afterEach, expect, it, vi } from "vitest";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";
import { helpText } from "../../../plugins/computer-use/src/strings.js";
import {
  cancelCommand,
  listCommand,
  operationCommand,
  statusCommand,
} from "../../../plugins/multimodal-tools/src/cli.js";
import { OPERATIONS } from "../../../plugins/multimodal-tools/src/operations.js";
import toolsTable from "../../../plugins/multimodal-tools/ifaces.json" with { type: "json" };
import { cli } from "../src/index.js";

const SNAPSHOT = "../../docs/map/cli-help.json";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** The program `penguin` builds, taken as it prints its own help. */
async function shippedProgram(): Promise<Command> {
  let program: Command | undefined;
  vi.spyOn(Command.prototype, "outputHelp").mockImplementationOnce(function (this: Command) {
    program = this;
  });
  await cli([]);
  return program!;
}

/** `penguin tools …`, which the server runs and the CLI does not know. */
function toolsProgram(): Command {
  const program = new Command("penguin");
  const tools = program.command("tools");
  const unused = () => {
    throw new Error("a help text runs no tool");
  };
  const codes: Record<string, CliCommandCode> = {
    ...Object.fromEntries(OPERATIONS.map((name) => [name, operationCommand(unused, name)])),
    list: listCommand(unused),
    status: statusCommand(unused),
    cancel: cancelCommand(unused),
  };
  const entries =
    toolsTable.modules.MultimodalToolCommands.contributes["PluginCliCommandsProvider.commands"];
  for (const { key, summary } of entries) {
    const name = key.replace(/^tools\./, "");
    const node = tools.command(name).description(summary.en);
    codes[name]!.register(node as unknown as CliCommandProgram, {
      messages: { language: "en" },
      stdout: { write: unused },
      stderr: { write: unused },
      exit: unused,
    });
  }
  return program;
}

const characters = (text: string) => [...text].length;

/** The help of every command below `node` -> its characters, by the words typed after `penguin`. */
function* helpSizes(node: Command, above: readonly string[] = []): Generator<[string, number]> {
  for (const command of node.commands) {
    const words = [...above, command.name()];
    let text = "";
    command.configureOutput({ writeOut: (part) => (text += part), getOutHelpWidth: () => 80 });
    command.outputHelp();
    yield [words.join(" "), characters(text)];
    yield* helpSizes(command, words);
  }
}

it("the Harness Map has the size of every command's help", async () => {
  vi.stubEnv("PENGUIN_LANG", "en");
  const sizes = [
    ...helpSizes(await shippedProgram()),
    ...helpSizes(toolsProgram()),
    // It answers `--help` itself, as it does every other argument.
    ["computer", characters(helpText("en"))] as [string, number],
  ].sort(([a], [b]) => (a < b ? -1 : 1));
  await expect(`${JSON.stringify(Object.fromEntries(sizes), null, 2)}\n`).toMatchFileSnapshot(
    SNAPSHOT,
  );
});
