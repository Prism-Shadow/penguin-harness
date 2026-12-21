import { Empty, EmptyDescription } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

import type { MainSidebarState } from "./main-sidebar-controller";
import { SectionHeading, renderMainListHeader } from "./main-list-header";
import { CrossFade } from "./list-motion";
import { StickyHeads } from "./sticky-heads";
import { renderMainListDrafts } from "./main-list-drafts";
import { renderMainGroupByAgent } from "./main-group-by-agent";
import { renderMainGroupByWorkspace, type ListSection } from "./main-group-by-workspace";
import { renderMainGroupByTime } from "./main-group-by-time";

/**
 * The session list: sections under quiet headings. The first heading carries the list's controls
 * (main-list-header.tsx) and the parked drafts sit right under it; the later sections' headings
 * are labels alone. Workspace grouping cuts the folders by machine or by the directory they live
 * in (main-group-by-workspace.tsx); the Agent and time groupings are one section named for the
 * grouping.
 */
export function renderMainSessionList(scope: MainSidebarState) {
  const { groupMode, groupPagerRow, searching, hasSearchMatches } = scope;
  // What the grouped list shows: its skeleton while the first page loads, then the groups. A
  // change of either (the groups arriving, another grouping) cross-fades the list as a whole.
  const waiting =
    scope.loading && (groupMode === "agent" ? scope.agents.length : scope.sessions.length) === 0;
  const one = (body: ListSection["body"]): ListSection[] => [
    { key: groupMode, label: S.chat.sessionListByMode[groupMode], title: null, body },
  ];
  const sections: ListSection[] =
    groupMode === "workspace"
      ? renderMainGroupByWorkspace(scope)
      : groupMode === "agent"
        ? one(renderMainGroupByAgent(scope))
        : // Time mode: last day / last month / earlier, bucketed on each conversation's last
          // activity, the same stamp the recency sort reads. Empty buckets are dropped, and there
          // are at most three, so this mode never paginates its groups.
          one(renderMainGroupByTime(scope));
  const [first, ...rest] = sections;
  // A switch of the grouping, or the groups arriving, cross-fades each section's body.
  const swapKey = `${groupMode}:${waiting ? "waiting" : "groups"}`;
  return (
    // The rows and headings drop parts by the list's own width (the sidebar's edge can be
    // dragged), not the viewport's.
    <div className="@container/session-list">
      <StickyHeads />
      {/* Each section is its own box, so its heading sticks only while its folders are on screen
          and the next heading pushes it out rather than piling over it (a heading's fill is
          see-through over the window material, so two pinned at once would show through each
          other). The space between sections is the box's padding, not the heading's margin, so
          a heading at rest sits where its box starts. */}
      <div>
        {renderMainListHeader(scope, { label: first?.label ?? "", title: first?.title ?? null })}
        {/* Parked draft conversations (unsent new chats, newest first): above every grouping —
            they belong to no Agent or Workspace until sent. Hidden entirely while there are
            none; the search filter applies to their titles too. */}
        {renderMainListDrafts(scope)}
        <CrossFade swapKey={swapKey}>{first?.body}</CrossFade>
      </div>
      {rest.map((section) => (
        <div key={section.key} className="pt-3">
          {section.label !== "" && <SectionHeading label={section.label} title={section.title} />}
          <CrossFade swapKey={swapKey}>{section.body}</CrossFade>
        </div>
      ))}
      {groupMode !== "time" ? groupPagerRow() : null}

      {/* Quiet no-match line: the search is live and nothing — drafts included — hit. */}
      {searching && !hasSearchMatches && (
        <Empty className="p-4">
          <EmptyDescription>{S.chat.searchNoMatches}</EmptyDescription>
        </Empty>
      )}
    </div>
  );
}
