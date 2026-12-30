/**
 * The presets table's own cell controls: the pin toggle, the wrapping name box and the row's
 * drag handle. Every icon control in a row is the same 28px box, so a row's icons line up.
 */
import { useLayoutEffect, useRef } from "react";
import {
  Button,
  Textarea,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  keepTouch,
} from "@prismshadow/penguin-kit";
import { GripVerticalIcon, PinIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

/** The pin of a row: filled while pinned, and its tooltip says the state in words. */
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
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            size="icon-sm"
            aria-label={label}
            pressed={pinned}
            disabled={disabled}
            onPressedChange={() => onChange(!pinned)}
            filled
            className={cn(
              "align-middle text-muted-foreground hover:text-foreground",
              pinned && "text-foreground",
            )}
          />
        }
      >
        <PinIcon />
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A one-line text value that wraps where an <input> would cut it off. Enter and pasted line breaks
 * put no newline in the value. Borderless until pointed at or focused.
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
  // The fixed table settles its column widths after the first paint: a height measured before that
  // would cut a wrapped name's last line off.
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
      size="sm"
      aria-label={label}
      value={value}
      disabled={disabled}
      autoComplete="off"
      spellCheck={false}
      // As wide as the name, so a mark after it (the default's) sits right beside it; never wider
      // than the cell, where it wraps. A browser without `field-sizing` gives it the whole cell.
      className="-mx-1 min-h-0 w-auto max-w-full min-w-8 resize-none overflow-hidden border-transparent bg-transparent leading-snug break-words whitespace-pre-wrap shadow-none [field-sizing:content] hover:border-input focus-visible:border-ring supports-[not(field-sizing:content)]:w-full"
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, " "))}
    />
  );
}

/**
 * A row's drag handle. The table reorders only on the drop, so this button never moves in the DOM
 * while it holds the pointer. The up and down arrow keys move the row one place.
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
              keepTouch(e.currentTarget, e.pointerId);
              dragging.current = true;
              onDragStart(e.clientY);
            }}
            onPointerMove={(e) => {
              if (dragging.current) onDragMove(e.clientY);
            }}
            onPointerUp={() => end(true)}
            onPointerCancel={() => end(false)}
            onLostPointerCapture={() => end(true)}
            className="cursor-grab touch-none text-muted-foreground hover:text-foreground active:cursor-grabbing"
          />
        }
      >
        <GripVerticalIcon />
      </TooltipTrigger>
      <TooltipContent>{S.settings.pluginTableMoveHint}</TooltipContent>
    </Tooltip>
  );
}
