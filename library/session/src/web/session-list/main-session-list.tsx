import { Collapsible, CollapsibleContent, Empty, EmptyDescription } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

import type { MainSidebarState } from "./main-sidebar-controller";
import { renderMainListHeader } from "./main-list-header";
import { CrossFade } from "./list-motion";
import { StickyHeads } from "./sticky-heads";
import { renderMainListDrafts } from "./main-list-drafts";
import { renderMainGroupByAgent } from "./main-group-by-agent";
import { renderMainGroupByWorkspace } from "./main-group-by-workspace";
import { renderMainGroupByTime } from "./main-group-by-time";
export function renderMainSessionList(scope: MainSidebarState) {
  const { groupMode, searchOpen, groupPagerRow, searching, hasSearchMatches } = scope;
  // What the grouped list shows: its skeleton while the first page loads, then the groups. A
  // change of either (the groups arriving, another grouping) cross-fades the list as a whole.
  const waiting =
    scope.loading && (groupMode === "agent" ? scope.agents.length : scope.sessions.length) === 0;
  return (
    <Collapsible
      // The rows and group heads drop parts by the list's own width (the sidebar's edge can
      // be dragged), not the viewport's: a marked row's time and a group head's count.
      className="@container/session-list"
      open={!scope.listFolded || searchOpen}
      onOpenChange={(open) => scope.setListFolded(!open)}
    >
      {/* The list's header: its label and the controls (icon + tooltip family) — search, list
              options (grouping + sort radios), and the mode-dependent create button. The label
              names the grouping and is the whole list's fold. */}
      {renderMainListHeader(scope)}
      <StickyHeads />
      <CollapsibleContent>
        {/* Parked draft conversations (unsent new chats, newest first): pinned above both
          grouping modes — they belong to no Agent or Workspace until sent. Hidden
          entirely while there are none; the search filter applies to their titles too. */}
        {renderMainListDrafts(scope)}

        {/* The grouped list, one piece per grouping: a switch of the grouping remounts it, and
              the regrouped list cross-fades in as a whole. */}
        <CrossFade swapKey={`${groupMode}:${waiting ? "waiting" : "groups"}`}>
          {renderMainGroupByAgent(scope)}
          {groupMode === "agent" ? groupPagerRow() : null}
          {renderMainGroupByWorkspace(scope)}
          {groupMode === "workspace" ? groupPagerRow() : null}

          {/* Time mode: last day / last month / earlier, bucketed on each conversation's last
          activity — the same stamp the rows' compact timestamps and the recency sort read,
          so a row can never sit under a bucket its own timestamp contradicts. Empty buckets
          are dropped, and there are at most three, so this mode never paginates its groups.
          The buckets span every Agent and every Workspace: a bucket's "More" only reveals
          further rows already shown in it, while fetching the next page happens once for the
          whole Project, below. */}
          {renderMainGroupByTime(scope)}
        </CrossFade>

        {/* Quiet no-match line: the search is live and nothing — drafts included — hit. */}
        {searching && !hasSearchMatches && (
          <Empty className="p-4">
            <EmptyDescription>{S.chat.searchNoMatches}</EmptyDescription>
          </Empty>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
