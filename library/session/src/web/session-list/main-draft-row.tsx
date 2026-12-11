/**
 * A parked draft in the sidebar: a conversation's row (the kit's `SidebarMenuButton`) with its
 * one action, discard, as the row's `SidebarMenuAction` on hover and focus.
 */
import { TrashIcon } from "kubai-icons-react/line";
import { SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from "@prismshadow/penguin-kit";
import { LineIcon, S, Truncated } from "@prismshadow/penguin-web/internal";

import { draftSessionTitle, type DraftSessionEntry } from "../chat";

export function DraftRow({
  entry,
  active,
  onOpen,
  onDelete,
}: {
  entry: DraftSessionEntry;
  active: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const title = draftSessionTitle(entry) || S.chat.draftUntitled;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active}
        // Same truncated-title scroll reveal as the session rows (#309).
        data-title-reveal
        aria-current={active ? "page" : undefined}
        onClick={onOpen}
      >
        <Truncated scrollReveal text={title} className="min-w-0 flex-1" />
      </SidebarMenuButton>
      <SidebarMenuAction showOnHover aria-label={S.chat.deleteDraft} onClick={onDelete}>
        <LineIcon icon={TrashIcon} />
      </SidebarMenuAction>
    </SidebarMenuItem>
  );
}
