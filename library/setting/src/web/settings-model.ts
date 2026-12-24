/**
 * What the Settings route's sidebar, page and search share about this viewer: who they are, the
 * contributed pages drawn now, and so which categories they have. The rule itself is the Web App's
 * (lib/settings-categories.ts); this reads its inputs from the live app.
 */
import { useMemo } from "react";
import {
  useAuth,
  useModuleGates,
  visibleSettingsGroups,
  oldPageOpen,
  pageOfPart,
  type SettingsCategoryKey,
  type SettingsPageKey,
  type SettingsViewer,
} from "@prismshadow/penguin-web/internal";
import { shownSections, type ContributedSection } from "./contributed-sections";

export interface SettingsModel {
  viewer: SettingsViewer;
  /** The contributed pages drawn now (their module's server half runs). */
  contributed: readonly ContributedSection[];
  /** This viewer's pages in sidebar groups, and flat. */
  groups: ReturnType<typeof visibleSettingsGroups>;
  categories: readonly SettingsPageKey[];
  /** The categories contributed pages ask to join: an old name finds its page while one is there. */
  brought: ReadonlySet<string>;
}

/** Whether a contributed page is this viewer's to see. */
export function contributedVisible(section: ContributedSection, viewer: SettingsViewer): boolean {
  const { visibility, category } = section.data;
  if (visibility === "admin" && !viewer.isAdmin) return false;
  // On an old page that was not this viewer's, it was not theirs either.
  return category === undefined || oldPageOpen(category, viewer);
}

/** The categories the pages contributed for this viewer ask to join. */
export function broughtBy(
  sections: readonly ContributedSection[],
  viewer: SettingsViewer,
): ReadonlySet<string> {
  return new Set(
    sections.flatMap((s) =>
      s.data.category === undefined || !contributedVisible(s, viewer) ? [] : [s.data.category],
    ),
  );
}

/** Whether a contributed page is on `category`'s, by the category it asked for (an old name). */
function joins({ data }: ContributedSection, category: string): boolean {
  if (data.category === undefined) return false;
  return pageOfPart(data.category as SettingsCategoryKey, data.key) === category;
}

/** The contributed pages a category's page draws after its own cards, in their order. */
export function contributedIn(
  category: string,
  sections: readonly ContributedSection[],
  viewer: SettingsViewer,
): ContributedSection[] {
  return sections
    .filter((s) => joins(s, category) && contributedVisible(s, viewer))
    .sort((a, b) => a.data.order - b.data.order);
}

export function useSettingsModel(): SettingsModel {
  const { user, sessionVia } = useAuth();
  const isAdmin = user?.isAdmin === true;
  // A contributed page is there while its module's server half runs; the gates re-render this.
  useModuleGates();
  const contributed = shownSections();
  return useMemo(() => {
    const viewer: SettingsViewer = { isAdmin, sessionVia };
    const groups = visibleSettingsGroups(viewer);
    return {
      viewer,
      contributed,
      groups,
      categories: groups.flatMap((g) => g.categories),
      brought: broughtBy(contributed, viewer),
    };
  }, [isAdmin, sessionVia, contributed]);
}
