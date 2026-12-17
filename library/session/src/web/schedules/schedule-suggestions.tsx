/**
 * The canned suggestions of the scheduled-tasks surfaces: four everyday schedules — a daily
 * brief, a weekly review, a follow-up reminder, an update monitor — each with a glyph, a
 * schedule hint and a one-line description, and two phrasings of its prompt: one for the
 * conversation on screen (the dock panel sends into the current Session) and one for an
 * agent as a whole (the settings tab opens a new Session). Picking one opens the AI creation
 * dialog with that prompt filled in, and the same rows are the dialog's clickable examples.
 */
import { useId, type ComponentType, type SVGProps } from "react";
import { ActivityIcon, BellIcon, CalendarIcon, SunriseIcon } from "lucide-react";
import {
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { AiExample } from "@prismshadow/penguin-library-agent/web/ai-create";

export type ScheduleSuggestionKey = "dailyBrief" | "weeklyReview" | "followUp" | "monitor";

/** Which phrasing of the prompt a surface uses (see the module header). */
export type SuggestionMode = "session" | "agent";

export interface ScheduleSuggestion {
  key: ScheduleSuggestionKey;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  name: string;
  hint: string;
  description: string;
  prompt: string;
}

/** The rising sun is the daily brief, the bell a follow-up reminder, the pulse an update monitor. */
const SUGGESTION_ICONS: Record<ScheduleSuggestionKey, ComponentType<SVGProps<SVGSVGElement>>> = {
  dailyBrief: SunriseIcon,
  weeklyReview: CalendarIcon,
  followUp: BellIcon,
  monitor: ActivityIcon,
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
    prompt: s.prompt,
  }));
}

/**
 * The suggestions list: a kit ItemGroup, one Item per suggestion (icon, name with its schedule
 * hint, the description under) with a Use button that opens the AI dialog on its prompt.
 */
export function ScheduleSuggestions({
  mode,
  onPick,
}: {
  mode: SuggestionMode;
  onPick: (prompt: string) => void;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h3 id={titleId} className="text-sm font-medium text-muted-foreground">
        {S.schedule.suggestionsTitle}
      </h3>
      <ItemGroup className="gap-2">
        {scheduleSuggestions(mode).map((s) => {
          const Icon = s.icon;
          return (
            <Item key={s.key} variant="outline" size="sm">
              <ItemMedia variant="icon">
                <Icon />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle>
                  {s.name}
                  <span className="font-normal text-muted-foreground">{s.hint}</span>
                </ItemTitle>
                <ItemDescription>{s.description}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${S.schedule.useSuggestion}: ${s.name}`}
                  onClick={() => onPick(s.prompt)}
                >
                  {S.schedule.useSuggestion}
                </Button>
              </ItemActions>
            </Item>
          );
        })}
      </ItemGroup>
    </section>
  );
}
