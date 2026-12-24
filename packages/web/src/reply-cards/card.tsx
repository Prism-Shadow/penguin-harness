/**
 * What every card in a reply shares: its frame (one flat kit Card across the reply's column, its
 * title on the left and when the figures were read on the right), the text of a model's own
 * strings, and the small notice a step or a callout carries.
 */
import { useRef } from "react";
import type { ReactNode } from "react";
import { InfoIcon, LightbulbIcon, OctagonAlertIcon, TriangleAlertIcon } from "lucide-react";
import { formatAsOf } from "@prismshadow/a2ui";
import type { A2uiOption, A2uiType } from "@prismshadow/a2ui";
import {
  Card,
  CardAction,
  CardHeader,
  CardTitle,
  InlineCode,
  StatusIcon,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import { S } from "../lib/strings";
import { useLocale } from "../state/locale";
import { InView, useInView, useNow } from "./use-now";

/** The cards' words, read again when the language changes. */
export function useWords() {
  useLocale();
  return S.chat.a2ui;
}

/** One card of a reply. */
export function ReplyCard({
  kind,
  label,
  title,
  titleId,
  asOf,
  children,
}: {
  kind: A2uiType;
  /** Names the card for a screen reader; without it the title does. */
  label?: string;
  title?: ReactNode;
  titleId?: string;
  /** When the figures were read, an ISO date-time. */
  asOf?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const words = useWords();
  const now = useNow(false);
  return (
    <Card
      ref={ref}
      size="sm"
      role="group"
      aria-label={label}
      aria-labelledby={label === undefined ? titleId : undefined}
      data-a2ui={kind}
      className="my-3"
    >
      {(title || asOf !== undefined) && (
        <CardHeader>
          <CardTitle id={titleId}>{title}</CardTitle>
          {asOf !== undefined && (
            <CardAction className="text-xs text-muted-foreground tabular-nums">
              {words.asOf(formatAsOf(asOf, words.lang, new Date(now)))}
            </CardAction>
          )}
        </CardHeader>
      )}
      <InView.Provider value={inView}>{children}</InView.Provider>
    </Card>
  );
}

/** A model's string: `backticks` become code, everything else stays text. */
export function InlineText({ text }: { text: string }): ReactNode {
  if (!text.includes("`")) return text;
  return text
    .split(/`([^`\n]+)`/)
    .map((part, i) => (i % 2 === 1 ? <InlineCode key={i}>{part}</InlineCode> : part));
}

/** The same without its backticks, for a control that takes a plain string. */
export const plainText = (text: string) => text.replace(/`([^`\n]+)`/g, "$1");

/** Whether the options are few and short enough for one row: none described. */
export function shortOptions(options: readonly A2uiOption[], count: number, label: number) {
  return (
    options.length <= count &&
    options.every((option) => option.description === undefined && [...option.label].length <= label)
  );
}

/** The word after the answer the model recommends. */
export function Recommended({ option }: { option: A2uiOption }) {
  const words = useWords();
  if (option.recommended !== true) return null;
  return <span className="text-xs text-muted-foreground">{words.recommended}</span>;
}

export type Tone = "note" | "tip" | "caution" | "warning";

/** Each tone's shape and the status whose colour its icon takes. */
export const TONES = {
  note: { status: "idle", variant: "info", icon: InfoIcon },
  tip: { status: "success", variant: "success", icon: LightbulbIcon },
  caution: { status: "warning", variant: "warning", icon: TriangleAlertIcon },
  warning: { status: "error", variant: "destructive", icon: OctagonAlertIcon },
} as const satisfies Record<Tone, { status: RunStatus; variant: string; icon: typeof InfoIcon }>;

/** A line inside a card that warns or explains: the tone's icon, then the words. */
export function Notice({ tone, text }: { tone: Tone; text: string }) {
  const words = useWords();
  return (
    <div role="note" data-tone={tone} className="flex items-start gap-2 text-sm leading-5">
      <span className="flex h-5 shrink-0 items-center">
        <StatusIcon status={TONES[tone].status} glyph={TONES[tone].icon} />
      </span>
      <span className={tone === "note" ? "min-w-0 text-muted-foreground" : "min-w-0"}>
        <span className="sr-only">{words[tone]}: </span>
        <InlineText text={text} />
      </span>
    </div>
  );
}
