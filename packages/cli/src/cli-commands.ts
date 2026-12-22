/**
 * The CLI's own commands, as contributions: one `@Component` per command, whose
 * `contributes["CliCommandsModule.commands"]` entry is the command's data half (its key and
 * one-line summary) and whose `@Bind(entry.id)` field is its code half. `CliCommandsModule`
 * owns the slot and collects them.
 *
 * The component classes themselves live next to the code they register — each command file
 * in `commands/` carries its own class, and the server package contributes its resource
 * commands the same way. `cli-commands.gen.ts` is the generated table of those classes: it
 * is produced from the source scan, so there is no central list to maintain by hand.
 *
 * This table is fixed by the build. The CLI bundle a push carries is the same code that
 * starts the server, so the CLI process and the server process see the same commands. A
 * plugin's commands are not here: a plugin the build ships adds them through its CLI module
 * (cli-modules.ts, its own slot and table), and a plugin installed on a server contributes
 * them to the server's tree, which lists and runs them (plugin-cli-commands.ts).
 *
 * The host reads the commands off the classes (core's `contributedCommands`), turns each key into
 * its command node, writes the summary as the node's description, then calls the bound register
 * with that node. A register never names its own path. No module tree boots for it: the CLI starts
 * once per command, and a tree first loads the schema checker and this package's interface table.
 * The tree is the build's check: test/command-trees.test.ts boots the same classes under
 * `CliCommandsModule` against the generated table and expects the same commands.
 */
import { Interface, Module, Provide } from "@prismshadow/penguin-core/plugin";
import type { ClassCtx, Slot } from "@prismshadow/penguin-core/plugin";
import { contributedCommands } from "@prismshadow/penguin-core/cli";
import type {
  CliCommandCode,
  CliCommandData,
  CliCommandSummary,
  ContributedCommand,
} from "@prismshadow/penguin-core/cli";
import type { CliMessages } from "./messages/index.js";
/**
 * The generated component table: the CLI's own command classes (by relative path) plus the
 * five resource commands contributed by the server package (through its `cli` subpath).
 */
import { cliCommandComponents } from "./cli-commands.gen.js";

/** One collected command: its data half and the code half its class bound. */
export type BuiltinCommand = ContributedCommand<CliMessages>;

/** The collector's face: the CLI's commands, in contribution order (the order help lists them in). */
@Interface()
export abstract class CliCommands {
  abstract list(): readonly BuiltinCommand[];
}

/** The slot `CliCommandsModule` owns: a command's key and summary, and the code half it binds. */
export interface CliCommandsSlots {
  commands: Slot<CliCommandData, CliCommandCode<CliMessages>>;
}

/**
 * Owns the `commands` slot; its contributors are the command classes of the generated table.
 * For the interface generator and the tests: a start asks {@link builtinCommands}.
 */
@Module()
export class CliCommandsModule {
  @Provide() cliCommands!: CliCommands;
  setup({ contributions }: ClassCtx) {
    // The kernel checked each entry against the slot's data type at boot, and resolved
    // every code half by its id.
    const commands: BuiltinCommand[] = (contributions.commands ?? []).map((c) => ({
      id: c.id,
      key: c.data.key as string,
      summary: c.data.summary as unknown as CliCommandSummary,
      code: c.code as CliCommandCode<CliMessages>,
    }));
    this.cliCommands = { list: () => commands };
  }
}

/** The CLI's own commands, in the order help lists them in. */
export function builtinCommands(): Promise<readonly BuiltinCommand[]> {
  return contributedCommands<CliMessages>(cliCommandComponents, "CliCommandsModule.commands");
}
