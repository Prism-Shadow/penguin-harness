/**
 * A toolbar toggle: a switch of the composer that is worth keeping in sight, as a button beside
 * the toolbar's pickers. Off it looks like them, muted ink on nothing; on it has the
 * accent's tint, a thin outline and full ink, as a chosen option has. So the state is told by the
 * fill and not by a hue, and the send button stays the loudest thing here. The words are the switch's name and
 * never change with the state, so nothing beside it moves; assistive technology hears the state
 * from `aria-pressed`. The words show while the toolbar has room for them beside its other controls
 * (`useToolbarLabels`); short of it they hide and the mark stays, at the size of the icon triggers.
 * They go earlier than a picker's: those are a value, these a name. The tooltip says what the
 * switch does at every width, and starts with its name while the words are hidden.
 */
import type { ReactNode } from "react";

export interface ToolbarToggleProps {
  /** The mark, sized by the caller; it takes the button's ink. */
  glyph: ReactNode;
  /** The switch's name: the button's words and its accessible name. */
  label: string;
  /** What the switch does, for the tooltip. */
  tooltip: string;
  on: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

export function ToolbarToggle({
  glyph,
  label,
  tooltip,
  on,
  disabled = false,
  onToggle,
}: ToolbarToggleProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      data-tooltip={tooltip}
      data-tooltip-extra
      data-tooltip-content="text"
      disabled={disabled}
      onClick={onToggle}
      className={`relative flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs @max-xs:min-w-7 @max-xs:px-1.5 transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
        on
          ? "bg-accent-muted text-fg ring-1 ring-accent/30 ring-inset"
          : "text-fg-muted hover:bg-surface-muted hover:text-fg"
      }`}
    >
      {glyph}
      <span className="hidden whitespace-nowrap group-data-[labels=shown]/toolbar:block">
        {label}
      </span>
      <span
        aria-hidden
        data-tooltip={`${label}\n${tooltip}`}
        data-tooltip-content="text"
        className="absolute inset-0 group-data-[labels=shown]/toolbar:hidden"
      />
    </button>
  );
}
