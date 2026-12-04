import { S, glyphOf } from "@prismshadow/penguin-web/internal";
import type { WorkspaceEntryHost, WorkspaceTarget } from "@prismshadow/penguin-web/internal";
import { useContext, useState } from "react";

import { MainRowExtensions } from "./index";
import { ICONS } from "@prismshadow/penguin-ui";
import { MoreHorizontalIcon } from "@prismshadow/penguin-ui/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-ui/primitives";

export function GroupOverflowMenu({
  target,
  host,
  onRename,
  onDelete,
}: {
  target: WorkspaceTarget;
  host: WorkspaceEntryHost;
  onRename: () => void;
  onDelete: () => void;
}) {
  const extensions = useContext(MainRowExtensions);
  if (extensions === null) throw new Error("Workspace menu mounted outside contributed list");
  const [open, setOpen] = useState(false);
  /** Close first, then act (the rename dialog or the delete confirmation opens on top). */
  const item = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} className="shrink-0">
      <DropdownMenuTrigger>
        {/* No hover pill on this trigger (user: color, not background, should carry the
           hover hint) — feedback is the glyph deepening in light / brightening in dark,
           the session-row ellipsis treatment. Geometry: the same h-7 w-7 square as the
           sibling "+" and the LAST action in the header, flush at GroupHeader's px-1
           inset — which equals the session rows' pr-1, so with the row trigger's 16px
           glyph the dot columns line up with the rows' trailing slot below. */}
        <button
          type="button"
          data-tooltip={S.chat.workspaceMenu}
          aria-label={S.chat.workspaceMenu}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex h-7 w-7 shrink-0 items-center justify-center text-gray-500 transition-colors duration-150 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-100"
        >
          {/* Filled: the stroked dots read too faint at this size. */}
          <MoreHorizontalIcon size={16} filled />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        portal={{ direction: "down", align: "right" }}
        menuClass="w-max min-w-32"
        density="sm"
      >
        {extensions.rows.workspaceEntries.map((entry) => (
          <DropdownMenuItem
            key={entry.id}
            glyph={glyphOf(entry.icon)}
            onSelect={item(() => entry.run(target, host))}
          >
            {entry.label()}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem glyph={ICONS.pencil} onSelect={item(onRename)}>
          {S.chat.renameWorkspace}
        </DropdownMenuItem>
        <DropdownMenuItem glyph={ICONS.trash} danger onSelect={item(onDelete)}>
          {S.chat.deleteWorkspace}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
