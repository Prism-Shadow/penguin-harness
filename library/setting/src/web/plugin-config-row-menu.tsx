/**
 * A table row's "…" menu: the operations a row needs less often than its pin and handle —
 * making it the table's chosen row (the sandbox's default preset) and deleting a row an
 * administrator added. Declared rows have no Delete, and the chosen row cannot be deleted
 * (its item stays, disabled, saying why). The panel is the kit's portaled `DropdownMenu`, like
 * every other menu in the app: opening focuses the first item, the arrow keys move, Enter picks,
 * Esc closes this menu only.
 */
import { useState, type ComponentType } from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { EllipsisIcon, StarIcon, Trash2Icon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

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
  const [open, setOpen] = useState(false);
  if (actions.length === 0) return null;
  const name = S.settings.pluginTableRowMenu(row);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip
        // No tooltip while the menu is open: it would sit on top of the panel.
        {...(open ? { open: false } : {})}
      >
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={name}
                  disabled={disabled}
                  className="size-7 text-muted-foreground hover:text-foreground"
                />
              }
            />
          }
        >
          <EllipsisIcon />
        </TooltipTrigger>
        <TooltipContent>{S.settings.pluginTableRowMenuHint}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent aria-label={name} align="end" className="w-56">
        {actions.map((a) => {
          const Icon = a.icon;
          return (
            <DropdownMenuItem
              key={a.id}
              {...(a.danger === true ? { variant: "destructive" as const } : {})}
              disabled={a.blocked !== undefined}
              className="items-start"
              onClick={() => a.run()}
            >
              <Icon />
              <span className="flex min-w-0 flex-col">
                <span>{a.label}</span>
                {a.blocked !== undefined && (
                  <span className="text-xs text-muted-foreground">{a.blocked}</span>
                )}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
