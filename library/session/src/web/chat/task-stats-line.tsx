/**
 * Task stats line: after each Task finishes, shows "this turn's usage" at the
 * **bottom-left** of the AI reply — input, output, output TPS, elapsed time, and cost (converted
 * in real time from the current Model's pricing, hidden if no pricing is configured); all five
 * share the same basis (this turn's usage), each expressed uniformly as icon + value (no text
 * labels); the reply timestamp and a copy button sit at the end (copies this turn's assistant
 * text, falling back to the stats themselves when there's no text), with the fork action to the
 * right of copy — forking asks for confirmation first (it duplicates the conversation into a new
 * Session up to this reply), while copy stays a plain immediate click. The line never wraps: it
 * is a size container, and as it narrows the readings leave in order of use (the TPS first, then
 * the cost, then the token counts, last the time it took); whatever left is one press away
 * behind the "…" at the line's end, which lists all five by name. The timestamp gives way after
 * them. Below sm elapsed also loses excess decimals (the compact duration variant; cost already
 * carries at most three decimals at every width).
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
  Popover,
  PopoverContent,
  PopoverTrigger,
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
  EllipsisIcon,
  GaugeIcon,
  GitBranchIcon,
} from "lucide-react";
import {
  S,
  Truncated,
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
 * `compactValue` below `sm`. `from` is the footer width from which the reading has room.
 */
// A reading that loses its room closes its width (and the row's gap after it) as it fades out,
// so the readings after it glide over instead of jumping when it leaves; it fades back in where
// it lands as the footer widens, not when its conversation is opened (DESIGN.md §Motion,
// `motion-fit` with the width on a spatial spring). While the sidebar folds, the fold closes the
// width with its own edge: two motions at once would take what follows past its place and back.
// A reading that comes then waits until what follows has glided off its place.
const FIT =
  "min-w-0 overflow-clip [interpolate-size:allow-keywords] starting:opacity-0 in-data-arriving:transition-none [transition:opacity_var(--duration-spring-effects-fast)_var(--ease-spring-effects-fast),width_var(--duration-spring-spatial-default)_var(--ease-spring-spatial-default),margin_var(--duration-spring-spatial-default)_var(--ease-spring-spatial-default),display_var(--duration-spring-spatial-default)_allow-discrete] in-data-page-folding:[transition-property:opacity,display] in-data-page-folding:[transition-behavior:allow-discrete]";
const FROM = {
  "2xs": `inline-flex ${FIT} @2xs/reply-footer:in-data-page-folding:[transition-delay:var(--duration-spring-effects-fast),0s] @max-2xs/reply-footer:hidden @max-2xs/reply-footer:w-0 @max-2xs/reply-footer:-me-2 @max-2xs/reply-footer:opacity-0 sm:@max-2xs/reply-footer:-me-3`,
  sm: `inline-flex ${FIT} @sm/reply-footer:in-data-page-folding:[transition-delay:var(--duration-spring-effects-fast),0s] @max-sm/reply-footer:hidden @max-sm/reply-footer:w-0 @max-sm/reply-footer:-me-2 @max-sm/reply-footer:opacity-0 sm:@max-sm/reply-footer:-me-3`,
  lg: `inline-flex ${FIT} @lg/reply-footer:in-data-page-folding:[transition-delay:var(--duration-spring-effects-fast),0s] @max-lg/reply-footer:hidden @max-lg/reply-footer:w-0 @max-lg/reply-footer:-me-2 @max-lg/reply-footer:opacity-0 sm:@max-lg/reply-footer:-me-3`,
  xl: `inline-flex ${FIT} @xl/reply-footer:in-data-page-folding:[transition-delay:var(--duration-spring-effects-fast),0s] @max-xl/reply-footer:hidden @max-xl/reply-footer:w-0 @max-xl/reply-footer:-me-2 @max-xl/reply-footer:opacity-0 sm:@max-xl/reply-footer:-me-3`,
} as const;

