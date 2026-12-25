/**
 * The one menu of a thing on a page: a row of a list, a card. A right-click anywhere on it and its
 * "…" button open the same entries, from one definition.
 *
 *   <ThingMenu getItems={() => keyMenu(record)} render={<Item size="sm" />}>
 *     … <ThingMenuButton label="Actions for Deploy key" />
 *   </ThingMenu>
 */
import { createContext, use, useRef, useState, type ReactElement, type ReactNode } from "react";
import { EllipsisIcon, PencilIcon, Trash2Icon } from "lucide-react";
import {
  Button,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  EntityCard,
  TableRow,
  Item,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { MENU_KEY } from "../../lib/menu-keys";
import { S } from "../../lib/strings";
import { onSelection } from "./text-selection";
import {
  ROW_MENU_WIDTH,
  RowContextMenu,
  RowMenuItems,
  type RowActionItem,
} from "./session-row-menu";

type GetItems = () => readonly RowActionItem[];

const ThingItems = createContext<GetItems>(() => []);

/** What a right-click leaves to the system: a text field, and the words a person has selected. */
function systemsOwn(event: MouseEvent, selected: Range | null): boolean {
  const target = event.target as Element;
  if (target.closest("input, textarea, [contenteditable='true']") !== null) return true;
  return selected !== null && onSelection(selected, event.clientX, event.clientY);
}

/**
 * The slot of what the menu is put on: a trigger writes its own name over it, and the kit's parts
 * inside find their row by it.
 */
const SLOTS = new Map<unknown, string>([
  [Item, "item"],
  [EntityCard, "entity-card"],
  [TableRow, "table-row"],
]);

/**
 * The thing itself (`render`), with its right-click menu around its content. While there is
 * nothing it can do (`getItems` gives none), a right-click opens nothing of ours.
 */
export function ThingMenu({
  getItems,
  render,
  children,
}: {
  getItems: GetItems;
  /** An `Item`, an `EntityCard` or a `TableRow`. */
  render: ReactElement;
  children: ReactNode;
}) {
  // A Mac selects the word under a right-click before it asks for the menu. That word is nobody's
  // selection: what counts is what was selected as the press began.
  const selected = useRef<Range | null>(null);
  const slot = SLOTS.get(render.type);
  return (
    <ThingItems value={getItems}>
      <RowContextMenu getItems={getItems}>
        <ContextMenuTrigger
          render={render}
          {...(slot === undefined ? {} : { "data-slot": slot })}
          // The thing keeps a fill while its menu is open, from either way in (an open tooltip in
          // it is no menu), and its words can still be selected.
          className="select-text data-popup-open:bg-muted/50 has-[[aria-haspopup=menu][aria-expanded=true]]:bg-muted/50"
          onPointerDown={() => {
            const selection = window.getSelection();
            selected.current =
              selection !== null && !selection.isCollapsed
                ? selection.getRangeAt(0).cloneRange()
                : null;
          }}
          onContextMenu={(event) => {
            if (systemsOwn(event.nativeEvent, selected.current) || getItems().length === 0) {
              event.preventBaseUIHandler();
              return;
            }
            // Neither that word nor words selected elsewhere are what this menu acts on.
            window.getSelection()?.removeAllRanges();
          }}
        >
          {children}
        </ContextMenuTrigger>
      </RowContextMenu>
    </ThingItems>
  );
}

/** The "…" at the end of a `ThingMenu`, or, given its own `getItems`, a menu by itself. */
export function ThingMenuButton({
  label,
  getItems,
  disabled = false,
  align = "end",
  className,
  ...props
}: {
  /** The button's name and tooltip: whose actions they are. */
  label: string;
  getItems?: GetItems;
  disabled?: boolean;
  align?: "start" | "end";
  className?: string;
  "aria-description"?: string;
}) {
  const inherited = use(ThingItems);
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      {/* The kit keeps a tooltip away while its control's menu is open. An `open` that comes and goes
          here would draw another Tooltip, and the button, the menu's place, anew. */}
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              disabled={disabled}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (!disabled) setOpen(true);
              }}
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={label}
                  className={className}
                  {...props}
                />
              }
            />
          }
        >
          <EllipsisIcon aria-hidden />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align={align} aria-label={label} className={ROW_MENU_WIDTH}>
        <ItemsOf getItems={getItems ?? inherited} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Drawn only while the menu is on the page, so a closed one builds no entries. */
function ItemsOf({ getItems }: { getItems: GetItems }) {
  return <RowMenuItems items={getItems()} kind="dropdown" />;
}

/** "Edit", for a thing whose form is a dialog or a page. */
export function editEntry(onSelect: () => void, label: string = S.common.edit): RowActionItem {
  return {
    id: "edit",
    label,
    icon: <PencilIcon aria-hidden />,
    group: "change",
    hotkey: MENU_KEY.edit,
    onSelect,
  };
}

/** "Delete", which asks before anything goes: `onSelect` opens the question. */
export function deleteEntry(onSelect: () => void, label: string = S.common.delete): RowActionItem {
  return {
    id: "delete",
    label,
    icon: <Trash2Icon aria-hidden />,
    group: "remove",
    hotkey: MENU_KEY.remove,
    danger: true,
    onSelect,
  };
}
