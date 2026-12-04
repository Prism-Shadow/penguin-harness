/**
 * `penguin rsi` — start, inspect, and stop the local RSI stack (L3 server + L2 adapter).
 *
 *   penguin rsi up     [--driver codex|penguin] [--json] ...
 *   penguin rsi status [--json] ...
 *   penguin rsi down   [--json] ...
 */
import type { Command } from "commander";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";
import type { Messages } from "@prismshadow/penguin-server/cli";
import {
  realEffects,
  rsiDown,
  rsiStatus,
  rsiUp,
  type RsiUpOptions,
  type RsiUpResult,
  type RsiStatusResult,
  type RsiDownResult,
} from "./rsi-stack.js";

const node = (command: CliCommandProgram): Command => command as Command;

function parseDriver(raw: string | undefined): "codex" | "penguin" | undefined {
  if (raw === undefined) return undefined;
  if (raw === "codex" || raw === "penguin") return raw;
  process.stderr.write(`invalid --driver ${raw}; use codex or penguin\n`);
  process.exitCode = 1;
  return undefined;
}

function parsePort(raw: string | undefined, flag: string): number | undefined {
  if (raw === undefined) return undefined;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    process.stderr.write(`invalid ${flag} ${raw}\n`);
    process.exitCode = 1;
    return undefined;
  }
  return port;
}

function optionsFromFlags(flags: {
  driver?: string;
  project?: string;
  agent?: string;
  sourceId?: string;
  l3Port?: string;
  l2Port?: string;
  l3DataDir?: string;
  l2StateDir?: string;
  codexHome?: string;
  installHooks?: boolean;
  handoffFile?: string;
}): RsiUpOptions | null {
  const driver = parseDriver(flags.driver);
  if (flags.driver !== undefined && driver === undefined) return null;
  const l3Port = flags.l3Port !== undefined ? parsePort(flags.l3Port, "--l3-port") : undefined;
  if (flags.l3Port !== undefined && l3Port === undefined) return null;
  const l2Port = flags.l2Port !== undefined ? parsePort(flags.l2Port, "--l2-port") : undefined;
  if (flags.l2Port !== undefined && l2Port === undefined) return null;
  const installHooks = flags.installHooks;
  return {
    ...(driver !== undefined ? { driver } : {}),
    ...(flags.project !== undefined ? { projectId: flags.project } : {}),
    ...(flags.agent !== undefined ? { agentId: flags.agent } : {}),
    ...(flags.sourceId !== undefined ? { sourceId: flags.sourceId } : {}),
    ...(l3Port !== undefined ? { l3Port } : {}),
    ...(l2Port !== undefined ? { l2Port } : {}),
    ...(flags.l3DataDir !== undefined ? { l3DataDir: flags.l3DataDir } : {}),
    ...(flags.l2StateDir !== undefined ? { l2StateDir: flags.l2StateDir } : {}),
    ...(flags.codexHome !== undefined ? { codexHome: flags.codexHome } : {}),
    ...(installHooks !== undefined ? { installHooks } : {}),
    ...(flags.handoffFile !== undefined ? { handoffFile: flags.handoffFile } : {}),
  };
}

function printUpHuman(result: RsiUpResult): void {
  if (!result.ok) {
    process.stderr.write(`RSI stack did not come up: ${result.detail ?? "unknown error"}\n`);
    return;
  }
  process.stdout.write(`L3 ${result.l3_url} (${result.l3.status})\n`);
  process.stdout.write(`L2 ${result.l2_url} (${result.l2.status})\n`);
  process.stdout.write(
    `source ${result.source_id} · project ${result.project_id} · driver ${result.driver}\n`,
  );
  process.stdout.write(`handoff ${result.handoff_file}\n`);
  if (result.hooks) {
    process.stdout.write(`hooks ${result.hooks.status}`);
    if (result.hooks.detail) process.stdout.write(` (${result.hooks.detail})`);
    process.stdout.write("\n");
  }
  if (result.active_skills !== undefined) {
    process.stdout.write(`active skills ${result.active_skills}\n`);
  }
}

