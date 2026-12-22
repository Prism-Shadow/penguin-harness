/**
 * Compaction row: **a work group**, the same group as the run's 运行中 / 运行完毕 and drawn by
 * the same component (step-group.tsx) — one head, one body, one expand policy. What the two
 * differ in is the title words and the rows a compaction adds after its steps.
 *
 * **The title names the mode and doubles as the status**, the run group's idiom (运行中 →
 * 运行完毕): a `summarize` row reads 压缩中 / "Compacting" while it runs and 压缩完毕 /
 * "Compacted" once it settles; a `discard` row 清空中 → 清空完毕 ("Clearing" → "Cleared") — it
 * drops the old context rather than compacting it, and calling that "compaction" was the
 * confusing part (per maintainer request). The step count follows the title exactly as the run
 * group's does (the tool calls the compaction started, omitted at zero), then the duration. The
 * duration is the compaction's begin-to-end wall time rather than the run group's union of step
 * activity: writing the summary is no step, and it is most of what a compaction spends.
 *
 * The body holds the compaction's steps directly, one tree level under the head, each the
 * transcript's own row exactly as in the run group: the thinking the compaction request did
 * (present only once any arrived; a model that does not think leaves no empty row), then the
 * tool calls it made — the hand-off files it read and wrote, a refused call as a failed tool row.
 * After them comes the compaction's own row: "Result", the summary the request writes, in the
 * thinking row's anatomy and streaming while it is written. The result row arrives only after
 * the thinking finishes — its first summary token is what settles the thinking — so a running
 * group never shows a result row beside a thought still being written (compactionResultVisible
 * decides).
 *
 * The expand policy is the run group's: open while the compaction runs, so its rows are on
 * screen with their labels and ticking times while their contents stay closed (the display mode
 * decides, as for any work group); folded once it settles; forced open while one of its calls
 * waits on an approval; the reader's toggles kept. The one difference is when it counts as
 * running: from `compaction_begin` to `compaction_end`, with no gap between steps to bridge.
 *
 * The header's chevron is there from the moment a summarize compaction starts, so the reader
 * can reopen it to watch the request work, or read the outcome afterwards. A `discard`
 * compaction produces no text at all and stays chevron-less, as does a failed one: a
 * compaction that did not complete wrote no adopted summary, and the reducer discards its
 * half-written drafts and its calls (see stream-model's compaction_end handling), so there is
 * nothing left to show; a failed row keeps the bare mode word as its title and its reason as
 * the detail line, the one thing a title cannot say.
 *
 * A compaction that completes without a full summary opens the next context with a hand-over
 * instead: the hand-off note, or a model switch's Trace hand-over. Its group is where that
 * hand-over shows, as a "Hand-off note" row in the result's place (see
 * CompactionHandoverSection), under the same 压缩完毕 head with the degraded mark. A switch whose
 * current model could not be reached ran no compaction at all; its group is made from the
 * hand-over alone, so it settles without a wall time.
 *
 * Doesn't show Tokens: the row only needs to state whether compaction happened and whether it
 * succeeded. Compaction's cost lands in different places depending on when it occurs — compaction
 * that happens **mid-turn** counts toward that turn's stats line and cost; compaction **after a
 * turn ends** and manual compaction both go into the Session total (the Trace page lists
 * compaction turns separately); see the task-stats module comments.
 */
