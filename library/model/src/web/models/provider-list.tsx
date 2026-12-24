/**
 * The Models page's list: the default models first, then the providers that can be used now, then
 * those that are not connected yet, their favourites in view and the rest behind one row. Each row
 * is a mark, a name and how many models it has, or how many a search found there. A row drags within
 * its own part.
 */
import type { DragEvent } from "react";
import {
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SortableDropLine,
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

/** What a row needs to be dragged, and the edge a drop would land on. */
export interface RowDrag {
  props: Partial<
    Record<
      "onDragStart" | "onDragEnd" | "onDragOver" | "onDragLeave" | "onDrop",
      (e: DragEvent) => void
    >
  > & { draggable?: boolean };
  drop: "above" | "below" | null;
}

export function ProviderList({
  sections,
  shown,
  onChoose,
  matches,
  folded,
  onFold,
  dragOf,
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
  dragOf: (id: string, part: "usable" | "open" | "rest") => RowDrag;
}) {
  const entry = (group: Group, part: "usable" | "open" | "rest") => {
    const { id, label } = group.provider;
    const drag = dragOf(id, part);
    return (
      <SidebarMenuItem key={id} data-group={id} {...drag.props}>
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
        {drag.drop && <SortableDropLine edge={drag.drop} />}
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
    <div className="flex flex-col gap-2">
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
