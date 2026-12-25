/**
 * The canned suggestions of the scheduled-tasks surfaces: four everyday schedules — a daily
 * brief, a weekly review, a follow-up reminder, an update monitor — each with a drawing of the
 * app icon set (`idea/<name>`), a schedule hint and a one-line description, and two phrasings of
 * its prompt: one for the conversation on screen (the dock panel sends into the current Session)
 * and one for an agent as a whole (the settings tab opens a new Session). Picking one opens the AI
 * creation dialog with that prompt filled in, and the same four are the dialog's examples.
 */
import { useId, type ReactNode } from "react";
import {
  APP_ICON_FILES,
  AppIcon,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { AiExample } from "@prismshadow/penguin-library-agent/web/ai-create";

// The four drawings come with this module, as `data:` URLs: as files they were asked for once the
// rows stood, and arrived one by one after the words.
const DRAWINGS = import.meta.glob<string>(
  "../../../../../packages/kit/src/assets/app-icons/idea--{daily-brief,weekly-review,follow-up,monitor}.svg",
  { eager: true, query: "?raw", import: "default" },
);
for (const path in DRAWINGS)
  APP_ICON_FILES[path.slice(path.lastIndexOf("/") + 1, -4)] =
    `data:image/svg+xml,${encodeURIComponent(DRAWINGS[path]!)}`;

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
 * The suggestions as rows like the Settings': the drawing, the name, and when it runs with what it
 * does under it. A press anywhere on a row opens the AI dialog on its prompt.
 */
// ui-allow hand-twin: rows of the kit's InsetGroup and Item; the kit's Suggestions are short chips over a message box
export function ScheduleSuggestions({
  mode,
  onPick,
  title = S.schedule.suggestionsTitle,
  action,
}: {
  mode: SuggestionMode;
  onPick: (prompt: string) => void;
  title?: string;
  /** Stands beside the title. */
  action?: ReactNode;
}) {
  const id = useId();
  return (
    <InsetGroup role="group" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <InsetGroupLabel id={id}>{title}</InsetGroupLabel>
        {action}
      </div>
      <InsetGroupContent>
        {scheduleSuggestions(mode).map((s) => (
          <Item key={s.key} render={<button type="button" />} onClick={() => onPick(s.prompt)}>
            <ItemMedia>
              <AppIcon app={s.icon} size={24} />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{s.name}</ItemTitle>
              <ItemDescription>{`${s.hint} · ${s.description}`}</ItemDescription>
            </ItemContent>
          </Item>
        ))}
      </InsetGroupContent>
    </InsetGroup>
  );
}
