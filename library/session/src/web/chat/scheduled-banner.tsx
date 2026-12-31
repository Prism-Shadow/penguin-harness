/** The scheduled task that sent this message, in place of its block. */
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
