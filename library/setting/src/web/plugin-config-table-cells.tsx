/**
 * The presets table's own cell controls: the pin toggle, the wrapping name box and the row's
 * drag handle. Every icon control in a row is the same 28px box, so a row's icons line up.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  Button,
  Textarea,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { GripVerticalIcon, PinIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

/**
 * An icon toggle: the icon, filled while pressed. A real button with `aria-pressed`; its
 * tooltip says the state in words.
 */
export function IconToggle({
  label,
  pressed,
  icon,
  tooltip,
  disabled,
  onPress,
}: {
  label: string;
  pressed: boolean;
  icon: ReactNode;
  tooltip: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            size="sm"
            aria-label={label}
            pressed={pressed}
            disabled={disabled}
            onPressedChange={() => onPress()}
            className={cn(
              "size-7 min-w-7 p-0 align-middle text-muted-foreground hover:text-foreground [&_svg]:transition-[fill]",
              pressed && "text-foreground [&_svg]:fill-current",
            )}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

/** A pin toggle: the pin glyph, filled while pinned (see IconToggle). */
export function PinToggle({
  label,
  pinned,
  tooltip,
  disabled,
  onChange,
}: {
  label: string;
  pinned: boolean;
  tooltip: string;
  disabled: boolean;
  onChange: (pinned: boolean) => void;
}) {
  return (
    <IconToggle
      label={label}
      pressed={pinned}
      icon={<PinIcon />}
      tooltip={tooltip}
      disabled={disabled}
      onPress={() => onChange(!pinned)}
    />
  );
}

/**
 * A one-line text value that wraps instead of clipping: a name longer than the column (a
 * "Workspace Write with Ask") reads whole on two lines, where an <input> could only cut it off.
 * The box grows to its content; Enter and pasted line breaks never put a newline in the value.
 * Borderless until pointed at or focused: the row reads as a table of names, and the box shows
 * itself when it is about to be edited.
 */
export function WrappingNameBox({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // Sized to its content on every change of the text AND of its width: the fixed table settles
  // its column widths after the first paint, and a height measured at the wider first width
  // would cut the wrapped name's last line off.
  useLayoutEffect(() => {
    const box = ref.current;
    if (box === null) return;
    const fit = () => {
      box.style.height = "auto";
      box.style.height = `${box.scrollHeight}px`;
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    let width = box.clientWidth;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      fit();
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [value]);
  return (
    <Textarea
      ref={ref}
      rows={1}
      aria-label={label}
      value={value}
      disabled={disabled}
      autoComplete="off"
      spellCheck={false}
      // As wide as the name, so a mark after it (the default's) sits right beside it; never wider
      // than the cell, where it wraps. A browser without `field-sizing` gives it the whole cell.
      className="min-h-0 w-auto max-w-full min-w-8 resize-none overflow-hidden border-transparent bg-transparent px-1 py-1 text-xs leading-snug break-words whitespace-pre-wrap shadow-none [field-sizing:content] hover:border-input focus-visible:border-ring supports-[not(field-sizing:content)]:w-full"
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, " "))}
    />
  );
}

/**
 * A row's drag handle (three lines). Pressed, it takes the pointer capture and reports the drag
 * to the table, which moves the row by transform and reorders only on the drop — so this button
 * never moves in the DOM while it holds the capture. Losing the capture or a cancelled pointer
 * puts the row back. Focused, the up and down arrow keys move the row one place. `touch-none`
 * keeps a touch drag from scrolling the page instead.
 */
export function RowGrip({
  row,
  disabled,
  onStep,
  onDragStart,
  onDragMove,
  onDragEnd,
  gripRef,
}: {
  /** The row's name, for the accessible name. */
  row: string;
  disabled: boolean;
  onStep: (by: -1 | 1) => void;
  onDragStart: (clientY: number) => void;
  onDragMove: (clientY: number) => void;
  /** `true` drops the row where it is; `false` puts it back. */
  onDragEnd: (commit: boolean) => void;
  gripRef: (el: HTMLButtonElement | null) => void;
}) {
  const dragging = useRef(false);
  const end = (commit: boolean) => {
    if (!dragging.current) return;
    dragging.current = false;
    onDragEnd(commit);
  };
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            ref={gripRef}
            variant="ghost"
            size="icon-sm"
            aria-label={S.settings.pluginTableMove(row)}
            disabled={disabled}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                onStep(e.key === "ArrowUp" ? -1 : 1);
              }
            }}
            onPointerDown={(e) => {
              if (disabled || e.button !== 0) return;
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              dragging.current = true;
              onDragStart(e.clientY);
            }}
            onPointerMove={(e) => {
              if (dragging.current) onDragMove(e.clientY);
            }}
            onPointerUp={() => end(true)}
            onPointerCancel={() => end(false)}
            onLostPointerCapture={() => end(true)}
            className="size-7 cursor-grab touch-none text-muted-foreground hover:text-foreground active:cursor-grabbing"
          />
        }
      >
        <GripVerticalIcon />
      </TooltipTrigger>
      <TooltipContent>{S.settings.pluginTableMoveHint}</TooltipContent>
    </Tooltip>
  );
}