import {
  Markdown,
  TraceIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { CircleCheckIcon } from "lucide-react";
import { toldReport } from "@prismshadow/penguin-ui";

import {
  S,
  compactionDegraded,
  compactionResultVisible,
  compactionSummaryText,
} from "@prismshadow/penguin-web/internal";
import type { ChatItem, CompactionItem, ThinkingItem } from "@prismshadow/penguin-web/internal";
import { compactionDegradedText } from "./compaction-degraded-hint";
import { CompactionHandoverSection } from "./compaction-handover";
import type { StreamRenderContext } from "./message-stream";
import { SessionStepGroup, type StepGroupHead } from "./step-group";
import { SessionThinking } from "./thinking-block";
import { SessionToolCall } from "./tool-call-card";
import type { ActivityGroupRow } from "./body/activity-card";
import { ActivityRow, DurationText, ReportAction, RunMark } from "./body/transcript-parts";

/**
 * The compaction's steps as the run group's items: its thinking as one thinking item (keyed by
 * the compaction's own id, which none of its calls carries), then its tool calls as they are.
 */
function compactionSteps(item: CompactionItem): ChatItem[] {
  const steps: ChatItem[] = [];
  if (item.thinkingText?.trim()) {
    const thinking: ThinkingItem = {
      kind: "thinking",
      id: item.id,
      thinking: item.thinkingText,
      streaming: item.thinkingStreaming === true,
      ...(item.thinkingStartedAtMs !== undefined ? { startedAtMs: item.thinkingStartedAtMs } : {}),
      ...(item.thinkingDurationMs !== undefined ? { durationMs: item.thinkingDurationMs } : {}),
    };
    steps.push(thinking);
  }
  steps.push(...(item.work ?? []));
  return steps;
}

/** One of the compaction's steps, drawn as the transcript draws it. */
function compactionStep(item: ChatItem, ctx: StreamRenderContext) {
  if (item.kind === "thinking") return <SessionThinking item={item} />;
  if (item.kind === "tool_call") return <SessionToolCall item={item} ctx={ctx} />;
  return null;
}

/** The rows after the steps: the hand-over in the result's place, or the result itself. */
function compactionOutcomeRows(item: CompactionItem): ActivityGroupRow[] {
  // A hand-over stands in the result's place: a row that has one completed without a full
  // summary, so it never shows a result row too.
  if (item.handover !== undefined) {
    return [
      {
        key: "handover",
        summary: { kind: "event", label: S.chat.compactionHandover, state: "done" },
        content: <CompactionHandoverSection item={item} handover={item.handover} />,
      },
    ];
  }
  // A settled row with no summary text (a discard, an old Trace's) has no result to open.
  const summary = compactionSummaryText(item);
  if (!compactionResultVisible(item) || (summary === "" && !item.running)) return [];
  const state = item.running ? "running" : "done";
  return [
    {
      key: "result",
      summary: { kind: "event", label: S.chat.compactionResult, state },
      active: item.running,
      content: (
        <ActivityRow
          mark={
            <RunMark state={state} label={item.running ? S.chat.workRunning : S.chat.workDone} />
          }
          title={S.chat.compactionResult}
          {...(item.running ? { status: "running" as const } : {})}
          // Its time in the shared right-hand column, aligned with every row's.
          meta={
            <DurationText
              duration={
                item.running
                  ? {
                      live: true,
                      ...(item.summaryStartedAtMs !== undefined
                        ? { sinceMs: item.summaryStartedAtMs }
                        : {}),
                    }
                  : item.summaryDurationMs !== undefined
                    ? { live: false, ms: item.summaryDurationMs }
                    : undefined
              }
            />
          }
        >
          <Markdown size="sm" streaming={item.running} className="text-muted-foreground">
            {summary}
          </Markdown>
        </ActivityRow>
      ),
    },
  ];
}

/** The compaction's head: the title as status, its state, its wall time and, settled, its marks. */
function compactionHead(item: CompactionItem): StepGroupHead {
  // The title says both what runs and that it is running (压缩中 / "Compacting"), as the run
  // group's does; the raw `summarize`/`discard` wire value never shows.
  if (item.running) {
    return {
      kind: "event",
      state: "running",
      title: S.chat.compactionRunning(item.mode),
      ...(item.beginTsMs !== undefined ? { startMs: item.beginTsMs } : {}),
    };
  }
  const ok = item.status === "completed";
  // A completion without a full summary is still a completion: the head keeps the neutral done
  // mark every compaction row has (a check in the warning ink would say done and not done at
  // once; the hand-over row in the body says what stood in for the summary), and the mark's
  // tooltip and accessible name say why first — the cause in the retry
  // line's words, with the HTTP status, and the error's own words, or that a switch asked the model
  // it left for nothing — then what was done, and, short of room, what to correct.
  const degradedHint = compactionDegraded(item) ? compactionDegradedText(item) : undefined;
  return {
    kind: "event",
    state: ok ? "done" : "failed",
    // Success says everything through the title (压缩完毕 / "Compacted"), the icon and the
    // wall time; a failure keeps the bare mode word and needs a line, because its reason is
    // the part a title cannot carry.
    title: ok ? S.chat.compactionDone(item.mode) : S.chat.compactionTitle(item.mode),
    ...(ok ? {} : { detail: S.chat.compactionFailed(item.status ?? "failed", item.errorMessage) }),
    ...(degradedHint !== undefined
      ? {
          // The mark is the only place that says why, so a theme without status marks keeps it.
          attention: true,
          mark: (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    role="img"
                    aria-label={degradedHint}
                    className="flex shrink-0 items-center"
                  />
                }
              >
                <TraceIcon>
                  <CircleCheckIcon />
                </TraceIcon>
              </TooltipTrigger>
              <TooltipContent className="max-w-sm whitespace-pre-line">
                {degradedHint}
              </TooltipContent>
            </Tooltip>
          ),
        }
      : {}),
    ...(item.durationMs !== undefined ? { durationMs: item.durationMs } : {}),
    ...(!ok && item.status !== "aborted"
      ? { actions: <ReportAction report={compactionFailureReport(item)} /> }
      : {}),
  };
}

export function CompactionBanner({
  item,
  ctx,
}: {
  item: CompactionItem;
  ctx: StreamRenderContext;
}) {
  const originPrefix = ctx.origin.length > 0 ? `${ctx.origin.join("/")}:` : "";
  return (
    <SessionStepGroup
      head={compactionHead(item)}
      steps={compactionSteps(item)}
      ctx={ctx}
      renderStep={(step) => compactionStep(step, ctx)}
      after={compactionOutcomeRows(item)}
      persistKey={`${originPrefix}compaction-${item.id}`}
      // The chevron is stable for the whole life of a summarize compaction: present from the
      // start (before the first token arrives the body is simply empty, as a thinking block's
      // is) rather than appearing mid-stream and shifting the row.
      expandable={item.running && item.mode === "summarize"}
    />
  );
}

/**
 * What a failed compaction's report holds: what happened, the error's code and its own words
 * (the provider's, or the server's). A stop the person made (`aborted`) is not a failure and
 * offers none.
 */
function compactionFailureReport(item: CompactionItem) {
  return toldReport({
    what:
      item.status === "fatal"
        ? "a compaction could not open the next context, and the run ended"
        : "a compaction was given up",
    ...(item.errorCode !== undefined ? { code: item.errorCode } : {}),
    facts: [
      ["Mode", item.mode],
      ["Status", item.status ?? "failed"],
    ],
    detail: item.errorMessage ?? null,
  });
}
