import { useEffect, useState } from "react";
import {
  Empty,
  EmptyDescription,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Spinner,
} from "@prismshadow/penguin-kit";
import { ListFailedAlert, S } from "@prismshadow/penguin-web/internal";

import type { MainSidebarState } from "./main-sidebar-controller";
import { SectionHeading, renderMainListHeader } from "./main-list-header";
import { CrossFade } from "./list-motion";
import { AskAhead } from "./ask-ahead";
import { ListNote } from "./list-parts";
import { StickyHeads } from "./sticky-heads";
import { renderMainListDrafts } from "./main-list-drafts";
import { renderMainGroupByAgent } from "./main-group-by-agent";
import { renderMainGroupByWorkspace, type ListSection } from "./main-group-by-workspace";
import { renderMainGroupByTime } from "./main-group-by-time";

/** Whether `on` has held for `ms`. */
function useElapsed(on: boolean, ms: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setElapsed(true), ms);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [on, ms]);
  return on && elapsed;
}

/**
 * The line under a search's matches: still asking, one server gave no answer, or nothing matched,
 * which waits until every server has answered.
 */
function SearchStatus({ scope, hasMatches }: { scope: MainSidebarState; hasMatches: boolean }) {
  const { searchAsking, searchMissing, retrySearch, machineNameOf } = scope;
  // An answer mostly comes within this, and a line that flashed by at each key would only distract.
  const slow = useElapsed(searchAsking, 300);
  if (searchAsking)
    return slow ? (
      <p
        role="status"
        className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground"
      >
        <Spinner aria-hidden />
        <span className="min-w-0 truncate">{S.chat.searchAsking}</span>
      </p>
    ) : null;
  const away = searchMissing.flatMap((id) => machineNameOf(id) ?? []);
  return (
    <div role="status">
      {!hasMatches && (
        <Empty className="p-4">
          <EmptyDescription>{S.chat.searchNoMatches}</EmptyDescription>
        </Empty>
      )}
      {searchMissing.includes(null) && (
        <SidebarMenu compact className="pt-0.5">
          <SidebarMenuItem>
            <SidebarMenuButton size="sm" onClick={retrySearch} className="text-muted-foreground">
              <span className="truncate">{S.chat.searchFailed}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      )}
      {away.length > 0 && <ListNote>{S.chat.searchMachinesAway(S.chat.nameList(away))}</ListNote>}
    </div>
  );
}

/**
 * The session list under quiet headings: the first carries the list's controls, with the parked
 * drafts under it; on several machines each has a section of its own (main-group-by-workspace.tsx).
 */
export function renderMainSessionList(scope: MainSidebarState) {
  const { groupMode, searching, hasSearchMatches, listFailure } = scope;
  // What the grouped list shows: its skeleton while the first page loads, then the groups. A
  // change of either (the groups arriving, another grouping) cross-fades the list as a whole.
  const waiting =
    scope.loading && (groupMode === "agent" ? scope.agents.length : scope.sessions.length) === 0;
  const one = (body: ListSection["body"]): ListSection[] => [
    { key: groupMode, label: S.chat.sessionListByMode[groupMode], body },
  ];
  // The list could not be read: that is said in its place, never that there are no chats. What is
  // known all the same (the conversation in front) stays under it.
  const rowsKnown = scope.sessions.length > 0 && groupMode !== "agent";
  const sections: ListSection[] =
    listFailure !== null && !rowsKnown
      ? one(null)
      : groupMode === "workspace"
        ? renderMainGroupByWorkspace(scope)
        : groupMode === "agent"
          ? one(renderMainGroupByAgent(scope))
          : // Time mode: last day / last month / earlier, bucketed on each conversation's last
            // activity, the same stamp the recency sort reads. Empty buckets are dropped.
            one(renderMainGroupByTime(scope));
  const [first, ...rest] = sections;
  // A switch of the grouping, or the groups arriving, cross-fades each section's body.
  const swapKey = `${groupMode}:${listFailure !== null ? "failed" : waiting ? "waiting" : "groups"}`;
  return (
    // The rows and headings drop parts by the list's own width (the sidebar's edge can be
    // dragged), not the viewport's.
    <div data-session-list="" className="@container/session-list" {...scope.reorder.props}>
      <StickyHeads heldRef={scope.heldRef} />
      <AskAhead />
      {/* Each section is its own box, so the next heading pushes this one out: over the window
          material two pinned at once would show through each other. The space between sections is the
          box's padding, so a heading at rest sits where its box starts. */}
      <div>
        {renderMainListHeader(scope, first?.label || S.chat.sessionListByMode[groupMode])}
        {/* Parked draft conversations (unsent new chats, newest first): above every grouping —
            they belong to no Agent or Workspace until sent. Hidden entirely while there are
            none; the search filter applies to their titles too. */}
        {renderMainListDrafts(scope)}
        <CrossFade swapKey={swapKey}>
          {listFailure !== null && <ListFailedAlert failure={listFailure} />}
          {first?.body}
        </CrossFade>
      </div>
      {rest.map((section) => (
        <div key={section.key} className="pt-3">
          <SectionHeading label={section.label} />
          <CrossFade swapKey={swapKey}>{section.body}</CrossFade>
        </div>
      ))}

      {searching && <SearchStatus scope={scope} hasMatches={hasSearchMatches} />}
    </div>
  );
}