function Stat({
  icon,
  value,
  compactValue,
  label,
  from,
}: {
  icon: ReactNode;
  value: string;
  compactValue?: string;
  label: string;
  from: keyof typeof FROM;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            aria-label={label}
            className={cn(
              "shrink-0 items-center gap-1 tabular-nums [&_svg]:size-3.5 [&_svg]:shrink-0",
              FROM[from],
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
  const [forkDialogMounted, setForkDialogMounted] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreContentMounted, setMoreContentMounted] = useState(false);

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

  // Every reading by name, for the "…" popover: what a narrow footer dropped is still one press away.
  const readings: [label: string, value: string][] =
    stats && b
      ? [
          [S.chat.statInput, humanizeTokens(input)],
          [S.chat.statOutput, humanizeTokens(b.output)],
          [S.chat.statTps, formatTps(stats.outputTps)],
          ...(cost != null
            ? [[S.common.costIn(currency), formatMoney(cost, currency)] as [string, string]]
            : []),
          [S.chat.statElapsed, humanizeDuration(stats.elapsedDeltaMs)],
        ]
      : [];

  // The reply's footer, as the kit's MessageFooter lays one out: its icon-only actions (copy,
  // read aloud, fork) starting at the reply's own text edge, then its metadata in the muted ink —
  // when it was said, and what the turn took. One line at every width (see the file's note).
  return (
    <MessageFooter className="@container/reply-footer -mt-2 gap-1 px-0 text-xs whitespace-nowrap text-muted-foreground [:is([role=alert],[data-retry-phase])+*_&]:mt-2">
      {/* Pulled back by the buttons' own inset, so the first glyph stands on the text edge. */}
      <span className="-ms-1.5 flex shrink-0 items-center gap-1">
        {readAloudText && <ReadReply text={readAloudText} />}
        <CopyButton
          value={copyText}
          aria-label={S.chat.copyReply}
          size="icon-xs"
          className="shrink-0"
        />
      </span>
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
                  onClick={() => {
                    setForkDialogMounted(true);
                    setConfirmingFork(true);
                  }}
                  className="shrink-0"
                />
              }
            >
              {forking ? <Spinner /> : <GitBranchIcon />}
            </TooltipTrigger>
            <TooltipContent>{S.chat.forkSession}</TooltipContent>
          </Tooltip>
          {forkDialogMounted && (
            <AlertDialog
              open={confirmingFork}
              onOpenChange={setConfirmingFork}
              onOpenChangeComplete={(open) => {
                if (!open) setForkDialogMounted(false);
              }}
            >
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
          )}
        </>
      )}
      <span className="ms-1 flex min-w-0 items-center gap-x-2 sm:gap-x-3">
        {atMs !== undefined && <Truncated text={formatMessageTime(atMs, locale)} />}
        {stats && b && (
          <>
            <Stat
              icon={<ArrowUpFromLineIcon aria-hidden />}
              value={humanizeTokens(input)}
              label={S.chat.statInput}
              from="sm"
            />
            <Stat
              icon={<ArrowDownToLineIcon aria-hidden />}
              value={humanizeTokens(b.output)}
              label={S.chat.statOutput}
              from="sm"
            />
            <Stat
              icon={<GaugeIcon aria-hidden />}
              value={formatTps(stats.outputTps)}
              label={S.chat.statTps}
              from="xl"
            />
            {cost != null && (
              <Stat
                icon={<CircleDollarSignIcon aria-hidden />}
                value={formatMoney(cost, currency)}
                label={S.common.costIn(currency)}
                from="lg"
              />
            )}
            <Stat
              icon={<ClockIcon aria-hidden />}
              value={humanizeDuration(stats.elapsedDeltaMs)}
              compactValue={humanizeDuration(stats.elapsedDeltaMs, { compact: true })}
              label={S.chat.statElapsed}
              from="2xs"
            />
          </>
        )}
      </span>
      {readings.length > 0 && (
        // At the row's end; hidden once every reading already fits in the footer.
        <span className="flex shrink-0 motion-fit @xl/reply-footer:hidden @xl/reply-footer:opacity-0">
          <Popover
            open={moreOpen}
            onOpenChange={(next) => {
              if (next) setMoreContentMounted(true);
              setMoreOpen(next);
            }}
            onOpenChangeComplete={(next) => {
              if (!next) setMoreContentMounted(false);
            }}
          >
            <Tooltip>
              <TooltipTrigger
                render={
                  <PopoverTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={S.chat.statsMore}
                        className="shrink-0"
                      />
                    }
                  />
                }
              >
                <EllipsisIcon />
              </TooltipTrigger>
              <TooltipContent>{S.chat.statsMore}</TooltipContent>
            </Tooltip>
            {moreContentMounted && (
              <PopoverContent align="start" className="w-auto min-w-44 p-3 text-xs">
                <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1.5">
                  {readings.map(([label, value]) => (
                    <div key={label} className="col-span-2 grid grid-cols-subgrid">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="text-end tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </PopoverContent>
            )}
          </Popover>
        </span>
      )}
    </MessageFooter>
  );
}
