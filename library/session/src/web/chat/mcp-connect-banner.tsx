/**
 * The wait for the Agent's MCP servers before the first request. Its line says how many tools came,
 * and names the servers that failed; it opens to one row a server, with its tools or its failure. A
 * server that was not asked, for a missing key or sign-in, waits for the person and is no failure:
 * an Agent with one shows it at the start of every conversation.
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
 * The server of `mcp__<server>__<tool>`: the longest known name that fits, as names may hold
 * underscores.
 */
function serverOf(toolName: string, servers: string[]): string | null {
  let best: string | null = null;
  for (const s of servers) {
    if (toolName.startsWith(`mcp__${s}__`) && (best === null || s.length > best.length)) best = s;
  }
  return best;
}

/** One server: its tools or its failure in its body; with neither, a line that stands still. */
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
  // The report masks the server's words: a child process can print its command line or an
  // environment value.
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
              <TooltipTrigger render={<span className="min-w-0 truncate text-xs" />}>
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
  if (toolCount > 0 || (failed.length === 0 && waiting.length === 0))
    parts.push(t.found(toolCount));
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
