/**
 * Origin hint for a scheduled-task-triggered message: the origin block ([scheduled_task]) is
 * not rendered verbatim on screen; it collapses into one harness note (HarnessNote, on the kit's Marker): the fixed
 * phrase "Scheduled task", the task's name, and a localized trigger timestamp (a static display
 * with no navigation — task management lives on the Agent settings page's "Scheduled Tasks"
 * tab). The task prompt body itself is rendered as usual by the caller.
 */
import { CalendarClockIcon } from "lucide-react";
import { S, formatDateTime } from "@prismshadow/penguin-web/internal";

import type { ScheduledOrigin } from "./agent-handoff";
import { HarnessNote } from "./body/transcript-parts";

export function ScheduledBanner({ origin }: { origin: ScheduledOrigin }) {
  return (
    <HarnessNote
      icon={<CalendarClockIcon />}
      label={S.chat.scheduledLabel}
      subject={origin.name}
      meta={[origin.firedAt ? formatDateTime(origin.firedAt) : null]}
    />
  );
}
