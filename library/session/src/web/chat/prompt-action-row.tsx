/**
 * The start page's prompt pills: the example tasks, the account's saved shortcuts and the button
 * that manages them, as one quiet row under the composer. Each pill is a ghost chip (full radius,
 * muted ink, no edge until hovered: the composer is the one lifted object on the page); a pill
 * whose prompt the composer holds is marked current (a check and the accent wash), and a pill
 * that opens a list of apps opens a popover whose content the caller supplies.
 */
import type { ReactElement, ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Suggestions,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

export interface PromptAction {
  id: string;
  label: string;
  /** What the pill shows when the label is too long for it (`shortPromptTitle`). */
  preview?: string;
  /** A tooltip, shown when it says more than the pill's own text. */
  hint?: string;
  /** A Lucide icon element ahead of the label. */
  glyph?: ReactNode;
  slot?: string;
  current?: boolean;
  disabled?: boolean;
  /** A pill that opens a list: its open state and what the popover holds. */
  menu?: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    content: ReactNode;
  };
  run: () => void;
}

export function shortPromptTitle(value: string, locale: string): string {
  const units = Array.from(
    new Intl.Segmenter(locale, { granularity: "grapheme" }).segment(value),
    (item) => item.segment,
  );
  const limit = locale.startsWith("zh") ? 8 : 18;
  return units.length > limit ? units.slice(0, limit - 1).join("") + "…" : value;
}

/**
 * A tooltip around a trigger, only when the tooltip adds words the trigger does not show.
 * `quiet` silences it (while the trigger's own popover is open) without dropping the wrapper:
 * removing it would remount the trigger, and the popover would lose its anchor and the node it
 * hands focus back to.
 */
function withHint(
  trigger: ReactElement,
  hint: string | undefined,
  shown: string,
  quiet = false,
): ReactNode {
  if (hint === undefined || hint === shown) return trigger;
  return (
    <Tooltip disabled={quiet}>
      <TooltipTrigger render={trigger} />
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

export function PromptButton({ action }: { action: PromptAction }) {
  const shown = action.preview ?? action.label;
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-slot={action.slot}
      aria-current={action.current || undefined}
      disabled={action.disabled === true}
      aria-label={action.label}
      onClick={action.menu ? undefined : action.run}
      // A quiet pill (muted until hovered); current and open read with the accent wash and ink.
      className="min-w-0 max-w-full rounded-full px-3 font-normal text-muted-foreground hover:bg-accent aria-current:bg-accent aria-current:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground"
    >
      {action.glyph}
      <span className="min-w-0 truncate">{shown}</span>
      {action.menu && <ChevronDownIcon />}
    </Button>
  );
  if (!action.menu) return withHint(button, action.hint, shown);
  const { open, onOpenChange, content } = action.menu;
  return (
    <Popover open={open} onOpenChange={(next) => onOpenChange(next)}>
      {withHint(<PopoverTrigger render={button} />, action.hint, shown, open)}
      <PopoverContent align="start" className="w-[26rem] max-w-[calc(100vw-2rem)] p-0">
        {content}
      </PopoverContent>
    </Popover>
  );
}

export function PromptActionRow({
  prompts,
  manage,
}: {
  prompts: PromptAction[];
  manage?: PromptAction;
}) {
  return (
    <Suggestions
      role="group"
      aria-label={S.chat.start.examplesTitle}
      data-slot="examples"
      // Wraps and centres instead of scrolling sideways. A list open in the message box (the "/"
      // commands, the Agents) offers what to start with itself, and in a low window it needs the
      // room: these step aside for it.
      // Its height is a whole number of rows, each one button and the gap after it; what doesn't fit
      // scrolls, a row at a time. With no room for one, it isn't there.
      className="max-h-[calc(round(down,100cqh_-_2*var(--air)_+_--spacing(1),--spacing(8))_+_--spacing(1))] snap-y snap-mandatory scroll-py-1 flex-wrap justify-center gap-1 overflow-x-hidden overflow-y-auto *:snap-start [@container_start_(height<2.475rem)]:invisible [@container_start_(height<2.475rem)]:transition-none transition-[opacity,visibility] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) group-has-[[data-composer-list]]/start:invisible group-has-[[data-composer-list]]/start:opacity-0"
    >
      {prompts.map((action) => (
        <PromptButton key={action.id} action={action} />
      ))}
      {manage && <ManageButton action={manage} />}
    </Suggestions>
  );
}

/** The icon-only pill after the prompts: manage the shortcuts, add the first, or retry the read. */
export function ManageButton({ action }: { action: PromptAction }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={action.label}
            onClick={action.run}
            className="rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
          />
        }
      >
        {action.glyph}
      </TooltipTrigger>
      <TooltipContent>{action.label}</TooltipContent>
    </Tooltip>
  );
}
