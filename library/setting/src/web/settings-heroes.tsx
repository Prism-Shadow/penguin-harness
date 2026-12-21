/**
 * The tops of the Settings route's pages: a category's own (its large icon, which plays its motion
 * once as the page is entered, beside its name) and a sub-page's (its own mark, name and line).
 */
import type { ReactNode } from "react";
import { useLocation } from "react-router";
import {
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
} from "@prismshadow/penguin-kit";
import type { SettingsCategoryKey } from "@prismshadow/penguin-web/internal";
import { PageIconHero } from "./settings-kit";
import { pageEntry } from "./settings-runtime";
import { categoryTitle } from "./settings-sidebar";

/** The top of a category's own page: its icon and its name. */
export function CategoryHero({
  category,
  children,
}: {
  category: SettingsCategoryKey;
  /** A control under the title (a machine picker). */
  children?: ReactNode;
}) {
  const { key, pathname } = useLocation();
  // pb-1: the title sits about 54px over the first section's heading, as in the reference.
  return (
    <SettingsHero className="pb-1">
      <SettingsHeroMedia>
        <PageIconHero name={category} entry={pageEntry(pathname, key)} />
      </SettingsHeroMedia>
      <SettingsHeroTitle>{categoryTitle(category)}</SettingsHeroTitle>
      {children !== undefined && <div className="col-start-2 pt-2">{children}</div>}
    </SettingsHero>
  );
}

/** The top of a sub-page: its own mark, name and line. */
export function SubPageHero({
  media,
  title,
  description,
  children,
}: {
  media: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <SettingsHero className="pb-1">
      <SettingsHeroMedia>{media}</SettingsHeroMedia>
      <SettingsHeroTitle>{title}</SettingsHeroTitle>
      {description !== undefined && description !== null && (
        <SettingsHeroDescription>{description}</SettingsHeroDescription>
      )}
      {children !== undefined && children !== null && (
        <div className="col-start-2 flex flex-wrap gap-2 pt-1">{children}</div>
      )}
    </SettingsHero>
  );
}
