/**
 * The canned suggestions of the scheduled-tasks surfaces: four everyday schedules — a daily
 * brief, a weekly review, a follow-up reminder, an update monitor — each with a drawing of the
 * app icon set (`idea/<name>`), a schedule hint and a one-line description, and two phrasings of
 * its prompt: one for the conversation on screen (the dock panel sends into the current Session)
 * and one for an agent as a whole (the settings tab opens a new Session). Picking one opens the AI
 * creation dialog with that prompt filled in, and the same four are the dialog's examples.
 */
import { useId } from "react";
import {
  AppIcon,
  DestinationCard,
  DestinationCardIcon,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { AiExample } from "@prismshadow/penguin-library-agent/web/ai-create";

export type ScheduleSuggestionKey = "dailyBrief" | "weeklyReview" | "followUp" | "monitor";

/** Which phrasing of the prompt a surface uses (see the module header). */
export type SuggestionMode = "session" | "agent";

export interface ScheduleSuggestion {
  key: ScheduleSuggestionKey;
  /** Its drawing in the app icon set. */
  icon: `idea/${string}`;
  name: string;
  hint: string;
  description: string;
  prompt: string;
}

/** The rising sun is the daily brief, the bell a follow-up reminder, the binoculars an update monitor. */
const SUGGESTION_ICONS: Record<ScheduleSuggestionKey, ScheduleSuggestion["icon"]> = {
  dailyBrief: "idea/daily-brief",
  weeklyReview: "idea/weekly-review",
  followUp: "idea/follow-up",
  monitor: "idea/monitor",
};

const ORDER: readonly ScheduleSuggestionKey[] = [
  "dailyBrief",
  "weeklyReview",
  "followUp",
  "monitor",
];

/** The suggestions in display order, worded by the active dictionary (read at call time). */
export function scheduleSuggestions(mode: SuggestionMode): ScheduleSuggestion[] {
  return ORDER.map((key) => {
    const s = S.schedule.suggestions[key];
    return {
      key,
      icon: SUGGESTION_ICONS[key],
      name: s.name,
      hint: s.hint,
      description: s.description,
      prompt: mode === "session" ? s.prompt : s.agentPrompt,
    };
  });
}

/** The same rows as the AI dialog's clickable examples: the name, the schedule hint under it, the prompt it fills in. */
export function scheduleExamples(mode: SuggestionMode): AiExample[] {
  return scheduleSuggestions(mode).map((s) => ({
    key: s.key,
    label: s.name,
    description: s.hint,
    icon: s.icon,
    prompt: s.prompt,
  }));
}

/**
 * The suggestions as cards like the App Center's: the name, when it runs on a line of its own, what
 * it does, and its drawing at the bottom. A press anywhere on a card opens the AI dialog on its
 * prompt. Two across, or all four where there is the room, so none is left alone on a row.
 */
export function ScheduleSuggestions({
  mode,
  onPick,
}: {
  mode: SuggestionMode;
  onPick: (prompt: string) => void;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="@container flex flex-col gap-2">
      <h3 id={id} className="text-sm font-medium text-muted-foreground">
        {S.schedule.suggestionsTitle}
      </h3>
      <DestinationGrid aria-labelledby={id} className="grid-cols-2 @2xl:grid-cols-4">
        {scheduleSuggestions(mode).map((s) => (
          <DestinationItem key={s.key}>
            <DestinationCard
              // As tall as its words need: at two across the grid's own ratio leaves it half empty.
              className="aspect-auto"
              aria-label={`${S.schedule.useSuggestion}: ${s.name}`}
              aria-describedby={`${id}-${s.key}`}
              onClick={() => onPick(s.prompt)}
            >
              <span className="flex flex-col gap-1">
                <DestinationCardTitle className="min-h-0">{s.name}</DestinationCardTitle>
                <span
                  id={`${id}-${s.key}`}
                  className="flex flex-col gap-1 text-xs text-foreground/75"
                >
                  <span className="break-keep">{s.hint}</span>
                  <span className="text-pretty">{s.description}</span>
                </span>
              </span>
              <DestinationCardIcon>
                <AppIcon app={s.icon} size={40} />
              </DestinationCardIcon>
            </DestinationCard>
          </DestinationItem>
        ))}
      </DestinationGrid>
    </section>
  );
}
