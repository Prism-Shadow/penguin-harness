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
import { useState } from "react";
import type { TracePosition } from "@prismshadow/penguin-server/api";
import { StatChip } from "@prismshadow/penguin-ui";
import { GitBranchIcon } from "@prismshadow/penguin-ui/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  CopyButton,
  InlineIconButton,
  Spinner,
} from "@prismshadow/penguin-ui/primitives";
import {
  S,
  STAT_ICONS,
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

  // ≥sm: invisible but **space-reserved** by default (sm:opacity-0, not hidden) — the user
  // footer's hover-reveal convention; because the space is always reserved, appearing never
  // pushes content below it down. Below sm the line is ALWAYS visible: hover doesn't exist on
  // touch screens (and Tailwind v4 scopes hover: variants to `@media (hover: hover)`), so the
  // hover gating made the stats unreachable on phones.
  // One line always (no flex-wrap): with the fixed h-5, wrapped chips used to paint over the
  // content below on phones. Below sm the row is slimmed to FIT rather than scroll: the TPS
  // chip (the least decision-relevant number here) is dropped, the cost/elapsed values lose
  // excess decimals, and the chip gap tightens one step — the en timestamp + priced row was
  // otherwise ~7px over a 390 viewport. The sideways scroll (hidden scrollbar) stays only as
  // the fallback for extreme values; at ≥sm everything fits and the scroll container is inert.
  // The copy button sits outside the scrollable span, so it stays pinned at the row's end
  // instead of scrolling out of reach.
  return (
    <div className="-mt-2 flex h-5 items-center justify-start gap-x-2 overflow-hidden whitespace-nowrap text-xs text-fg-subtle transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100 sm:gap-x-3 sm:opacity-0">
      <span className="no-scrollbar flex min-w-0 items-center gap-x-2 overflow-x-auto sm:gap-x-3">
        {/* Timestamp leads: it's this reply's identity (when it was said), the stat numbers are an
            annotation. When this turn has no token_usage (reply was aborted), only the timestamp
            and copy remain — nothing is fabricated for what wasn't measured. */}
        {atMs !== undefined && <span>{formatMessageTime(atMs, locale)}</span>}
        {stats && b && (
          <>
            <StatChip
              glyph={STAT_ICONS.input}
              value={humanizeTokens(input)}
              label={S.chat.statInput}
            />
            <StatChip
              glyph={STAT_ICONS.output}
              value={humanizeTokens(b.output)}
              label={S.chat.statOutput}
            />
            <StatChip
              glyph={STAT_ICONS.tps}
              value={formatTps(stats.outputTps)}
              label={S.chat.statTps}
              wideOnly
            />
            {cost != null && (
              <StatChip
                glyph={STAT_ICONS.cost}
                value={formatMoney(cost, currency)}
                compactValue={formatMoney(cost, currency, { compact: true })}
                label={`${S.common.cost}（${currency}）`}
              />
            )}
            <StatChip
              glyph={STAT_ICONS.elapsed}
              value={humanizeDuration(stats.elapsedDeltaMs)}
              compactValue={humanizeDuration(stats.elapsedDeltaMs, { compact: true })}
              label={S.chat.statElapsed}
            />
          </>
        )}
      </span>
      {/* Pinned at the row's end, outside the scrollable stats span. */}
      {readAloudText && <ReadReply text={readAloudText} />}
      <CopyButton text={copyText} label={S.chat.copyReply} size="sm" className="shrink-0" />
      {/* Fork sits to the RIGHT of copy (review request): copy is the frequent action and
          keeps its accustomed spot; the click only opens the confirmation below — the fork
          request fires on Confirm, never directly. */}
      {onFork && assistantText?.trim() && (
        <>
          <InlineIconButton
            disabled={forking}
            label={S.chat.forkSession}
            onClick={() => setConfirmingFork(true)}
            className="shrink-0"
          >
            {forking ? <Spinner size="sm" label={S.common.loading} /> : <GitBranchIcon />}
          </InlineIconButton>
          <AlertDialog open={confirmingFork} onClose={() => setConfirmingFork(false)}>
            <AlertDialogContent title={S.chat.forkSession} tone="primary">
              <AlertDialogBody>
                <p className="text-sm text-fg-muted">{S.chat.forkSessionConfirmBody}</p>
              </AlertDialogBody>
              <AlertDialogFooter>
                <AlertDialogCancel onClick={() => setConfirmingFork(false)} disabled={forking}>
                  {S.common.cancel}
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    setConfirmingFork(false);
                    setForking(true);
                    void onFork({
                      assistantText,
                      ...(atMs !== undefined ? { atMs } : {}),
                      ...(forkPosition !== undefined ? { position: forkPosition } : {}),
                    }).finally(() => setForking(false));
                  }}
                  disabled={forking}
                >
                  {S.chat.forkSessionConfirmAction}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}
