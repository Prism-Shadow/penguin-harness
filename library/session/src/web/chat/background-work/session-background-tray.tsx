/**
 * The conversation's background subagents on the composer's top edge, drawn by the shared UI
 * package's `BackgroundTray`: this puts background-work.ts's rows into words, opens a subagent in
 * the agents panel, and stops one or all of them.
 */
import { useEffect, useState } from "react";
import { BackgroundTray, ConfirmModal } from "@prismshadow/penguin-ui";
import type { BackgroundTaskLine, BackgroundTaskRow } from "@prismshadow/penguin-ui";
import {
  S,
  Truncated,
  abortSubagent,
  hasPendingWithinOrigin,
  toastApiError,
  toolDisplayName,
  useProject,
  useSessions,
  useTheme,
} from "@prismshadow/penguin-web/internal";
import type { StreamModel, ToolCallItem } from "@prismshadow/penguin-web/internal";
import type { SubagentRuntimeInfo } from "@prismshadow/penguin-server/api";

import { resolveAgentLabel } from "../agent-topology";
import type { StreamRenderContext } from "../message-stream";
import { toolHeaderDetails } from "../tool-call-card";
import { backgroundWork } from "./background-work";
import type { BackgroundChild } from "./background-work";
import { useSettledWaits } from "./use-settled-waits";
import { workTime } from "./work-time";

/** Conversations whose tray stands unfolded, until the page is reloaded. */
const unfolded = new Set<string>();

/** How long a stop that was accepted may take before Stop can be pressed again. */
const STOP_GRACE_MS = 5_000;

/** The step in the words its call came with; a file tool names its file, never the whole path. */
function stepWords(step: ToolCallItem | null, toolAliases: boolean): string {
  if (step === null) return "";
  const { description, path } = toolHeaderDetails(step.name, step.argumentsText);
  if (description) return description;
  const tool = toolDisplayName(step.name, toolAliases);
  return path ? `${tool} ${path.full.split(/[\\/]/).pop()}` : tool;
}

export function SessionBackgroundTray({
  sessionId,
  model,
  subagents,
  ctx,
}: {
  sessionId: string;
  /** The transcript on the page, its older windows included. */
  model: StreamModel;
  subagents: readonly SubagentRuntimeInfo[];
  ctx: StreamRenderContext;
}) {
  const { agents } = useProject();
  const { sessions } = useSessions();
  const { toolAliases } = useTheme();
  const [open, setOpen] = useState(() => unfolded.has(sessionId));
  const [stopping, setStopping] = useState<ReadonlySet<string>>(() => new Set());
  const [asking, setAsking] = useState(false);
  const children = useSettledWaits(backgroundWork(model, subagents, Date.now()));

  const live = children.filter((c) => c.state === "running" || c.state === "queued");
  const nothingLeft = live.length === 0;
  useEffect(() => {
    if (nothingLeft) setAsking(false);
  }, [nothingLeft]);
  if (nothingLeft) return null;

  const release = (id: string) =>
    setStopping((cur) => new Set([...cur].filter((other) => other !== id)));
  const stop = (ids: readonly string[]) => {
    setStopping((cur) => new Set([...cur, ...ids]));
    void Promise.allSettled(
      ids.map(async (id) => {
        try {
          await abortSubagent(sessionId, id);
          setTimeout(() => release(id), STOP_GRACE_MS);
        } catch (error) {
          release(id);
          throw error;
        }
      }),
    ).then((results) => {
      const failed = results.find((r) => r.status === "rejected");
      if (failed) toastApiError(failed.reason);
    });
  };

  const titleOf = (child: BackgroundChild) =>
    child.description ?? resolveAgentLabel(child, agents, sessions) ?? S.chat.subagent;
  const asksPerson = (child: BackgroundChild) =>
    hasPendingWithinOrigin(ctx.pendingApprovals.keys(), child.origin);

  const rows = children.map((child): BackgroundTaskRow => {
    const ended = child.durationMs !== undefined;
    const state = !ended && asksPerson(child) ? "waiting" : child.state;
    const words = S.chat.backgroundTray.state[state];
    return {
      id: child.sessionId,
      state,
      stateLabel: words,
      title: <Truncated text={titleOf(child)} />,
      detail: state === "running" ? stepWords(child.step, toolAliases) : words,
      ...(child.sinceMs !== undefined ? { sinceMs: child.sinceMs } : {}),
      ...(child.pausedMs !== undefined ? { pausedMs: child.pausedMs } : {}),
      ...(ended ? { durationMs: child.durationMs } : { onStop: () => stop([child.sessionId]) }),
      stopLabel: S.chat.stop,
      stopping: stopping.has(child.sessionId),
      onOpen: () => ctx.onOpenSubagent?.(child.sessionId, child.origin.slice(0, -1)),
    };
  });

  const summary = (): BackgroundTaskLine => {
    const working = live.filter((c) => c.state === "running" && !asksPerson(c));
    const state = live.some(asksPerson) ? "waiting" : working.length > 0 ? "running" : "queued";
    const words = S.chat.backgroundTray;
    const waiting = working.length > 0 ? live.length - working.length : 0;
    const titles = [...new Set((working.length > 0 ? working : live).map(titleOf))];
    const known = children.flatMap((c) => (c.model ? [c.model] : []));
    return {
      state,
      stateLabel: words.state[state],
      title: words.count(live.length),
      detail:
        state === "waiting" ? (
          words.state.waiting
        ) : (
          <>
            {waiting > 0 && <span className="mr-2">{words.waiting(waiting)}</span>}
            {words.titles(titles)}
          </>
        ),
      ...(known.length > 0 ? workTime(model, known, Date.now()) : {}),
      onStop: () => setAsking(true),
      stopLabel: words.stopAll,
      stopping: live.every((c) => stopping.has(c.sessionId)),
    };
  };
  const toggle = () => {
    if (open) unfolded.delete(sessionId);
    else unfolded.add(sessionId);
    setOpen(!open);
  };

  return (
    <>
      <BackgroundTray
        label={S.chat.backgroundTray.label}
        rows={rows}
        {...(rows.length > 1 ? { summary: { ...summary(), open, onToggle: toggle } } : {})}
      />
      <ConfirmModal
        open={asking}
        title={S.chat.backgroundTray.stopAllTitle(live.length)}
        confirmLabel={S.chat.backgroundTray.stopAll}
        cancelLabel={S.common.cancel}
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          stop(live.map((c) => c.sessionId));
        }}
      >
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {S.chat.backgroundTray.stopAllBody}
        </p>
      </ConfirmModal>
    </>
  );
}
