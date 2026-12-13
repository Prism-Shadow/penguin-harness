/**
 * Task stats line: after each Task finishes, shows "this turn's usage" at the
 * **bottom-left** of the AI reply — input, output, output TPS, elapsed time, and cost (converted
 * in real time from the current Model's pricing, hidden if no pricing is configured); all five
 * share the same basis (this turn's usage), each expressed uniformly as icon + value (no text
 * labels); the reply timestamp and a copy button sit at the end (copies this turn's assistant
 * text, falling back to the stats themselves when there's no text), with the fork action to the
 * right of copy — forking asks for confirmation first (it duplicates the conversation into a new
 * Session up to this reply), while copy stays a plain immediate click. Below sm the row is slimmed
 * to fit the width: the TPS chip is dropped and cost/elapsed lose excess decimals (compact
 * formatter variants); desktop shows all five, formatted as always.
 * At ≥sm the whole line is invisible but takes up space by default, surfacing only on hovering
 * the reply or the line itself — matching the same convention, font size, and color as the user
 * message footer: the AI's footer sits bottom-left, the user's sits bottom-right, symmetric on
 * both sides. Below sm the line is always visible: phones have no hover (Tailwind v4 even gates
 * hover: variants behind `@media (hover: hover)`), so a hover-revealed footer would simply
 * never appear there.
 * Arrow direction reads as "where the tokens go": **up arrow = input** (sent up to the model),
 * **down arrow = output** (returned by the model).
 * This line only answers "how much did this turn cost", **it doesn't break down the cache
 * composition** — how much of the input hit cache is a debugging-level detail that belongs to the
 * Trace page's turn card (which shows cache hits and hit rate); the current **context usage** is
 * likewise not repeated here — it's expressed by the ring below the input box (see ContextGauge
 * in context-gauge), which also discloses what that context is made of.
 * This line sits right below this turn's AI reply and simultaneously **serves as that reply's
 * footer**: it provides the reply timestamp and copy button at the end, so the assistant message
 * itself doesn't render a separate one (otherwise two copy buttons would pop up in the same spot).
 */
import { useState, type ReactNode } from "react";
import type { TracePosition } from "@prismshadow/penguin-server/api";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  MessageFooter,
  CopyButton,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  ArrowDownToLineIcon,
  ArrowUpFromLineIcon,
  CircleDollarSignIcon,
  ClockIcon,
  GaugeIcon,
  GitBranchIcon,
} from "lucide-react";
import {
  S,
  formatMessageTime,
  formatMoney,
  formatTaskStats,
  formatTps,
  humanizeDuration,
  humanizeTokens,
  useLocale,
  useTheme,
} from "@prismshadow/penguin-web/internal";
import type { TaskStats } from "@prismshadow/penguin-web/internal";

import { ReadReply } from "./voice/voice-scope";

/**
 * One reading of the line: its mark and its value, named by its tooltip and to a screen reader;
 * `compactValue` below `sm`, and a `wideOnly` reading only from `sm` up.
 */
