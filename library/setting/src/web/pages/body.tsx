/**
 * The eight pages of Settings (settings-map.ts), one folder each: `page.tsx` draws it, `strings.ts`
 * has its texts and `search.ts` what the search finds on it. This file only says which component is
 * which page; what a page shows, and in what order, is its own folder's.
 */
import type { ComponentType, ReactNode } from "react";
import type { SettingsPageKey } from "@prismshadow/penguin-web/internal";
import { CategoryHero } from "../settings-heroes";
import { contributedIn } from "../settings-model";
import * as access from "./access/page";
import * as account from "./account/page";
import * as appearance from "./appearance/page";
import * as chat from "./chat/page";
import { ContributedRest } from "./contributed";
import * as general from "./general/page";
import * as keyboard from "./keyboard/page";
import type { PageProps } from "./page";
import * as server from "./server/page";
import * as storage from "./storage/page";

interface Entry {
  Page: ComponentType<PageProps>;
  /** The page's own file: its `PLACES` names the contributed parts it places itself. */
  file: { PLACES?: readonly string[]; [name: string]: unknown };
  /** Its own sub-pages, with their tops, and whether a path is one of them. */
  SubPage?: ComponentType<PageProps>;
  isSubPage?: (sub: readonly string[], props: PageProps) => boolean;
}

const PAGES: Readonly<Record<SettingsPageKey, Entry>> = {
  appearance: {
    Page: appearance.AppearancePage,
    file: appearance,
    SubPage: appearance.AppearanceSubPage,
    isSubPage: (sub) => sub.length === 1 && appearance.SUB_PAGES.includes(sub[0]!),
  },
  chat: { Page: chat.ChatPage, file: chat },
  keyboard: { Page: keyboard.KeyboardPage, file: keyboard },
  account: { Page: account.AccountPage, file: account },
  access: {
    Page: access.AccessPage,
    file: access,
    SubPage: access.AccessSubPage,
    // A sandbox backend's package; which ones there are is known once the plugin library is read.
    // A contributed part's sub-page starts with the part's key.
    isSubPage: ([first], { model: { contributed, viewer } }) =>
      viewer.isAdmin &&
      !contributedIn("access", contributed, viewer).some(({ data }) => data.key === first),
  },
  storage: {
    Page: storage.StoragePage,
    file: storage,
    SubPage: storage.StorageSubPage,
    isSubPage: (sub) => sub.length === 1 && storage.SUB_PAGES.includes(sub[0]!),
  },
  server: { Page: server.ServerPage, file: server },
  general: { Page: general.GeneralPage, file: general },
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
  const { Page, SubPage, isSubPage, file } = PAGES[page];
  if (props.sub.length > 0) {
    if (SubPage !== undefined && isSubPage?.(props.sub, props)) return <SubPage {...props} />;
    return contributedSubPage;
  }
  return (
    <>
      <CategoryHero category={page} />
      <Page {...props} />
      <ContributedRest category={page} model={props.model} placed={file.PLACES ?? []} />
    </>
  );
}
