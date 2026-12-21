/** The heroes of the Settings route's pages: a category's own, and a sub-page's. */
import type { ReactNode } from "react";
import {
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
} from "@prismshadow/penguin-kit";
import { S, useAuth, type SettingsCategoryKey } from "@prismshadow/penguin-web/internal";
import { PageIconMark } from "./settings-kit";
import { AccountPicture, categoryTitle } from "./settings-sidebar";

/** The hero of a category's own page: its icon, its name and what it holds. */
export function CategoryHero({
  category,
  children,
}: {
  category: SettingsCategoryKey;
  /** A control under the description (a machine picker). */
  children?: ReactNode;
}) {
  const { user } = useAuth();
  const copy = S.settingsPage.categories[category];
  const account = category === "account";
  return (
    <SettingsHero>
      <SettingsHeroMedia>
        {account ? <AccountPicture size="lg" className="size-16" /> : <PageIconMark name={category} box={56} />}
      </SettingsHeroMedia>
      <SettingsHeroTitle>
        {account ? (user?.displayName ?? user?.userId ?? copy.title) : categoryTitle(category)}
      </SettingsHeroTitle>
      <SettingsHeroDescription>{copy.description}</SettingsHeroDescription>
      {children}
    </SettingsHero>
  );
}

/** The hero of a sub-page: its own mark, name and line. */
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
    <SettingsHero>
      <SettingsHeroMedia>{media}</SettingsHeroMedia>
      <SettingsHeroTitle>{title}</SettingsHeroTitle>
      {description !== undefined && description !== null && (
        <SettingsHeroDescription>{description}</SettingsHeroDescription>
      )}
      {children}
    </SettingsHero>
  );
}
