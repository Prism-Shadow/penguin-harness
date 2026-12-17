/**
 * The round navigator: the toolbar's rounds button, naming the round in view, and the kit's
 * `Combobox` over every round of the file, so a reader of a long Trace can reach any round from
 * anywhere in it without paging through the rows. The list's field finds a round: digits match
 * a round's number from its start (so `12` then Enter lands on round 12, which leads the
 * matches), anything else the first line of the prompt that started it. An item is the round's
 * number, its compaction badge, that prompt line and its elapsed time — the one reading that
 * tells rounds apart at a glance; the four readings with their icons are on the round's own row —
 * named with all four for a screen reader; the round in view is the selected item. A pick closes the list, then
 * draws, opens and scrolls to that round and focuses its head.
 *
 * It lists all rounds (the rows below are drawn a page at a time, this list is not), so an item
 * is kept cheap — plain text, no per-item tooltips — and lays out only while in view.
 */
import type { CSSProperties } from "react";
import type { TraceTaskStats } from "@prismshadow/penguin-server/api";
import {
  Badge,
  Button,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@prismshadow/penguin-kit";
import { ListIcon } from "lucide-react";
import { S, humanizeDuration, type Currency } from "@prismshadow/penguin-web/internal";
import { roundFactsOf, roundFactsText } from "./round-facts";

/** A file needs a navigator once it has this many rounds; below it every round is in reach. */
export const ROUND_NAV_MIN_ROUNDS = 2;

/** An item lays out only while it is in the list's view: a file can have thousands of rounds. */
const ITEM_STYLE: CSSProperties = { contentVisibility: "auto", containIntrinsicSize: "auto 2rem" };

/** Whether a round answers the field's query: digits by its number's start, else its prompt. */
export function roundMatches(st: TraceTaskStats, query: string): boolean {
  const q = query.trim();
  if (q === "") return true;
  if (/^\d+$/.test(q)) return String(st.taskIndex + 1).startsWith(q);
  return (st.prompt ?? "").toLowerCase().includes(q.toLowerCase());
}

export function RoundNavButton({
  tasks,
  toolCalls,
  badgeOf,
  currency,
  current,
  onJump,
}: {
  /** Every round of the file, in taskIndex order. */
  tasks: readonly TraceTaskStats[];
  /** Tool calls per round, by taskIndex (rounds with none are absent). */
  toolCalls: ReadonlyMap<number, number>;
  /** A compaction round's badge text, null for any other round. */
  badgeOf: (st: TraceTaskStats) => string | null;
  currency: Currency;
  /** The round in view: the button's label, and the list's selected item. */
  current: number;
  onJump: (taskIndex: number) => void;
}) {
  const selected = tasks.find((t) => t.taskIndex === current) ?? null;
  return (
    <Combobox
      items={tasks as TraceTaskStats[]}
      value={selected}
      onValueChange={(st) => {
        if (st !== null) onJump(st.taskIndex);
      }}
      itemToStringLabel={(st) => S.traces.task(st.taskIndex + 1)}
      isItemEqualToValue={(a, b) => a.taskIndex === b.taskIndex}
      filter={roundMatches}
      autoHighlight
    >
      <ComboboxTrigger
        data-slot="nav-button"
        render={<Button variant="ghost" size="sm" className="min-w-0 shrink-0" />}
      >
        <ListIcon />
        {S.traces.task(current + 1)}
      </ComboboxTrigger>
      <ComboboxContent
        align="end"
        aria-label={S.traces.roundNav}
        className="w-[min(30rem,calc(100vw-2rem))]"
      >
        <ComboboxInput
          showTrigger={false}
          aria-label={S.traces.jumpToRound}
          // The count the list used to head: how many rounds there are to jump between.
          placeholder={`${S.traces.jumpToRoundPlaceholder} · ${S.traces.roundCount(tasks.length)}`}
        />
        <ComboboxEmpty>{S.traces.noRoundMatch}</ComboboxEmpty>
        <ComboboxList>
          {(st: TraceTaskStats) => {
            const facts = roundFactsOf(st, toolCalls.get(st.taskIndex) ?? 0);
            const badge = badgeOf(st);
            return (
              <ComboboxItem
                key={st.taskIndex}
                value={st}
                data-round-item={st.taskIndex}
                style={ITEM_STYLE}
                aria-label={`${S.traces.task(st.taskIndex + 1)} ${st.prompt ?? ""} · ${roundFactsText(facts, currency)}`}
              >
                <span className="w-7 shrink-0 text-end text-muted-foreground tabular-nums">
                  {st.taskIndex + 1}
                </span>
                {badge !== null && <Badge variant="secondary">{badge}</Badge>}
                <span className="min-w-0 flex-1 truncate">{st.prompt ?? ""}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {humanizeDuration(facts.durationMs)}
                </span>
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
