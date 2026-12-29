/**
 * The goal that runs, over the message box: its objective, its round, its tokens and how it ended.
 */
import { Badge, Item } from "@prismshadow/penguin-kit";
import { GoalIcon } from "lucide-react";
import { S, humanizeTokens } from "@prismshadow/penguin-web/internal";

import { UNLIMITED_BUDGET, type GoalBannerState } from "./goal-use";
import { HarnessNote } from "./body/transcript-parts";

/** A run still going is neutral; one that ended reached its goal or stopped short of it. */
const STATUS_TONE: Record<GoalBannerState["status"], "secondary" | "success" | "warning"> = {
  active: "secondary",
  complete: "success",
  blocked: "warning",
  budget_limited: "warning",
  aborted: "warning",
};

export function GoalStatusBanner({ goal }: { goal: GoalBannerState }) {
  const tokens =
    goal.budget > 0 && goal.budget !== UNLIMITED_BUDGET
      ? `${humanizeTokens(goal.used)} / ${humanizeTokens(goal.budget)}`
      : humanizeTokens(goal.used);
  return (
    // The queued messages' row: the transcript ends at its edge.
    <Item size="xs" variant="outline" className="mb-2">
      <HarnessNote
        className="my-0 min-w-0 flex-1 text-xs"
        icon={<GoalIcon />}
        label={S.chat.goalLabel}
        subject={goal.objective}
        truncate
        meta={[S.chat.goalProgress(goal.rounds, tokens)]}
        end={<Badge variant={STATUS_TONE[goal.status]}>{S.chat.goalStatus[goal.status]}</Badge>}
      />
    </Item>
  );
}
