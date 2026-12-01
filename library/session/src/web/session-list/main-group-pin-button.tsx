import { PinIcon } from "@prismshadow/penguin-ui/icons";
import { ICON_SIZE } from "@prismshadow/penguin-ui/primitives";
import { S } from "@prismshadow/penguin-web/internal";

export function GroupPinButton({ pinned, onToggle }: { pinned: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      data-tooltip={pinned ? S.nav.unpinGroup : S.nav.pinGroup}
      aria-label={S.nav.pinGroup}
      aria-pressed={pinned}
      onClick={onToggle}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-[opacity,background-color,color] duration-150 hover:bg-fg/7 hover:text-fg ${
        pinned
          ? "text-fg-muted"
          : "text-fg-subtle opacity-0 focus-visible:opacity-100 group-hover/header:opacity-100 group-focus-within/header:opacity-100 [@media(hover:none)]:opacity-100"
      }`}
    >
      <PinIcon size={ICON_SIZE.groupHeaderAction} />
    </button>
  );
}
