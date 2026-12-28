/**
 * `penguin chat`, `penguin tui`, and `penguin cli` — interactive sessions over the server.
 *
 *   penguin chat [--tui] [--project-id <id>] [--agent-id <id>] [--workspace <path>]
 *                [--model-id <id> --provider <group>] [--approve <mode>]
 *                [--thinking <level>] [--resume [sessionId]] [--verbose] [--server <url>]
 *   penguin tui  [same options]
 *   penguin cli  [same options]
 *
 * Thin CLI entry: registers the shared interactive options (`../chat/options.ts`), validates
 * flags, and launches either the readline REPL (`../repl/chat-repl.ts`) or the lazy-loaded TUI
 * (`@prismshadow/penguin-tui`) over the UI-neutral interactive session controller
 * (`@prismshadow/penguin-cli-runtime/interactive/*`).
 * Docs: /docs/cli § "penguin chat".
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
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { runChatRepl } from "../repl/chat-repl.js";

export { decideSigint, type ChatState, type SigintAction } from "../repl/sigint.js";

/** Raw options parsed by Commander for `penguin chat` (shared interactive flags plus `--tui`). */
export interface RawChatCliOptions extends RawInteractiveCliOptions {
  tui?: boolean;
}

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;

function tuiOptionDescription(t: Messages): string {
  return t.language === "zh"
    ? "打开交互式 TUI 而非 REPL"
    : "Open the interactive TUI instead of the REPL";
}

function tuiRequiresTtyMessage(t: Messages): string {
  return t.language === "zh"
    ? "TUI 需要交互式终端（标准输入和标准输出均需为 TTY）。"
    : "TUI requires an interactive terminal (stdin and stdout must be TTYs).";
}

function tuiNeedsCapableTerminalMessage(t: Messages): string {
  return t.language === "zh"
    ? "TERM=dumb 的终端无法显示 TUI，请改用 `penguin chat`。"
    : "The TUI can't run on a terminal with TERM=dumb. Use `penguin chat` instead.";
}

function isInteractiveTty(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

function validateOrReport(
  opts: RawInteractiveCliOptions,
  t: Messages,
): InteractiveLaunchOptions | undefined {
  const validated = validateInteractiveOptions(opts, t);
  if (!validated.ok) {
    const target = validated.stream === "stderr" ? process.stderr : process.stdout;
    target.write(`${validated.message}\n`);
    process.exitCode = validated.exitCode;
    return undefined;
  }
  return validated.options;
}

/** Why the TUI can't draw here, or null. Asked before anything reaches the server or the screen. */
function tuiRefusal(t: Messages): string | null {
  if (!isInteractiveTty()) return tuiRequiresTtyMessage(t);
  // A terminal that says it is dumb prints control sequences as text.
  if (process.env.TERM === "dumb") return tuiNeedsCapableTerminalMessage(t);
  return null;
}

async function launchTui(options: InteractiveLaunchOptions, t: Messages): Promise<void> {
  const refusal = tuiRefusal(t);
  if (refusal !== null) {
    process.stderr.write(`${t.error(refusal)}\n`);
    process.exitCode = 1;
    return;
  }
  const { runTui } = await import("@prismshadow/penguin-tui");
  await runTui(options, t);
}

export function registerChatCommand(chat: Command, t: Messages): void {
  addInteractiveOptions(chat, t)
    .option("--tui", tuiOptionDescription(t))
    .action(async (opts: RawChatCliOptions) => {
      const options = validateOrReport(opts, t);
      if (!options) return;
      if (opts.tui === true) {
        await launchTui(options, t);
        return;
      }
      await runChatRepl(options, t);
    });
}

export function registerTuiCommand(tui: Command, t: Messages): void {
  addInteractiveOptions(tui.alias("cli"), t).action(async (opts: RawInteractiveCliOptions) => {
    const options = validateOrReport(opts, t);
    if (!options) return;
    await launchTui(options, t);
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

/** `penguin tui` (aliased as `penguin cli`). */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.tui",
        key: "tui",
        summary: {
          en: "Open the interactive TUI",
          zh: "打开交互式 TUI",
        },
      },
    ],
  },
})
export class TuiCommand {
  @Bind("cli.tui") command!: CliCommandCode<Messages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerTuiCommand(node(command), ctx.messages);
      },
    };
  }
}
