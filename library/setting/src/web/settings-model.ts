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
  NEW_SETTINGS,
  oldPageOpen,
  pageOfPart,
  type SettingsCategoryKey,
  type SettingsContributions,
  type SettingsViewer,
} from "@prismshadow/penguin-web/internal";
import { shownSections, type ContributedSection } from "./contributed-sections";

export interface SettingsModel {
  viewer: SettingsViewer;
  /** The contributed pages drawn now (their module's server half runs). */
  contributed: readonly ContributedSection[];
  /** This viewer's categories in sidebar groups, and flat. */
  groups: ReturnType<typeof visibleSettingsGroups>;
  categories: readonly SettingsCategoryKey[];
  /** The categories contributed pages ask to join: an old name finds its page while one is there. */
  brought: ReadonlySet<string>;
}

/** Whether a contributed page is this viewer's to see. */
export function contributedVisible(section: ContributedSection, viewer: SettingsViewer): boolean {
  const { visibility, category } = section.data;
  if (visibility === "admin" && !viewer.isAdmin) return false;
  // On an old page that was not this viewer's, it was not theirs either.
  return !NEW_SETTINGS || category === undefined || oldPageOpen(category, viewer);
}

/** What the contributions bring to the category rule, for this viewer. */
export function contributionsOf(
  sections: readonly ContributedSection[],
  viewer: SettingsViewer,
): SettingsContributions {
  const mine = sections.filter((s) => contributedVisible(s, viewer));
  return {
    categories: new Set(
      mine.flatMap((s) => (s.data.category === undefined ? [] : [s.data.category])),
    ),
    // A page with no category lands in Settings › Plugins: a plugin page's part, or a page of its own.
    personalPluginParts: mine.some((s) => s.data.category === undefined),
  };
}

/** Whether a contributed page is on `category`'s, by the category it asked for (an old name). */
function joins({ data }: ContributedSection, category: string): boolean {
  if (data.category === undefined || !NEW_SETTINGS) return data.category === category;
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
    const brings = contributionsOf(contributed, viewer);
    const groups = visibleSettingsGroups(viewer, brings);
    return {
      viewer,
      contributed,
      groups,
      categories: groups.flatMap((g) => g.categories),
      brought: brings.categories,
    };
  }, [isAdmin, sessionVia, contributed]);
}