function Stat({
  icon,
  value,
  compactValue,
  label,
  wideOnly = false,
}: {
  icon: ReactNode;
  value: string;
  compactValue?: string;
  label: string;
  wideOnly?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            aria-label={label}
            className={cn(
              "shrink-0 items-center gap-1 tabular-nums [&_svg]:size-3.5 [&_svg]:shrink-0",
              wideOnly ? "hidden sm:inline-flex" : "inline-flex",
            )}
          />
        }
      >
        {icon}
        {compactValue !== undefined ? (
          <>
            <span className="sm:hidden">{compactValue}</span>
            <span className="hidden sm:inline">{value}</span>
          </>
        ) : (
          <span>{value}</span>
        )}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export interface ForkTarget {
  assistantText: string;
  atMs?: number;
  position?: TracePosition;
}

export function TaskStatsLine({
  stats,
  assistantText,
  readAloudText,
  cost,
  atMs,
  forkPosition,
  onFork,
}: {
  /** This turn's stats; `null` = no token_usage for this turn (reply was aborted) -> only the timestamp and copy are shown, no stat numbers drawn. */
  stats: TaskStats | null;
  /** This turn's assistant text (the copy target); falls back to the stats when empty. */
  assistantText?: string;
  readAloudText?: string;
  /** This turn's cost (USD); null = no pricing configured, cost isn't shown. */
  cost?: number | null;
  /** Timestamp of this turn's AI reply (this line is that reply's footer). */
  atMs?: number;
  forkPosition?: TracePosition;
  onFork?: (target: ForkTarget) => Promise<void>;
}) {
  const { currency } = useTheme();
  const { locale } = useLocale();
  const [forking, setForking] = useState(false);
  // Fork is gated behind an explicit confirmation (review request): duplicating a whole
  // conversation is a heavier action than the neighboring copy button suggests, so a stray
  // click must not silently create a Session. Plain copy stays unconfirmed.
  const [confirmingFork, setConfirmingFork] = useState(false);

  // This turn's usage (not a context snapshot): input = this Task's cached + uncached input.
  const b = stats?.tokensByBucket;
  const input = b ? b.cacheRead + b.cacheWrite : 0;

  // Computed at click time (CopyButton takes a getter): the reply text, or the formatted
  // stats line when there's no reply body.
  const copyText = () =>
    assistantText?.trim() || stats === null
      ? (assistantText ?? "")
      : formatTaskStats(stats, {
          stats: S.chat.statsLabel,
          input: S.chat.statInput,
          cached: S.chat.statCached,
          output: S.chat.statOutput,
          parenOpen: S.chat.statParenOpen,
          parenClose: S.chat.statParenClose,
        });

  // The reply's footer, as the kit's MessageFooter lays one out: its icon-only actions (copy,
  // read aloud, fork), then its metadata in the muted ink — when it was said, and what the turn
  // took. One line; below sm the least useful figure (TPS) goes and the rest compact, and the
  // figures scroll sideways rather than wrap over the next message.
  return (
    <MessageFooter className="-mt-2 gap-1 text-xs whitespace-nowrap text-muted-foreground">
      {readAloudText && <ReadReply text={readAloudText} />}
      <CopyButton value={copyText} aria-label={S.chat.copyReply} size="icon-xs" className="shrink-0" />
      {/* Fork follows copy; the press only opens the confirmation, the fork runs on Confirm. */}
      {onFork && assistantText?.trim() && (
        <>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={forking}
                  aria-label={S.chat.forkSession}
                  onClick={() => setConfirmingFork(true)}
                  className="shrink-0"
                />
              }
            >
              {forking ? <Spinner /> : <GitBranchIcon />}
            </TooltipTrigger>
            <TooltipContent>{S.chat.forkSession}</TooltipContent>
          </Tooltip>
          <AlertDialog open={confirmingFork} onOpenChange={setConfirmingFork}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{S.chat.forkSession}</AlertDialogTitle>
                <AlertDialogDescription>{S.chat.forkSessionConfirmBody}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
                <AlertDialogAction
                  disabled={forking}
                  onClick={() => {
                    setConfirmingFork(false);
                    setForking(true);
                    void onFork({
                      assistantText,
                      ...(atMs !== undefined ? { atMs } : {}),
                      ...(forkPosition !== undefined ? { position: forkPosition } : {}),
                    }).finally(() => setForking(false));
                  }}
                >
                  {S.chat.forkSessionConfirmAction}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
      {/* Wraps onto a second line where the footer is narrow, so the cost and the time stay in
          view: a sideways scroller here hid them with no sign it scrolled. */}
      <span className="ms-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 sm:gap-x-3">
        {atMs !== undefined && <span>{formatMessageTime(atMs, locale)}</span>}
        {stats && b && (
          <>
            <Stat
              icon={<ArrowUpFromLineIcon aria-hidden />}
              value={humanizeTokens(input)}
              label={S.chat.statInput}
            />
            <Stat
              icon={<ArrowDownToLineIcon aria-hidden />}
              value={humanizeTokens(b.output)}
              label={S.chat.statOutput}
            />
            <Stat
              icon={<GaugeIcon aria-hidden />}
              value={formatTps(stats.outputTps)}
              label={S.chat.statTps}
              wideOnly
            />
            {cost != null && (
              <Stat
                icon={<CircleDollarSignIcon aria-hidden />}
                value={formatMoney(cost, currency)}
                compactValue={formatMoney(cost, currency, { compact: true })}
                label={`${S.common.cost}（${currency}）`}
              />
            )}
            <Stat
              icon={<ClockIcon aria-hidden />}
              value={humanizeDuration(stats.elapsedDeltaMs)}
              compactValue={humanizeDuration(stats.elapsedDeltaMs, { compact: true })}
              label={S.chat.statElapsed}
            />
          </>
        )}
      </span>
    </MessageFooter>
  );
}
