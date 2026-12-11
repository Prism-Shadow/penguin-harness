import { SquarePenIcon } from "kubai-icons-react/line";
import { SidebarMenu } from "@prismshadow/penguin-kit";
import { DRAFTS_GROUP_KEY, LineIcon, S } from "@prismshadow/penguin-web/internal";

import { GroupBlock } from "./main-group-block";
import { DraftRow } from "./main-draft-row";
import type { MainSidebarState } from "./main-sidebar-controller";

export function renderMainListDrafts(scope: MainSidebarState) {
  const {
    activeSessionId,
    collapsedGroups,
    setDeletingDraft,
    toggleGroup,
    searching,
    shownDrafts,
    go,
  } = scope;
  return (
    shownDrafts.length > 0 && (
      <GroupBlock
        open={searching || !collapsedGroups.has(DRAFTS_GROUP_KEY)}
        onToggle={() => toggleGroup(DRAFTS_GROUP_KEY)}
        icon={<LineIcon icon={SquarePenIcon} />}
        label={S.chat.draftGroup}
        count={shownDrafts.length}
      >
        {() => (
          <SidebarMenu>
            {shownDrafts.map((entry) => (
              <DraftRow
                key={entry.id}
                entry={entry}
                active={entry.id === activeSessionId}
                onOpen={() => go(`/chat/${entry.id}`)}
                onDelete={() => setDeletingDraft(entry)}
              />
            ))}
          </SidebarMenu>
        )}
      </GroupBlock>
    )
  );
}
