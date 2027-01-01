/**
 * `penguin cost` — token/cost aggregates from GET /api/projects/:p/usage.
 *
 *   penguin cost [--days <n>] [--from <d> --to <d>] [--by date|agent|model|session]
 *                [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]
 *
 * Default prints the summary card (today / last 7 days / total — the endpoint computes
 * them unconditionally). `--days n` delegates the trailing n server days via `days`; `--from/--to`
 * (a pair) pin an explicit range. `--by` maps to the endpoint's groupBy and prints the
 * grouped table instead of the card. `--agent-id` filters; there is no default agent
 * here — costs are a project view unless narrowed explicitly.
 * Docs: /docs/cli § "penguin cost".
 */
import type { Command } from "commander";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type {
  CliCommandCode,
  CliCommandMessages,
  CliCommandProgram,
} from "@prismshadow/penguin-core/cli";

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;

import type { UsageResponse } from "../observability.js";
import { humanizeTokens } from "./table.js";
import { formatUsd, renderTable } from "@prismshadow/penguin-library-cli/table";
import { resolveProjectId, ServerClient } from "@prismshadow/penguin-library-cli/client";
import { resolveConnection } from "@prismshadow/penguin-library-cli/connection";
import type { ClientMessages } from "@prismshadow/penguin-library-cli/messages";
import type { CostText } from "./cost.messages.js";

/**
 * The message bundle the cost command reads: its own group plus the parts of the host's table
 * it reaches — the connection client's group, the host's locale, the descriptions of the
 * options every server-backed command shares, and the error prefix. The host's full table
 * (`@prismshadow/penguin-server/cli`'s `Messages`) satisfies this structurally, so the command
 * names no more of it than it uses.
 */
export type CostMessages = CostText &
  ClientMessages &
  CliCommandMessages & {
    common: {
      projectId: string;
      agentId: string;
      json: string;
      server: string;
    };
    error(message: string): string;
  };

const GROUP_BYS = ["date", "agent", "model", "session"] as const;
type GroupBy = (typeof GROUP_BYS)[number];

function formatCost(cost: number | null, hasUncosted: boolean, t: CostMessages): string {
  if (cost === null) return t.cost.noPricing();
  const value = formatUsd(cost);
  return hasUncosted ? `${value}+` : value;
}

export function registerCostCommand(cost: Command, t: CostMessages): void {
  cost
    .option("--days <n>", t.cost.days)
    .option("--from <date>", t.cost.from)
    .option("--to <date>", t.cost.to)
    .option("--by <dimension>", t.cost.by)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.agentId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (opts) => {
      if ((opts.from === undefined) !== (opts.to === undefined)) {
        process.stderr.write(`${t.error(t.cost.rangeIncomplete())}\n`);
        process.exitCode = 1;
        return;
      }
      const from = opts.from as string | undefined;
      const to = opts.to as string | undefined;
      let days: number | undefined;
      if (opts.days !== undefined) {
        if (from !== undefined || to !== undefined) {
          process.stderr.write(`${t.error(t.cost.rangeConflict())}\n`);
          process.exitCode = 1;
          return;
        }
        const parsed = Number(opts.days);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          process.stderr.write(`${t.error(t.cost.daysInvalid(String(opts.days)))}\n`);
          process.exitCode = 1;
          return;
        }
        days = parsed;
      }
      let groupBy: GroupBy | undefined;
      if (opts.by !== undefined) {
        if (!(GROUP_BYS as readonly string[]).includes(String(opts.by))) {
          process.stderr.write(`${t.error(t.cost.byInvalid(String(opts.by)))}\n`);
          process.exitCode = 1;
          return;
        }
        groupBy = opts.by as GroupBy;
      }

      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const params = new URLSearchParams();
      if (groupBy !== undefined) params.set("groupBy", groupBy);
      if (days !== undefined) params.set("days", String(days));
      if (from !== undefined) params.set("from", from);
      if (to !== undefined) params.set("to", to);
      if (opts.agentId !== undefined) params.set("agentId", String(opts.agentId));
      const qs = params.size > 0 ? `?${params.toString()}` : "";
      const usage = await client.request<UsageResponse>(
        "GET",
        `/api/projects/${encodeURIComponent(projectId)}/usage${qs}`,
      );

      if (days !== undefined && (usage.from === undefined || usage.to === undefined)) {
        process.stderr.write(`${t.error(t.cost.daysUnsupported())}\n`);
        process.exitCode = 1;
        return;
      }

      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(usage)}\n`);
        return;
      }
      const out = process.stdout;
      const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const tz = usage.serverTimeZone;
      const crossZone = tz !== undefined && tz !== localTz;
      const zoneNote =
        tz !== undefined &&
        usage.from !== undefined &&
        usage.to !== undefined &&
        (days !== undefined || crossZone)
          ? `${t.cost.timeZoneRange(tz, usage.from, usage.to)}\n`
          : crossZone
            ? `${t.cost.timeZone(tz)}\n`
            : "";
      if (groupBy === undefined) {
        // The summary card: today / last7d ignore days/from/to; total applies them when given.
        const line = (label: string, b: UsageResponse["summary"]["today"]): string[] => [
          label,
          humanizeTokens(b.total),
          String(b.requests),
          formatCost(b.cost, b.hasUncosted, t),
        ];
        out.write(
          renderTable(
            ["", t.cost.colTokens(), t.cost.colRequests(), t.cost.colCost()],
            [
              line(t.cost.today(), usage.summary.today),
              line(t.cost.last7d(), usage.summary.last7d),
              line(t.cost.total(), usage.summary.total),
            ],
          ),
        );
        out.write(zoneNote);
        return;
      }
      if (usage.groups.length === 0) {
        out.write(`${t.cost.empty()}\n`);
        out.write(zoneNote);
        return;
      }
      out.write(
        renderTable(
          [t.cost.colGroup(groupBy), t.cost.colTokens(), t.cost.colRequests(), t.cost.colCost()],
          usage.groups.map((g) => [
            g.provider !== undefined ? `${g.key} (${g.provider})` : g.key,
            humanizeTokens(g.total),
            String(g.requests),
            formatCost(g.cost, g.hasUncosted, t),
          ]),
        ),
      );
      out.write(zoneNote);
    });
}

/**
 * `penguin cost`, as a contribution to the CLI's `CliCommandsModule.commands` from this
 * package (the server resource API's client); the CLI's boot collects it.
 */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.cost",
        key: "cost",
        summary: {
          en: "Show token usage and cost (summary card by default; --by prints a grouped table)",
          zh: "查看 Token 用量与成本（缺省打印汇总卡片；--by 打印分组表格）",
        },
      },
    ],
  },
})
export class CostCommand {
  @Bind("cli.cost") command!: CliCommandCode<CostMessages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerCostCommand(node(command), ctx.messages);
      },
    };
  }
}
