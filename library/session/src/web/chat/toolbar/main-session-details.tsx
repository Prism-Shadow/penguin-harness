/**
 * The chat toolbar's details entry: the live statistics are the trigger of a kit Popover that
 * holds the details card — the Agent, the Model, the Session id, the Workspace, when it was
 * created, the totals, and the background processes the conversation started.
 *
 * Wide bars show the stat chips (Token / cost / elapsed, plus the background-work count while
 * any is alive), each named by its own tooltip; a narrow bar collapses the whole entry to the
 * info icon. No breakdown rides on a chip: the breakdowns sit behind the "?"s in the card.
 */
import type { ComponentType, ReactNode, SVGProps } from "react";
import {
  ActivityIcon,
  CircleDollarSignIcon,
  ClockIcon,
  DatabaseIcon,
  InfoIcon,
} from "lucide-react";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  StatusDot,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import {
  S,
  Truncated,
  formatDateTime,
  nameOnMachine,
  providerInfo,
} from "@prismshadow/penguin-web/internal";

import { SessionStatsList } from "../session-stats";
import { SessionIdRow } from "../session/main-chat-helpers";
import type { MainChatView } from "../body/main-chat-view";

/** One reading in the trigger's chip row: its icon and value, named by its tooltip. */
function StatChip({
  icon: Icon,
  value,
  label,
  className = "",
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  value: ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className={`flex shrink-0 items-center gap-1 tabular-nums ${className}`} />
        }
      >
        <Icon aria-hidden className="size-3.5 shrink-0" />
        {/* The figure as shown, then what it counts for a screen reader: the button's name
            starts with the words on it (label in name). */}
        <span>{value}</span>
        <span className="sr-only"> {label} </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A labelled fact in the card: the muted label over its value. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

export function renderMainSessionDetails(scope: MainChatView) {
  const {
    currency,
    infoOpen,
    setInfoOpen,
    processes,
    procBusy,
    setProcToKill,
    usageCostParts,
    selected,
    machineNameOf,
    onRemoveProcess,
    exitedIds,
    onClearExitedProcesses,
    hs,
    usageBuckets,
    sessionAgentName,
    backgroundCount,
  } = scope;
  if (!selected) return null;
  return (
    <Popover open={infoOpen} onOpenChange={setInfoOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 px-1.5 text-muted-foreground aria-expanded:bg-accent"
          />
        }
      >
        {/* Wide: the chip row. When there's no cost (the Model has no pricing configured) the
            cost chip is left out rather than showing a "—" that reads as zero or broken. */}
        <span className="hidden items-center gap-3 whitespace-nowrap px-0.5 text-xs @xl/session-toolbar:flex">
          <StatChip
            icon={DatabaseIcon}
            value={hs.tokensText}
            label={`${S.chat.statTokens}（Token）`}
          />
          {hs.costText != null && (
            <StatChip
              icon={CircleDollarSignIcon}
              value={`${hs.costText}${hs.costUncosted ? " *" : ""}`}
              label={`${S.common.cost}（${currency}）`}
            />
          )}
          <StatChip icon={ClockIcon} value={hs.elapsedNode} label={S.chat.statElapsed} />
          {/* Only while the conversation still owns background work (processes past their
              yield window, background subagents mid-round): their count, in the live-status
              tone the session row's mark wears; the tooltip names it in words. */}
          {backgroundCount > 0 && (
            <StatChip
              icon={ActivityIcon}
              value={backgroundCount}
              label={S.chat.backgroundTasks(backgroundCount)}
              className="text-success"
            />
          )}
        </span>
        {/* Narrow: the info icon alone (the chips would crowd the title out). */}
        <Tooltip>
          <TooltipTrigger render={<span className="flex @xl/session-toolbar:hidden" />}>
            <InfoIcon aria-hidden />
          </TooltipTrigger>
          <TooltipContent>{S.chat.infoPanel}</TooltipContent>
        </Tooltip>
        {/* What the button opens, after the figures (or alone, when only the icon shows). */}
        <span className="sr-only"> {S.chat.infoPanel}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-1.5rem)] gap-3 text-sm">
        {/* Agent, above the Model: a conversation belongs to an Agent first. The id the API
            speaks, then the display name, dropped when it would only repeat the id. */}
        <Fact label={S.chat.agent}>
          <p className="truncate text-xs">
            <span className="font-mono">{selected.agentId}</span>
            {sessionAgentName !== null && (
              <span className="ml-1.5 text-muted-foreground">{sessionAgentName}</span>
            )}
          </p>
        </Fact>
        <Fact label={S.chat.model}>
          {/* Paired display: upstream model_id + provider name. */}
          <p className="truncate text-xs">
            <span className="font-mono">{selected.modelId}</span>
            <span className="ml-1.5 text-muted-foreground">
              {providerInfo(selected.provider)?.label ?? selected.provider}
            </span>
          </p>
        </Fact>
        <SessionIdRow sessionId={selected.sessionId} />
        <Fact label={S.chat.workspace}>
          {/* The machine too: a path names a directory only together with its filesystem. */}
          <p className="break-all font-mono text-xs leading-5">
            {nameOnMachine(selected.workspace, machineNameOf(selected.sessionId))}
          </p>
        </Fact>
        <Fact label={S.common.created}>
          <p className="text-xs">{formatDateTime(selected.createdAt)}</p>
        </Fact>
        <Fact label={S.chat.sessionStats}>
          <SessionStatsList
            tokens={hs.tokensText}
            usage={usageBuckets}
            cost={
              hs.costText != null
                ? { text: hs.costText, uncosted: hs.costUncosted, parts: usageCostParts }
                : null
            }
            currency={currency}
            elapsed={hs.elapsedNode}
            elapsedSplit={hs.elapsedSplit}
          />
        </Fact>
        {/* Background processes the conversation started (a dev server on localhost:3000):
            live rows carry Stop — the kill signals the whole process group; exited rows keep
            their "exited" word and carry Remove, which drops the entry and its captured output
            (#312); the heading's action removes every exited row at once. Hidden while none. */}
        {processes.length > 0 && (
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">{S.chat.processList}</p>
              {exitedIds.length > 0 && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={procBusy !== null}
                        onClick={() => void onClearExitedProcesses()}
                        className="text-muted-foreground"
                      />
                    }
                  >
                    {S.chat.processClearExited}
                  </TooltipTrigger>
                  <TooltipContent>{S.chat.processClearExitedHint}</TooltipContent>
                </Tooltip>
              )}
            </div>
            <ul className="mt-1 space-y-1.5">
              {processes.map((p) => (
                <li key={p.processId} className="flex items-center gap-2">
                  <StatusDot status={p.running ? "running" : "stopped"} />
                  <span className="min-w-0 flex-1">
                    <Truncated text={p.cmd} className="font-mono text-xs" codeTooltip />
                    <span className="block truncate text-xs text-muted-foreground">
                      {formatDateTime(p.startedAt)}
                      {p.pid !== null && ` · pid ${p.pid}`}
                      {/* Detected service URL, running rows only: an exited process serves
                          nothing. Scheme dropped at this size; the tooltip and link carry it. */}
                      {p.running && p.serviceUrl !== undefined && (
                        <>
                          {" · "}
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <a
                                  href={p.serviceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="underline decoration-border underline-offset-2 transition-colors hover:text-foreground hover:decoration-muted-foreground"
                                />
                              }
                            >
                              {p.serviceUrl.replace(/^https?:\/\//i, "")}
                            </TooltipTrigger>
                            <TooltipContent>{p.serviceUrl}</TooltipContent>
                          </Tooltip>
                        </>
                      )}
                    </span>
                  </span>
                  {p.running ? (
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={procBusy !== null}
                      // The confirmation replaces the card: a portaled card would otherwise
                      // stay over the dialog it opened.
                      onClick={() => {
                        setInfoOpen(false);
                        setProcToKill(p);
                      }}
                      className="shrink-0 hover:text-destructive"
                    >
                      {procBusy?.includes(p.processId) ? S.common.loading : S.chat.processStop}
                    </Button>
                  ) : (
                    <>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {S.chat.processExited}
                      </span>
                      {/* The row is the only handle on that process's captured output: no
                          confirm for a one-click tidy-up, but the tooltip says what leaves. */}
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              variant="outline"
                              size="xs"
                              disabled={procBusy !== null}
                              onClick={() => void onRemoveProcess(p.processId)}
                              className="shrink-0 hover:text-destructive"
                            />
                          }
                        >
                          {procBusy?.includes(p.processId)
                            ? S.common.loading
                            : S.chat.processRemove}
                        </TooltipTrigger>
                        <TooltipContent>{S.chat.processRemoveHint}</TooltipContent>
                      </Tooltip>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
