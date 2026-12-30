/**
 * A stretch of background work in the transcript (background-stretch.ts) as the one line the UI
 * package draws (`ActivityStretch`): its words, whether a step of it is being worked on, and the
 * jump targets of the messages folded into it.
 */
import { useContext, type ReactNode } from "react";
import { ActivityStretch } from "@prismshadow/penguin-ui";
import { FindRevealContext, S, useActivityAppearance } from "@prismshadow/penguin-web/internal";

import { foldsAway, stretchSteps, type Segment } from "./background-stretch";
import type { StreamRenderContext } from "./message-stream";
import { stepActive, stepSummary } from "./step-group";

export function SessionStretch({
  segs,
  ctx,
  isLast,
  children,
}: {
  segs: readonly Segment[];
  ctx: StreamRenderContext;
  /** Nothing follows it: while the Task runs, its next step lands here. */
  isLast: boolean;
  children: ReactNode;
}) {
  const reveal = useContext(FindRevealContext);
  const toolAliases = useActivityAppearance()?.toolAliases ?? false;
  const steps = segs.flatMap((seg) => (seg.type === "group" ? seg.items : []));
  const working = steps.findLast((item) => stepActive(item, ctx));
  const active = working !== undefined || (isLast && ctx.taskRunning);
  // Between two steps of a running Task the last one stands, as in a work group's own head.
  const latest = segs.at(-1);
  const current = working ?? (latest?.type === "group" ? latest.items.at(-1) : undefined);
  const now = current && stepSummary(current, ctx, toolAliases);
  const { finished, stopped, started } = stretchSteps(segs);
  return (
    <ActivityStretch
      folded={foldsAway(segs)}
      title={S.chat.backgroundStretch(finished, stopped, started)}
      active={active}
      detail={now && (now.description ?? [now.label, now.path?.short].filter(Boolean).join(" "))}
      reveal={reveal}
      marks={
        ctx.origin.length === 0 &&
        segs.map(
          (seg) =>
            seg.type === "single" &&
            seg.item.kind === "user_text" && (
              <div key={seg.item.id} data-outline-anchor={seg.item.id} />
            ),
        )
      }
    >
      {children}
    </ActivityStretch>
  );
}
