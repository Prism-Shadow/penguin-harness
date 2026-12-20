/**
 * MCP connect row: between mcp_connect_begin and mcp_connect_end the first run is
 * connecting the configured MCP Servers — without this row the pre-first-request wait
 * reads as a silent hang. One ActivityGroup of the event kind across all states (the activity
 * card, shared with the work group and the compaction row): connecting shows the server list
 * with a live tick; once settled the header leads with the discovered-tool count (failed
 * servers are named, but only named — reasons live in the server rows).
 * Expanding shows ONE ROW PER SERVER, hung off the banner's head as a work group's steps hang
 * off its header — status icon, tool count / per-server connect time — and expanding a row
 * shows that server's tool list, or the full failure detail for a server that could not
 * connect (non-fatal either way, matching core's warn-and-skip stance). A server that was not
 * contacted at all — the Agent's vault lacks a key it needs, or it needs an OAuth sign-in —
 * reads as waiting on the user rather than as a failed connection, with the keys in its detail:
 * its row's mark is the hourglass, and the header names it apart from the failed servers and
 * stays settled rather than failed — an Agent with such a server shows the row at the start of
 * every conversation, and a red mark there would be an alarm about nothing that went wrong.
 */
import { Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";
import { S, toldNode } from "@prismshadow/penguin-web/internal";

import type { ReactNode } from "react";

import { ActivityGroup } from "./body/activity-card";
import { ActivityRow, DurationText, RunMark } from "./body/transcript-parts";
import type {
  McpConnectItem,
  McpServerOutcome,
  McpToolSummary,
} from "@prismshadow/penguin-web/internal";

/**
 * Owner server of a prefixed tool name (`mcp__<server>__<tool>`), matched against the
 * known server list rather than split on "__": server names may themselves contain
 * underscores, so the longest matching prefix wins.
 */
function serverOf(toolName: string, servers: string[]): string | null {
  let best: string | null = null;
  for (const s of servers) {
    if (toolName.startsWith(`mcp__${s}__`) && (best === null || s.length > best.length)) best = s;
  }
  return best;
}

/**
 * One server's row: a disclosure row of the connection event, whose body is its tool list or
 * its failure detail; a server with nothing to show is the same line, held still. The row has
 * the server's name as its title and its counts after it.
 */
function ServerGroup({
  outcome,
  tools,
  persistKey,
}: {
  outcome: McpServerOutcome;
  tools: McpToolSummary[];
  persistKey?: string;
}) {
  const failed = outcome.status === "fatal" || (outcome.status as string) === "failed";
  // Skipped before any connection: waiting on a vault value or a sign-in, not broken.
  const skipped =
    outcome.errorCode === "mcp_needs_setup" || outcome.errorCode === "mcp_sign_in_required";
  // A failed server expands into its error; a connected one into its tools (when any).
  const expandable = failed ? outcome.error !== undefined : tools.length > 0;
  const meta = !failed
    ? S.chat.mcpToolsCount(outcome.tools ?? 0)
    : outcome.errorCode === "mcp_needs_setup"
      ? S.chat.mcpServerNeedsSetup
      : outcome.errorCode === "mcp_sign_in_required"
        ? S.chat.mcpServerSignIn
        : S.chat.mcpServerFailed;
  // A server that could not connect offers 「[报告问题]」 after its error; its report carries the
  // server's words masked — a stdio child can print its command line, a URL or an environment
  // value. One waiting on a vault value or a sign-in is a state, not a failure.
  const body = !expandable ? undefined : failed ? (
    <p className="font-mono text-xs break-all">
      {skipped || outcome.error === undefined
        ? outcome.error
        : toldNode(outcome.error, {
            what: "an MCP server could not be connected",
            ...(outcome.errorCode !== undefined ? { code: outcome.errorCode } : {}),
            detail: outcome.error,
            mask: { hosts: true },
          })}
    </p>
  ) : (
    <ul className="flex flex-col gap-1">
      {tools.map((tool) => (
        <li key={tool.name} className="flex min-w-0 items-baseline gap-2">
          <code className="shrink-0 font-mono text-xs text-foreground">{tool.name}</code>
          {tool.description !== undefined && (
            <Tooltip>
              <TooltipTrigger
                render={<span className="min-w-0 truncate text-xs" />}
              >
                {tool.description}
              </TooltipTrigger>
              <TooltipContent className="max-w-md">{tool.description}</TooltipContent>
            </Tooltip>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <ActivityRow
      mark={<RunMark state={skipped ? "waiting" : failed ? "failed" : "done"} />}
      title={outcome.server}
      titleClassName="font-mono"
      {...(failed && !skipped ? { status: "error" as const } : {})}
      description={meta}
      {...(persistKey !== undefined ? { persistKey } : {})}
      // The duration in the shared right-hand column, as the parent row's and every row's.
      {...(outcome.durationMs > 0
        ? { meta: <DurationText duration={{ live: false, ms: outcome.durationMs }} /> }
        : {})}
    >
      {body}
    </ActivityRow>
  );
}

/** Server names in the code face, the words between them in the line's own face. */
function namesInCode(names: readonly string[]): ReactNode {
  return names.map((name, i) => (
    <span key={name}>
      {i > 0 && S.chat.mcpConnectParts.nameSeparator}
      <code className="font-mono">{name}</code>
    </span>
  ));
}

/** `S.chat.mcpConnectResult` as a line: the same words, only the server names in the code face. */
function connectResult(toolCount: number, failed: readonly string[], waiting: readonly string[]) {
  const t = S.chat.mcpConnectParts;
  const parts: ReactNode[] = [];
  if (toolCount > 0 || (failed.length === 0 && waiting.length === 0)) parts.push(t.found(toolCount));
  if (failed.length > 0)
    parts.push(
      <>
        {t.failed}
        {namesInCode(failed)}
      </>,
    );
  if (waiting.length > 0)
    parts.push(
      <>
        {t.waiting}
        {namesInCode(waiting)}
      </>,
    );
  return parts.map((part, i) => (
    <span key={i}>
      {i > 0 && t.partSeparator}
      {part}
    </span>
  ));
}

export function McpConnectBanner({ item }: { item: McpConnectItem }) {
  if (item.running) {
    return (
      <ActivityGroup
        kind="event"
        state="running"
        title={S.chat.mcpConnectTitle}
        detail={namesInCode(item.servers)}
        detailTitle={S.chat.mcpServerList(item.servers)}
        {...(item.beginTsMs !== undefined ? { startMs: item.beginTsMs } : {})}
      />
    );
  }
  // A server waiting on the user is named in the detail, not counted as a failure.
  const failed = item.aborted || (item.failed?.length ?? 0) > 0;
  const detailTitle = item.aborted
    ? S.chat.mcpConnectAborted
    : S.chat.mcpConnectResult(item.toolCount ?? 0, item.failed ?? [], item.waiting ?? []);
  const detail = item.aborted
    ? S.chat.mcpConnectAborted
    : connectResult(item.toolCount ?? 0, item.failed ?? [], item.waiting ?? []);
  const results = item.results ?? [];
  const tools = item.tools ?? [];
  const serverNames = results.map((r) => r.server);
  return (
    <ActivityGroup
      kind="event"
      state={failed ? "failed" : "done"}
      title={S.chat.mcpConnectTitle}
      detail={detail}
      detailTitle={detailTitle}
      persistKey={`mcp-${item.id}`}
      {...(item.durationMs !== undefined ? { durationMs: item.durationMs } : {})}
      {...(results.length > 0
        ? {
            rows: results.map((outcome) => ({
              key: outcome.server,
              content: (
                <ServerGroup
                  outcome={outcome}
                  tools={tools.filter((t) => serverOf(t.name, serverNames) === outcome.server)}
                  persistKey={`mcp-${item.id}:${outcome.server}`}
                />
              ),
            })),
          }
        : {})}
    />
  );
}