function printStatusHuman(result: RsiStatusResult): void {
  process.stdout.write(
    `L3 ${result.l3.healthy ? "up" : "down"}${result.l3.pid !== null ? ` pid ${result.l3.pid}` : ""}\n`,
  );
  process.stdout.write(
    `L2 ${result.l2.healthy ? "up" : "down"}${result.l2.pid !== null ? ` pid ${result.l2.pid}` : ""}\n`,
  );
  process.stdout.write(
    `handoff ${result.handoff.present ? (result.handoff.valid ? "valid" : "invalid") : "missing"}\n`,
  );
  if (result.active_skills !== undefined) {
    process.stdout.write(`active skills ${result.active_skills}\n`);
  }
  if (result.session_count !== undefined) {
    process.stdout.write(`sessions ${result.session_count}\n`);
  }
}

function printDownHuman(result: RsiDownResult): void {
  if (result.ok) {
    process.stdout.write("RSI stack stopped\n");
    return;
  }
  process.stderr.write(`RSI stack stop incomplete: ${result.detail ?? "unknown error"}\n`);
}

const sharedOpts = (cmd: Command): Command =>
  cmd
    .option("--driver <kind>", "Adapter driver (codex or penguin)", "codex")
    .option("--project <id>", "RSI project id", "default_project")
    .option("--agent <id>", "Bound agent id")
    .option("--source-id <id>", "Stable source id (default <driver>-local)")
    .option("--l3-port <port>", "L3 rsi-server port", "7373")
    .option("--l2-port <port>", "L2 rsi-adapter port", "7374")
    .option("--l3-data-dir <dir>", "L3 rsi-server data directory")
    .option("--l2-state-dir <dir>", "L2 rsi-adapter state directory")
    .option("--codex-home <dir>", "Codex CLI home directory")
    .option("--handoff-file <path>", "Workbench handoff JSON path");

export function registerRsiCommand(rsi: Command, _t: Messages): void {
  sharedOpts(
    rsi
      .command("up")
      .description("Start or attach to the local RSI stack (idempotent)")
      .option("--json", "Print machine-readable JSON", false)
      .option("--install-hooks", "Install Codex hooks when driver is codex")
      .option("--no-install-hooks", "Skip Codex hook installation"),
  ).action(
    async (flags: {
      json: boolean;
      driver: string;
      project: string;
      agent?: string;
      sourceId?: string;
      l3Port: string;
      l2Port: string;
      l3DataDir?: string;
      l2StateDir?: string;
      codexHome?: string;
      handoffFile?: string;
      installHooks?: boolean;
    }) => {
      const opts = optionsFromFlags(flags);
      if (opts === null) return;
      const result = await rsiUp(opts, realEffects);
      if (flags.json) {
        process.stdout.write(`${JSON.stringify(result)}\n`);
      } else {
        printUpHuman(result);
      }
      if (!result.ok) process.exitCode = 1;
    },
  );

  sharedOpts(
    rsi
      .command("status")
      .description("Report local RSI stack status")
      .option("--json", "Print JSON", false),
  ).action(
    async (flags: {
      json: boolean;
      driver: string;
      project: string;
      agent?: string;
      sourceId?: string;
      l3Port: string;
      l2Port: string;
      l3DataDir?: string;
      l2StateDir?: string;
      codexHome?: string;
      handoffFile?: string;
    }) => {
      const opts = optionsFromFlags(flags);
      if (opts === null) return;
      const result = await rsiStatus(opts, realEffects);
      if (flags.json) {
        process.stdout.write(`${JSON.stringify(result)}\n`);
      } else {
        printStatusHuman(result);
      }
    },
  );

  sharedOpts(
    rsi
      .command("down")
      .description("Stop local RSI adapter and server")
      .option("--json", "Print JSON", false),
  ).action(
    async (flags: {
      json: boolean;
      driver: string;
      project: string;
      agent?: string;
      sourceId?: string;
      l3Port: string;
      l2Port: string;
      l3DataDir?: string;
      l2StateDir?: string;
      codexHome?: string;
      handoffFile?: string;
    }) => {
      const opts = optionsFromFlags(flags);
      if (opts === null) return;
      const result = await rsiDown(opts, realEffects);
      if (flags.json) {
        process.stdout.write(`${JSON.stringify(result)}\n`);
      } else {
        printDownHuman(result);
      }
      if (!result.ok) process.exitCode = 1;
    },
  );
}

@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.rsi",
        key: "rsi",
        summary: {
          en: "Start, inspect, and stop the local RSI stack (L3 server and L2 adapter)",
          zh: "启动、查看并停止本地 RSI 栈（L3 服务与 L2 适配器）",
        },
      },
    ],
  },
})
export class RsiCommand {
  @Bind("cli.rsi") command!: CliCommandCode<Messages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerRsiCommand(node(command), ctx.messages);
      },
    };
  }
}
