/**
 * What the older sidebar draws its groups with: the grouping modes' and sort modes' glyphs, the
 * list's line icon, and the group pager in the sidebar's words.
 */
import { GlyphIcon, ICONS, ICON_SIZE, Pager } from "@prismshadow/penguin-ui";
import type { GroupMode } from "../components/ui/group-list";
import { S } from "../lib/strings";
import type { SessionSortMode } from "../lib/session-order";

/** The grouped lists' line icon: GlyphIcon at the nav-row rung, which is what these rows are. */
export function Icon({ d, size = ICON_SIZE.navRow }: { d: string; size?: number }) {
  return <GlyphIcon d={d} size={size} />;
}

/**
 * Leading glyph per grouping mode — the one place these are chosen, read by both the
 * two-icon toggle below and the sidebar's list-options menu, so a row and its toggle can
 * never end up wearing different icons for the same mode. Each glyph names the thing the
 * list is grouped *into*: a folder for Workspaces, the agent glyph for Agents. Time uses the
 * calendar, deliberately not the clock: that glyph already names the recency SORT one section
 * below in the same menu, and two rows wearing one mark would read as one setting.
 */
export const GROUP_MODE_ICONS: Record<GroupMode, string> = {
  workspace: ICONS.folder,
  agent: ICONS.robot,
  time: ICONS.calendar,
};

/**
 * Leading glyph per sort mode, distinguishing what actually decides the order rather than
 * decorating the rows: a clock for recency, and the opposed arrows of the drag that
 * produces a manual order.
 */
export const SORT_MODE_ICONS: Record<SessionSortMode, string> = {
  recent: ICONS.clock,
  manual: ICONS.arrowUpDown,
};

/**
 * The pager under the sidebar's grouped list (it renders at most SIDEBAR_GROUP_PAGE_SIZE groups
 * per page): the package's compact `Pager`, in words that say it steps through groups rather than
 * pages of rows. Rendered only by callers that already know there is more than one page.
 */
export function GroupPager({
  page,
  pageCount,
  onChange,
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}) {
  return (
    <Pager
      page={page}
      pageCount={pageCount}
      onChange={onChange}
      previousLabel={S.chat.prevGroupPage}
      nextLabel={S.chat.nextGroupPage}
      readoutLabel={S.chat.groupPagePosition(page + 1, pageCount)}
      className="mt-1"
    />
  );
}
