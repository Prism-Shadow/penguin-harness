import { DropdownMenuShortcut } from "@prismshadow/penguin-kit";
import { useShortcutLabel, type CommandId } from "@prismshadow/penguin-web/internal";

/** A menu row's shortcut: the keys bound to its command, as the platform writes them. */
export function ShortcutKeys({ id }: { id: CommandId }) {
  const keys = useShortcutLabel(id);
  return keys === null ? null : <DropdownMenuShortcut>{keys}</DropdownMenuShortcut>;
}
