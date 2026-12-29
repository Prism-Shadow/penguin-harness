import {
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  Popover,
  PopoverContent,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { ChordKbd, S, type Chord } from "@prismshadow/penguin-web/internal";
import { SkillPickList } from "@prismshadow/penguin-web/internal-hub";

/** A toolbar control named only by its icon: the accessible name, and the same words on hover. */
export function ToolbarTip({
  label,
  keys,
  children,
}: {
  label: string;
  /** The key that does the same, after the label (Send's Enter). */
  keys?: Chord;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>
        {label}
        {keys !== undefined && <ChordKbd chord={keys} />}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The skills to send a message with, opened from the "+" menu's Skills entry and standing on its
 * button: the shared SkillPickList (search box + toggle rows), without its bulk row — picking
 * skills for a message is a per-message act on a handful of names, not a set to fill in. A row
 * toggles and **the panel stays open**; Escape or a press outside closes it, and the caret goes
 * back to the text. The chosen ones are the chips above the text.
 */
export function SkillPicker({
  open,
  onOpenChange,
  anchor,
  returnFocus,
  skills,
  selected,
  onToggle,
  direction,
}: {
  open: boolean;
  onOpenChange: ComponentProps<typeof Popover>["onOpenChange"];
  anchor: RefObject<HTMLElement | null>;
  returnFocus: RefObject<HTMLElement | null>;
  skills: SkillMetadataItem[];
  selected: string[];
  onToggle: (name: string) => void;
  direction: "up" | "down";
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverContent
        anchor={anchor}
        finalFocus={returnFocus}
        side={direction === "up" ? "top" : "bottom"}
        align="start"
        collisionAvoidance={{ align: "shift" }}
        aria-label={S.chat.skillsSelect}
        className="w-92 p-1.5"
      >
        <SkillPickList
          skills={skills}
          selected={selected}
          onToggle={onToggle}
          emptyHint={S.chat.skillsEmptyHint}
        />
      </PopoverContent>
    </Popover>
  );
}

/** One entry of the composer's "+" extension menu. */
interface PlusMenuItem {
  key: string;
  /** A Lucide icon, or a mark of its own (a plugin's icon). */
  icon: ReactNode;
  label: string;
  /** What a mode does, a line under its name. */
  desc?: string;
  /** A few words at the row's end: how the model at hand takes it, or that it can't. */
  note?: string;
  /** Whether a mode is on: it has a check mark, and picking it switches it. What is added has none. */
  active?: boolean;
  /** Grayed out and inert (e.g. goal mode while a run is in progress); the menu still opens. */
  disabled?: boolean;
  /** Opens a list of its own, which takes the keyboard; after any other pick the text has it. */
  opens?: boolean;
  /** Drawn greyed but still picked: an offer whose pick does what `trailing` names (an install). */
  offer?: boolean;
  /** Words at the row's end: what picking an offer does. */
  trailing?: ReactNode;
  onSelect: () => void;
}

/**
 * The message box's "+": what can be added to the message, one line each, then the modes it can be
 * sent in, each with what it does. It holds actions only: how messages are sent is under Settings ›
 * Chat & notifications. The button is never disabled: an entry that can't be used now is grey by itself.
 */
export function PlusMenu({
  items,
  modes,
  direction = "up",
  triggerRef,
  returnFocus,
}: {
  items: PlusMenuItem[];
  modes: PlusMenuItem[];
  direction?: "up" | "down";
  triggerRef?: RefObject<HTMLButtonElement | null>;
  /** The text of the message, which has the keyboard once an entry is picked. */
  returnFocus: RefObject<HTMLElement | null>;
}) {
  // The entry picked: closed without one, the menu gives the keyboard back to its button.
  const pickedRef = useRef<PlusMenuItem | null>(null);
  // The modes it opened with keep their rows while it is open, since a row that comes or goes moves
  // the others from under the pointer: one that is known later is there the next time, and one that
  // is gone meanwhile can't be picked any more.
  const [openedWith, setOpenedWith] = useState(modes);
  const shownModes = openedWith.map(
    (was) => modes.find((mode) => mode.key === was.key) ?? { ...was, disabled: true },
  );
  // A pick closes the menu as it acts: an upload entry opens the file dialog, which must happen
  // inside the click.
  const row = (item: PlusMenuItem) => {
    const trailing = item.trailing ?? item.note;
    const props = {
      disabled: item.disabled ?? false,
      closeOnClick: true,
      className: item.desc === undefined ? undefined : "items-start",
      onClick: () => {
        pickedRef.current = item;
        item.onSelect();
      },
      children: (
        <>
          {/* One width for every mark, a plugin's own too, so the names stand in one line. */}
          <span className="flex h-lh w-4 shrink-0 items-center justify-center text-muted-foreground">
            {item.icon}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={item.offer ? "text-muted-foreground" : undefined}>{item.label}</span>
            {item.desc !== undefined && (
              <span className="text-xs text-pretty text-muted-foreground">{item.desc}</span>
            )}
          </span>
          {trailing !== undefined && (
            <span className="ml-2 shrink-0 text-xs text-muted-foreground">{trailing}</span>
          )}
        </>
      ),
    };
    return item.active === undefined ? (
      <DropdownMenuItem
        key={item.key}
        {...(item.opens ? { "aria-haspopup": "dialog" as const } : {})}
        {...props}
      />
    ) : (
      <DropdownMenuCheckboxItem key={item.key} checked={item.active} {...props} />
    );
  };
  return (
    <PromptInputActionMenu
      onOpenChange={(open) => {
        if (!open) return;
        pickedRef.current = null;
        setOpenedWith(modes);
      }}
    >
      <ToolbarTip label={S.chat.plusMenu}>
        <PromptInputActionMenuTrigger ref={triggerRef} aria-label={S.chat.plusMenu} />
      </ToolbarTip>
      <PromptInputActionMenuContent
        side={direction === "up" ? "top" : "bottom"}
        className="w-72"
        finalFocus={(by) => {
          if (pickedRef.current?.opens) return false;
          // A tap leaves the on-screen keyboard down.
          return pickedRef.current && by !== "touch" ? returnFocus.current : true;
        }}
      >
        {items.map(row)}
        <DropdownMenuSeparator />
        {shownModes.map(row)}
      </PromptInputActionMenuContent>
    </PromptInputActionMenu>
  );
}
