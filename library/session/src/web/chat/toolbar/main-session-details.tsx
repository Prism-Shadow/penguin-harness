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
  CopyButton,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Popover,
  PopoverContent,
  PopoverTrigger,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import {
  S,
  Truncated,
  formatDateTime,
  formatMessageTime,
  formatMoney,
  humanizeTokens,
  nameOnMachine,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import { ModelName, modelLabel, sameModelRef } from "@prismshadow/penguin-web/internal-hub";

import { FigureRoom, LiveNumber } from "../live-number";
import { Presence } from "../presence";
import { useFlag, type Flag } from "../flag-store";
import { SessionStatsList } from "../session-stats";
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
        render={<span className={`flex shrink-0 items-center gap-1 tabular-nums ${className}`} />}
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

/** A labelled fact in the card: one row of its definition list. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DescriptionListItem>
      <DescriptionListTerm>{label}</DescriptionListTerm>
      <DescriptionListDetails>{children}</DescriptionListDetails>
    </DescriptionListItem>
  );
}

/** A thing with a name and an id: the name, then the id muted in the code face (alone when there is no other name). */
function Named({ name, id }: { name: string | null; id: string }) {
  if (name === null || name === id) return <span className="font-mono">{id}</span>;
  return (
    <>
      {name}
      <span className="ms-1.5 font-mono text-muted-foreground">{id}</span>
    </>
  );
}

/** When the conversation was created, in the words its messages use ("12月14日 21:21"); the year is the hint's. */
function CreatedAt({ iso }: { iso: string }) {
  const { locale } = useLocale();
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return <>{iso}</>;
  const sameYear = new Date(ms).getFullYear() === new Date().getFullYear();
  const said = formatMessageTime(ms, locale);
  return (
    <time dateTime={iso}>
      {sameYear
        ? said
        : new Date(ms).toLocaleString(locale === "en" ? "en-US" : "zh-CN", {
            year: "numeric",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}
    </time>
  );
}

const countTokens = (n: number) => humanizeTokens(Math.round(n));

/** Room in `ch` for every figure with as many digits and the same unit: `20k` has that of `19.9k`. */
export function tokensRoom(n: number): number {
  const text = countTokens(n);
  const digits = parseInt(text, 10).toString().length;
  return n < 1000 ? digits : digits + (text.endsWith("k") ? 2.3 : 2.8);
}

/** Renders alone as it opens and closes: its button and its card are the page's, and unchanged. */
function DetailsPopover({ flag, children }: { flag: Flag; children: ReactNode }) {
  return (
    <Popover open={useFlag(flag)} onOpenChange={(open) => flag.set(open)}>
      {children}
    </Popover>
  );
}

export function renderMainSessionDetails(scope: MainChatView) {
  const {
    currency,
    infoOpen,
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
    models,
    historyRead,
  } = scope;
  if (!selected) return null;
  // The Model row names the model the way the composer chip and the picker do (its catalog
  // display name); a model the catalog no longer lists shows its id alone, never the provider.
  const modelRow = models?.models.find((m) =>
    sameModelRef(m, { provider: selected.provider, modelId: selected.modelId }),
  );
  const modelName = modelRow ? modelLabel(modelRow) : null;
  const tokensNumber = (
    <LiveNumber value={hs.tokens} format={countTokens} counting={hs.counting} scope={hs.scope} />
  );
  const money = (usd: number) => formatMoney(usd, currency);
  const costNumber =
    hs.costUsd != null ? (
      <LiveNumber value={hs.costUsd} format={money} counting={hs.counting} scope={hs.scope} />
    ) : null;
  return (
    <DetailsPopover flag={infoOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            // Not drawn before the history is first read: the figures would say 0, and the
            // outline's button comes in beside them with it.
            data-reading={!historyRead || undefined}
            // Narrow, a square that clips the chips fading out over the info icon to its icon's box.
            className="relative shrink-0 px-1.5 text-muted-foreground data-reading:invisible aria-expanded:bg-accent @max-[36rem]/session-toolbar:overflow-clip @max-[36rem]/session-toolbar:[overflow-clip-margin:content-box]"
          />
        }
      >
        {/* Wide: the chip row. When there's no cost (the Model has no pricing configured) the
            cost chip is left out rather than showing a "—" that reads as zero or broken. The
            row and the info icon swap by the toolbar's width: the one leaving is lifted out of
            the row and fades out over the one coming in (`motion-fit`), so the first chip's
            icon and the info icon cross-fade in one cell. While the sidebar folds, the one leaving
            is carried from where it stood, so the one coming in waits until it has faded. */}
        <span className="flex items-center gap-3 whitespace-nowrap px-0.5 text-xs motion-fit @min-[36rem]/session-toolbar:in-data-page-folding:[transition-delay:var(--duration-spring-effects-fast),0s] @max-[36rem]/session-toolbar:absolute @max-[36rem]/session-toolbar:start-1 @max-[36rem]/session-toolbar:hidden @max-[36rem]/session-toolbar:opacity-0">
          {/* A chip that arrives on its own (background work starting, the cost, which is read
              after the history) fades in where it sits, and fades out when it goes. Those two
              stand first: the row grows towards the title, so nothing beside them moves. */}
          {/* Only while the conversation still owns background work (processes past their
              yield window, background subagents mid-round): their count, in the neutral
              stat tone; the tooltip names it in words. */}
          <Presence inline show={backgroundCount > 0} height={false} className="flex">
            <StatChip
              icon={ActivityIcon}
              value={backgroundCount}
              label={S.chat.backgroundTasks(backgroundCount)}
            />
          </Presence>
          <Presence inline show={hs.costText != null} height={false} className="flex">
            <StatChip
              icon={CircleDollarSignIcon}
              value={
                <>
                  {/* `$0.123` and `$99.99`; a longer one grows towards the title. */}
                  <FigureRoom ch={Math.max(6, money(hs.costUsd ?? 0).length) - 0.5}>
                    {costNumber}
                  </FigureRoom>
                  {hs.costUncosted ? " *" : ""}
                </>
              }
              label={S.common.costIn(currency)}
            />
          </Presence>
          {/* The token and cost figures count to each new value during a run (LiveNumber), on
              tabular digits. The room of each is as wide at rest as in a run, so none jumps when
              one starts or ends, and what stands right of a figure never moves. */}
          <StatChip
            icon={DatabaseIcon}
            value={<FigureRoom ch={tokensRoom(hs.tokens)}>{tokensNumber}</FigureRoom>}
            label={S.chat.statTokens}
          />
          <StatChip icon={ClockIcon} value={hs.elapsedInBar} label={S.chat.statElapsed} />
        </span>
        {/* Narrow: the info icon alone (the chips would crowd the title out). */}
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="flex motion-fit @max-[36rem]/session-toolbar:in-data-page-folding:[transition-delay:var(--duration-spring-effects-fast),0s] @min-[36rem]/session-toolbar:absolute @min-[36rem]/session-toolbar:start-2 @min-[36rem]/session-toolbar:hidden @min-[36rem]/session-toolbar:opacity-0" />
            }
          >
            <InfoIcon aria-hidden />
          </TooltipTrigger>
          <TooltipContent>{S.chat.infoPanel}</TooltipContent>
        </Tooltip>
        {/* What the button opens, after the figures (or alone, when only the icon shows). */}
        <span className="sr-only"> {S.chat.infoPanel}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)] gap-3 text-sm">
        {/* One definition list: every fact is a row, its label in the first column. A name
            comes first, in the UI face; the id the API speaks follows it, muted, in the code
            face, and is dropped when the name would only repeat it. */}
        <DescriptionList size="sm">
          {/* Agent, above the Model: a conversation belongs to an Agent first. */}
          <Fact label={S.chat.agent}>
            <Named name={sessionAgentName} id={selected.agentId} />
          </Fact>
          <Fact label={S.chat.model}>
            <ModelName
              provider={selected.provider}
              modelId={selected.modelId}
              name={modelName ?? selected.modelId}
            >
              <Named name={modelName} id={selected.modelId} />
            </ModelName>
          </Fact>
          <Fact label={S.chat.sessionIdLabel}>
            {/* The copy button hangs in the line: negative margins keep the row a line high. */}
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="min-w-0 font-mono break-all">{selected.sessionId}</span>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <CopyButton
                      value={selected.sessionId}
                      aria-label={S.chat.copySessionId}
                      size="icon-xs"
                      className="-my-2 shrink-0"
                    />
                  }
                />
                <TooltipContent>{S.chat.copySessionId}</TooltipContent>
              </Tooltip>
            </span>
          </Fact>
          <Fact label={S.chat.workspace}>
            {/* The machine too: a path names a directory only together with its filesystem. */}
            <span className="font-mono break-all">
              {nameOnMachine(selected.workspace, machineNameOf(selected.sessionId))}
            </span>
          </Fact>
          <Fact label={S.common.created}>
            <CreatedAt iso={selected.createdAt} />
          </Fact>
          <SessionStatsList
            tokens={tokensNumber}
            usage={usageBuckets}
            cost={
              hs.costText != null
                ? { text: costNumber, uncosted: hs.costUncosted, parts: usageCostParts }
                : null
            }
            currency={currency}
            elapsed={hs.elapsedNode}
            elapsedSplit={hs.elapsedSplit}
          />
        </DescriptionList>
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
                  {/* An exited row says so in words at its end; a running one only here. */}
                  <StatusIcon
                    status={p.running ? "running" : "stopped"}
                    {...(p.running ? { "aria-label": S.chat.statusRunning } : {})}
                    className="size-3.5"
                  />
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
                        infoOpen.set(false);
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
    </DetailsPopover>
  );
}
