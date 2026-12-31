/**
 * The Settings pages other modules contributed (`SettingsModule.sections`), recorded at boot. Each
 * keeps the module that contributed it, whose server half decides whether the page is there.
 */
import type { SettingsSectionCode, SettingsSectionData } from "@prismshadow/penguin-web-plugin";
import { contributionShown } from "@prismshadow/penguin-web/internal";

export interface ContributedSection {
  data: SettingsSectionData;
  code: SettingsSectionCode;
  /** The contributing module. */
  from: string;
}

let sections: readonly ContributedSection[] = [];
let cachedShown: readonly ContributedSection[] = [];

/** The settings module's side, at boot. Of two pages with one key the first keeps it. */
export function setContributedSections(next: readonly ContributedSection[]): void {
  const seen = new Map<string, string>();
  sections = next.filter((section) => {
    const first = seen.get(section.data.key);
    if (first === undefined) {
      seen.set(section.data.key, section.from);
      return true;
    }
    console.warn(
      `${section.from}: a Settings page keyed "${section.data.key}" is already contributed by ${first}; this one is dropped`,
    );
    return false;
  });
  cachedShown = [];
}

export function contributedSections(): readonly ContributedSection[] {
  return sections;
}

/**
 * The contributed pages drawn now: those whose module's server half runs, or needs none.
 * Returns the previous array reference when the visible list is unchanged so callers' memos hit.
 */
export function shownSections(): readonly ContributedSection[] {
  const next = sections.filter((section) => contributionShown(section.from));
  if (
    next.length === cachedShown.length &&
    next.every((section, i) => section === cachedShown[i])
  ) {
    return cachedShown;
  }
  cachedShown = next;
  return cachedShown;
}
