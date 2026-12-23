import { useRef, useState } from "react";
import { SquarePenIcon } from "kubai-icons-react/line";
import { MotionList, SidebarMenu } from "@prismshadow/penguin-kit";
import { DRAFTS_GROUP_KEY, LineIcon, S } from "@prismshadow/penguin-web/internal";

import { GroupBlock } from "./main-group-block";
import { DraftRow } from "./main-draft-row";
import { useFadePresence } from "./list-motion";
import type { MainSidebarState } from "./main-sidebar-controller";

export function renderMainListDrafts(scope: MainSidebarState) {
  return <DraftsGroup scope={scope} />;
}

/**
 * The parked drafts' group. It shows while there is a draft and fades out when the last one is
 * sent or discarded, still holding that draft's row as it goes; its rows come and go through a
 * MotionList.
 */
function DraftsGroup({ scope }: { scope: MainSidebarState }) {
  const {
    activeSessionId,
    collapsedGroups,
    setDeletingDraft,
    toggleGroup,
    searching,
    shownDrafts,
    go,
  } = scope;
  const ref = useRef<HTMLDivElement>(null);
  const [lastDrafts, setLastDrafts] = useState(shownDrafts);
  if (shownDrafts.length > 0 && shownDrafts !== lastDrafts) setLastDrafts(shownDrafts);
  const mounted = useFadePresence(ref, shownDrafts.length > 0);
  const drafts = shownDrafts.length > 0 ? shownDrafts : lastDrafts;
  if (!mounted || drafts.length === 0) return null;
  const draftSet = drafts.map((entry) => entry.id).join("\0");
  return (
    <GroupBlock
      ref={ref}
      open={searching || !collapsedGroups.has(DRAFTS_GROUP_KEY)}
      onToggle={() => toggleGroup(DRAFTS_GROUP_KEY)}
      icon={<LineIcon icon={SquarePenIcon} />}
      label={S.chat.draftGroup}
      foldCue
      rows={drafts.length}
    >
      {() => (
        <SidebarMenu compact className="relative">
          <MotionList animate={!searching}>
            {drafts.map((entry) => (
              <DraftRow
                key={entry.id}
                layoutDependency={draftSet}
                entry={entry}
                active={entry.id === activeSessionId}
                onOpen={() => go(`/chat/${entry.id}`)}
                onDelete={() => setDeletingDraft(entry)}
              />
            ))}
          </MotionList>
        </SidebarMenu>
      )}
    </GroupBlock>
  );
}
