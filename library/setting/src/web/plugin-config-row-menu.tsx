/**
 * A table row's "…" menu: the operations a row needs less often than its pin and handle —
 * making it the table's chosen row (the sandbox's default preset) and deleting a row an
 * administrator added. Declared rows have no Delete, and the chosen row cannot be deleted
 * (its item stays, disabled, saying why). The panel is the kit's portaled `DropdownMenu`, like
 * every other menu in the app: opening focuses the first item, the arrow keys move, Enter picks,
 * Esc closes this menu only.
 */
import { type ComponentType } from "react";
import { StarIcon, Trash2Icon } from "lucide-react";
import { S, MENU_KEY, ThingMenuButton } from "@prismshadow/penguin-web/internal";

/** One item of a row's menu; `blocked` says why it cannot be used now. */
export interface RowAction {
  id: "choose" | "delete";
  label: string;
  icon: ComponentType;
  danger?: boolean;
  blocked?: string;
  run: () => void;
}

/**
 * The items a row's menu offers: Set as default where the table has a row choice, and Delete
 * on an added row. Empty when the row has neither.
 */
export function rowActions({
  chosen,
  canChoose,
  added,
  onChoose,
  onDelete,
}: {
  /** The row is the table's chosen one. */
  chosen: boolean;
  /** The table has a row choice. */
  canChoose: boolean;
  /** The row was added to an extensible table, so it may be deleted. */
  added: boolean;
  onChoose: () => void;
  onDelete: () => void;
}): RowAction[] {
  const actions: RowAction[] = [];
  if (canChoose) {
    actions.push({
      id: "choose",
      label: S.settings.pluginTableChoose,
      icon: StarIcon,
      ...(chosen ? { blocked: S.settings.pluginTableChosen } : {}),
      run: onChoose,
    });
  }
  if (added) {
    actions.push({
      id: "delete",
      label: S.settings.pluginTableDelete,
      icon: Trash2Icon,
      danger: true,
      ...(chosen ? { blocked: S.settings.pluginTableDeleteChosen } : {}),
      run: onDelete,
    });
  }
  return actions;
}

export function RowMenu({
  row,
  actions,
  disabled,
}: {
  /** The row's name, for the button's accessible name. */
  row: string;
  actions: RowAction[];
  disabled: boolean;
}) {
  if (actions.length === 0) return null;
  return (
    <ThingMenuButton
      label={S.settings.pluginTableRowMenu(row)}
      disabled={disabled}
      className="size-7 text-muted-foreground hover:text-foreground"
      getItems={() =>
        actions.map(({ id, label, icon: Icon, danger, blocked, run }) => ({
          id,
          label,
          icon: <Icon />,
          group: danger === true ? "remove" : "change",
          hotkey: ACTION_KEY[id],
          ...(danger === true ? { danger } : {}),
          ...(blocked !== undefined ? { disabled: blocked } : {}),
          onSelect: run,
        }))
      }
    />
  );
}

const ACTION_KEY = { choose: MENU_KEY.select, delete: MENU_KEY.remove } as const;
