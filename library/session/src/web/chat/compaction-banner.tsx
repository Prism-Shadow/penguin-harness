/**
 * A compaction, drawn as the run's work group is (step-group.tsx). Its title names the mode and
 * says the state: "Compacting" and "Compacted", or for `discard` "Clearing" and "Cleared", as that
 * drops the old context. Its time is from begin to end: writing the summary is no step, and most of
 * it.
 * Its steps are its thinking and its calls; then comes its result, the summary as it is written, or
 * the hand-over that stood in for one. A `discard` and one that failed have no text to open. Its
 * tokens are not told here: the turn's line and the Session's total have them.
 */
import {
  Markdown,
  TraceIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { CircleCheckIcon } from "lucide-react";

import {
  toldReport,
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

/** Its thinking as one item, with the compaction's own id, then its calls. */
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
  // One without a full summary is still done. The mark's hint says why there is none, what was done
  // instead, and what to correct.
  const degradedHint = compactionDegraded(item) ? compactionDegradedText(item) : undefined;
  return {
    kind: "event",
    state: ok ? "done" : "failed",
    // A failure needs a line: the reason is what the title can't say.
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
      // From the start on, so that the row doesn't shift as the first words come.
      expandable={item.running && item.mode === "summarize"}
    />
  );
}

/** What failed, with the error's code and words. A stop of the person's is no failure. */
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
