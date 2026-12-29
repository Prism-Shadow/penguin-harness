/**
 * The tops of the Settings route's pages: a category's own (its large icon, which plays its motion
 * once as the page is entered, beside its name) and a sub-page's, which is the same with a line of
 * its own.
 */
import type { ReactElement, ReactNode } from "react";
import { useLocation } from "react-router";
import {
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
} from "@prismshadow/penguin-kit";
import { S, useAuth, type SettingsCategoryKey } from "@prismshadow/penguin-web/internal";
import { PageIconEntrance, PageIconHero } from "./settings-kit";
import { pageEntry } from "./settings-runtime";
import { pageTitle } from "./page-title";
import { SettingsTrail } from "./settings-trail";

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
  const isAdmin = useAuth().user?.isAdmin === true;
  // pb-1: the title sits about 54px over the first section's heading, as in the reference.
  return (
    <SettingsHero className="pb-1">
      <SettingsHeroMedia>
        <PageIconHero name={category} entry={pageEntry(pathname, key)} />
      </SettingsHeroMedia>
      <SettingsHeroTitle>{pageTitle(S, category, isAdmin)}</SettingsHeroTitle>
      {children !== undefined && <div className="pt-2">{children}</div>}
    </SettingsHero>
  );
}

/**
 * The top of a sub-page, the same as a category's: its icon, which plays once as the page is
 * entered, and its name, with a line under them where the page has something to say; and its trail
 * in the pane's top bar.
 */
export function SubPageHero({
  icon,
  title,
  description,
  children,
}: {
  /**
   * The page's drawing, by its name in the page icons (settings-kit.tsx), or a picture of its own
   * in a 40px box (a plugin's icon), which comes in as a whole.
   */
  icon: string | ReactElement;
  title: ReactNode;
  description?: ReactNode;
  /** A mark of the page's own under its line (a plugin's version). */
  children?: ReactNode;
}) {
  const { key, pathname } = useLocation();
  const entry = pageEntry(pathname, key);
  return (
    <SettingsHero className="pb-1">
      <SettingsHeroMedia>
        {typeof icon === "string" ? (
          <PageIconHero name={icon} entry={entry} />
        ) : (
          <PageIconEntrance entry={entry}>{icon}</PageIconEntrance>
        )}
      </SettingsHeroMedia>
      <SettingsHeroTitle>{title}</SettingsHeroTitle>
      {description !== undefined && description !== null && (
        <SettingsHeroDescription>{description}</SettingsHeroDescription>
      )}
      {children !== undefined && children !== null && (
        <div className="flex flex-wrap gap-2 pt-1">{children}</div>
      )}
      <SettingsTrail title={title} />
    </SettingsHero>
  );
}
