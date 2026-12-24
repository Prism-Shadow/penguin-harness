/**
 * The eight pages of Settings (settings-map.ts), one folder each: `page.tsx` draws it, `strings.ts`
 * has its texts and `search.ts` what the search finds on it. This file only says which component is
 * which page; what a page shows, and in what order, is its own folder's.
 */
import type { ComponentType, ReactNode } from "react";
import type { SettingsPageKey } from "@prismshadow/penguin-web/internal";
import { CategoryHero } from "../settings-heroes";
import { AccessPage, AccessSubPage, PLACES as ACCESS_PLACES } from "./access/page";
import { AccountPage } from "./account/page";
import { AppearancePage, AppearanceSubPage, SUB_PAGES as APPEARANCE_SUB } from "./appearance/page";
import { ChatPage } from "./chat/page";
import { ContributedRest } from "./contributed";
import { GeneralPage } from "./general/page";
import { KeyboardPage } from "./keyboard/page";
import type { PageProps } from "./page";
import { ServerPage } from "./server/page";
import {
  PLACES as STORAGE_PLACES,
  StoragePage,
  StorageSubPage,
  SUB_PAGES as STORAGE_SUB,
} from "./storage/page";

interface Entry {
  Page: ComponentType<PageProps>;
  /** The contributed parts the page places itself, by key. */
  places?: readonly string[];
  /** Its own sub-pages, with their tops, and whether a path is one of them. */
  SubPage?: ComponentType<PageProps>;
  isSubPage?: (sub: readonly string[], props: PageProps) => boolean;
}

const PAGES: Readonly<Record<SettingsPageKey, Entry>> = {
  appearance: {
    Page: AppearancePage,
    SubPage: AppearanceSubPage,
    isSubPage: (sub) => sub.length === 1 && APPEARANCE_SUB.includes(sub[0]!),
  },
  chat: { Page: ChatPage },
  keyboard: { Page: KeyboardPage },
  account: { Page: AccountPage },
  access: {
    Page: AccessPage,
    places: ACCESS_PLACES,
    SubPage: AccessSubPage,
    // A sandbox backend's package; which ones there are is known once the plugin library is read.
    isSubPage: (_, { model }) => model.viewer.isAdmin,
  },
  storage: {
    Page: StoragePage,
    places: STORAGE_PLACES,
    SubPage: StorageSubPage,
    isSubPage: (sub) => sub.length === 1 && STORAGE_SUB.includes(sub[0]!),
  },
  server: { Page: ServerPage },
  general: { Page: GeneralPage },
};

export function SettingsPageBody({
  page,
  contributedSubPage,
  ...props
}: PageProps & {
  page: SettingsPageKey;
  /** What a path that is no sub-page of the page's own draws: a contributed part's sub-page. */
  contributedSubPage: ReactNode;
}) {
  const { Page, SubPage, isSubPage, places = [] } = PAGES[page];
  if (props.sub.length > 0) {
    if (SubPage !== undefined && isSubPage?.(props.sub, props)) return <SubPage {...props} />;
    return contributedSubPage;
  }
  return (
    <>
      <CategoryHero category={page} />
      <Page {...props} />
      <ContributedRest category={page} model={props.model} placed={places} />
    </>
  );
}
