/**
 * A parked draft in the sidebar: a conversation's row (the kit's `SidebarMenuButton`) with its
 * one action, discard, as the row's `SidebarMenuAction` on hover and focus and in its right-click
 * menu, where every other row of the list has it. It is a `MotionItem`
 * of the drafts' list, so it fades in and out instead of popping.
 */
import type { Ref } from "react";
import { TrashIcon } from "kubai-icons-react/line";
import {
  ContextMenuTrigger,
  MotionItem,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@prismshadow/penguin-kit";
import { LineIcon, ROW_MENU_MARK, RowContextMenu, S } from "@prismshadow/penguin-web/internal";

import { draftSessionTitle, type DraftSessionEntry } from "../chat";
import { ICON_BOX } from "./list-parts";
import { draftMenu } from "./menus";

export function DraftRow({
  ref,
  layoutDependency,
  entry,
  active,
  onOpen,
  onDelete,
}: {
  /** The row's element, for the list's MotionList. */
  ref?: Ref<HTMLElement>;
  layoutDependency?: string;
  entry: DraftSessionEntry;
  active: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const title = draftSessionTitle(entry) || S.chat.draftUntitled;
  return (
    <RowContextMenu getItems={() => draftMenu({ onDelete })}>
      <MotionItem
        ref={ref}
        {...(layoutDependency === undefined ? {} : ({ layoutDependency } as object))}
        render={<SidebarMenuItem />}
      >
        <ContextMenuTrigger
          render={
            <SidebarMenuButton
              size="compact"
              data-draft-id={entry.id}
              isActive={active}
              aria-current={active ? "page" : undefined}
              className={ROW_MENU_MARK}
              onClick={onOpen}
            />
          }
        >
          {/* One icon in, under the group's name, as a conversation's row. A cut title ends in an
              ellipsis; the kit's button carries it whole as its title. */}
          <span aria-hidden className="shrink-0" style={ICON_BOX} />
          <span className="min-w-0 flex-1 truncate">{title}</span>
        </ContextMenuTrigger>
        <SidebarMenuAction showOnHover aria-label={S.chat.deleteDraft} onClick={onDelete}>
          <LineIcon icon={TrashIcon} />
        </SidebarMenuAction>
      </MotionItem>
    </RowContextMenu>
  );
}
