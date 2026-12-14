/**
 * Origin hint for a scheduled-task-triggered message: the origin block ([scheduled_task]) is
 * not rendered verbatim on screen; it collapses into one harness note (HarnessNote, on the kit's
 * Marker): the fixed phrase "Scheduled task", the task's name, and when it fired, in the format
 * the messages under it use (a static display with no navigation — task management lives on the
 * Agent settings page's "Scheduled Tasks" tab). The task prompt body itself is rendered as usual
 * by the caller.
 */
import { CalendarClockIcon } from "lucide-react";
import { S, formatMessageTime, useLocale } from "@prismshadow/penguin-web/internal";

import type { ScheduledOrigin } from "./agent-handoff";
import { HarnessNote } from "./body/transcript-parts";

export function ScheduledBanner({ origin }: { origin: ScheduledOrigin }) {
  const { locale } = useLocale();
  const firedAt = origin.firedAt ? Date.parse(origin.firedAt) : NaN;
  return (
    <HarnessNote
      icon={<CalendarClockIcon />}
      label={S.chat.scheduledLabel}
      subject={origin.name}
      facts={[Number.isNaN(firedAt) ? origin.firedAt : formatMessageTime(firedAt, locale)]}
    />
  );
}
