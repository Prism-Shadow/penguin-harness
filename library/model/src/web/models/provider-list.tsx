/**
 * The Models page's list: the default models first, then the providers that can be used now, then
 * those that are not connected yet, their favourites in view and the rest behind one row. Each row
 * is a mark, a name and how many models it has, or how many a search found there. A row drags within
 * its own part.
 */
import {
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useReorder,
} from "@prismshadow/penguin-kit";
import { ChevronRightIcon, ListChecksIcon, SearchIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import type { ModelProviderInfo } from "../../model-catalog/index";
import { ProviderMark } from "../brand-mark";
import { DEFAULTS_VIEW, type ProviderSections } from "./chosen-provider";

interface Group {
  provider: ModelProviderInfo;
  rows: readonly unknown[];
}

const ROW = "[data-group]";

export function ProviderList({
  sections,
  shown,
  onChoose,
  matches,
  folded,
  onFold,
  onReorder,
  favourite,
}: {
  sections: ProviderSections<Group>;
  /** The entry on screen: a provider's id, DEFAULTS_VIEW, or null for a search's whole answer. */
  shown: string | null;
  /** Null asks for all matches. */
  onChoose: (entry: string | null) => void;
  /** While a search runs, how many models it found; the default models then step aside. */
  matches: number | null;
  folded: boolean;
  onFold: () => void;
  /** A row was let go right after `beside`, or right before it; null where the order stands. */
  onReorder: ((id: string, beside: string, after: boolean) => void) | null;
  favourite: (id: string) => boolean;
}) {
  const reorder = useReorder({
    itemAt: (target) => (onReorder ? target.closest<HTMLElement>(ROW) : null),
    // What is connected stands above what isn't, whatever the order says. Of what isn't, the
    // favourites come first, and one that stopped being one would leave the list for the fold.
    among: (item) =>
      [...item.parentElement!.querySelectorAll<HTMLElement>(ROW)].filter(
        (row) => row.dataset.part === item.dataset.part,
      ),
    onReorder: ({ item, beside, after }) =>
      onReorder?.(item.dataset.group!, beside.dataset.group!, after),
  });
  const entry = (group: Group, part: "usable" | "open" | "rest") => {
    const { id, label } = group.provider;
    return (
      <SidebarMenuItem
        key={id}
        data-group={id}
        data-part={part === "open" && !favourite(id) ? "rest" : part}
      >
        <SidebarMenuButton
          size="compact"
          isActive={shown === id}
          aria-current={shown === id || undefined}
          onClick={() => onChoose(id)}
        >
          <ProviderMark id={id} label={label} />
          <span>{label}</span>
        </SidebarMenuButton>
        {group.rows.length > 0 && (
          <SidebarMenuBadge aria-label={S.models.modelCount(group.rows.length)}>
            {group.rows.length}
          </SidebarMenuBadge>
        )}
      </SidebarMenuItem>
    );
  };
  const part = (key: "usable" | "open", label: string, more?: React.ReactNode) =>
    (sections[key].length > 0 || more) && (
      <section aria-label={label}>
        <SidebarGroupLabel render={<h2 />}>{label}</SidebarGroupLabel>
        <SidebarMenu compact>
          {sections[key].map((g) => entry(g, key))}
          {more}
        </SidebarMenu>
      </section>
    );
  return (
    <div className="flex flex-col gap-2" {...reorder.props}>
      <SidebarMenu compact>
        <SidebarMenuItem>
          {matches === null ? (
            <SidebarMenuButton
              size="compact"
              isActive={shown === DEFAULTS_VIEW}
              aria-current={shown === DEFAULTS_VIEW || undefined}
              onClick={() => onChoose(DEFAULTS_VIEW)}
            >
              <ListChecksIcon />
              <span>{S.models.defaultsEntry}</span>
            </SidebarMenuButton>
          ) : (
            <>
              <SidebarMenuButton
                size="compact"
                isActive={shown === null}
                aria-current={shown === null || undefined}
                onClick={() => onChoose(null)}
              >
                <SearchIcon />
                <span>{S.models.allMatches}</span>
              </SidebarMenuButton>
              <SidebarMenuBadge aria-label={S.models.modelCount(matches)}>
                {matches}
              </SidebarMenuBadge>
            </>
          )}
        </SidebarMenuItem>
      </SidebarMenu>
      {part("usable", S.models.usableNow)}
      {part(
        "open",
        S.models.notConnectedYet,
        sections.rest.length > 0 && (
          <>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="compact"
                data-slot="fold"
                aria-expanded={!folded}
                onClick={onFold}
              >
                <ChevronRightIcon
                  className={folded ? "motion-chevron" : "motion-chevron rotate-90"}
                />
                <span>{S.models.foldedGroups(sections.rest.length)}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            {!folded && sections.rest.map((g) => entry(g, "rest"))}
          </>
        ),
      )}
    </div>
  );
}
