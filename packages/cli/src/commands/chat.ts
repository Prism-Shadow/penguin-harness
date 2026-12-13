/**
 * `penguin chat` — interactive REPL over the server.
 *
 *   penguin chat [--project-id <id>] [--agent-id <id>] [--workspace <path>]
 *                [--model-id <id> --provider <group>] [--approve <mode>]
 *                [--thinking <level>] [--resume [sessionId]] [--verbose] [--server <url>]
 *
 * Thin CLI entry: registers the shared interactive options (`../chat/options.ts`), validates
 * flags, and launches the readline REPL (`../repl/chat-repl.ts`) over the UI-neutral
 * interactive session controller (`../interactive/`). Docs: /docs/cli § "penguin chat".
 */
import type { Command } from "commander";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";
import type { Messages } from "@prismshadow/penguin-server/cli";
import {
  addInteractiveOptions,
  validateInteractiveOptions,
  type RawInteractiveCliOptions,
} from "../chat/options.js";
import { runChatRepl } from "../repl/chat-repl.js";

export { decideSigint, type ChatState, type SigintAction } from "../repl/sigint.js";

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;

export function registerChatCommand(chat: Command, t: Messages): void {
  addInteractiveOptions(chat, t).action(async (opts: RawInteractiveCliOptions) => {
    const validated = validateInteractiveOptions(opts, t);
    if (!validated.ok) {
      const target = validated.stream === "stderr" ? process.stderr : process.stdout;
      target.write(`${validated.message}\n`);
      process.exitCode = validated.exitCode;
      return;
    }
    await runChatRepl(validated.options, t);
  });
}

/** `penguin chat`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.chat",
        key: "chat",
        summary: {
          en: "Open the interactive REPL",
          zh: "打开交互式 REPL",
        },
      },
    ],
  },
})
export class ChatCommand {
  @Bind("cli.chat") command!: CliCommandCode<Messages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerChatCommand(node(command), ctx.messages);
      },
    };
  }
}
