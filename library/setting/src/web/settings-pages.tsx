/**
 * Which page the Settings route draws for a category and its sub-page: the category's hero, then
 * its cards; a contributed page that asks to join the category (`SettingsSectionData.category`)
 * follows the category's own cards, and its sub-pages have addresses under the category's.
 */
import type { ReactNode } from "react";
import type { SettingsCategoryKey } from "@prismshadow/penguin-web/internal";
import { AdminUsersSection } from "@prismshadow/penguin-web/internal-hub";
import { ResourceLimitsSection } from "@prismshadow/penguin-library-sandbox/web";
import { Navigate } from "react-router";
import { NEW_SETTINGS, S, isSettingsPage, settingsPath } from "@prismshadow/penguin-web/internal";
import { AccountPage } from "./account-page";
import { UsagePage } from "./usage-page";
import { ConversationsPage } from "./conversations-page";
import { GeneralPage } from "./general-page";
import { NotificationsPage } from "./notifications-page";
import { AppearancePage, THEME_PACKS_PAGE } from "./appearance-page";
import { CUSTOMIZE_PAGE } from "./own-theme-rows";
import { KeyboardPage } from "./keyboard-page";
import { DevicePage } from "./device-page";
import { AboutPage } from "./about-page";
import { ProxySection } from "./proxy-section";
import { UploadsSection } from "./uploads-section";
import { CompanySection } from "./company-section";
import { AgentApiSection } from "./agent-api-section";
import { AgentStateEngineCard } from "./agent-state-engine-row";
import { PluginsDirectory, SandboxPages } from "./plugins-pages";
import { useContributionsSettled } from "./contributions-settled";
import { useSectionProps } from "./section-props";
import { contributedIn, type SettingsModel } from "./settings-model";
import { CategoryHero, SubPageHero } from "./settings-heroes";
import { SettingsPageBody } from "./pages/body";
import { ContributedRest } from "./pages/contributed";
import { ArchivedSubPage, CustomizeSubPage, ThemePacksSubPage } from "./pages/sub-pages";

/**
 * Whether a page is a browser of its own that fills the pane (its list scrolls inside it, under
 * its toolbar), rather than a column of cards the page scrolls.
 */
export function fillsPane(category: SettingsCategoryKey, sub: readonly string[]): boolean {
  return (category === "conversations" || category === "storage") && sub[0] === "archived";
}

/**
 * A contributed page's own sub-page (`/settings/<category>/<page>/<sub-page>`). One that is not
 * there falls back to its category, once the contributions are known.
 */
function ContributedSubPage({
  category,
  sub,
  model,
}: {
  category: SettingsCategoryKey;
  sub: readonly string[];
  model: SettingsModel;
}) {
  const settled = useContributionsSettled();
  const [key = "", name = ""] = sub;
  const props = useSectionProps(key, category);
  const section = contributedIn(category, model.contributed, model.viewer).find(
    (s) => s.data.key === key,
  );
  const pages = section?.code.pages;
  const page =
    sub.length === 2 && pages !== undefined && Object.hasOwn(pages, name) ? pages[name] : undefined;
  if (section === undefined || page === undefined) {
    return settled || section !== undefined ? (
      <Navigate replace to={settingsPath({ category })} />
    ) : null;
  }
  return (
    <>
      <SubPageHero
        icon={page.icon ?? section.data.icon}
        title={page.label()}
        description={page.info?.()}
      />
      <page.Body key={name} {...props} />
    </>
  );
}

/** The categories whose pages place their own sub-pages. */
const OWN_SUB_PAGES: ReadonlySet<SettingsCategoryKey> = new Set(["plugins", "sandbox"]);

export function CategoryBody({
  category,
  sub,
  machine,
  model,
}: {
  category: SettingsCategoryKey;
  sub: readonly string[];
  machine: string | null;
  model: SettingsModel;
}) {
  if (NEW_SETTINGS && isSettingsPage(category)) {
    return (
      <SettingsPageBody
        page={category}
        sub={sub}
        machine={machine}
        model={model}
        contributedSubPage={<ContributedSubPage category={category} sub={sub} model={model} />}
      />
    );
  }
  const page = (body: ReactNode) => (
    <>
      <CategoryHero category={category} />
      {body}
      <ContributedRest category={category} model={model} />
    </>
  );
  const themePacks = category === "appearance" && sub.length === 1 && sub[0] === THEME_PACKS_PAGE;
  const customize = category === "appearance" && sub.length === 1 && sub[0] === CUSTOMIZE_PAGE;
  if (
    sub.length > 0 &&
    !fillsPane(category, sub) &&
    !OWN_SUB_PAGES.has(category) &&
    !themePacks &&
    !customize
  ) {
    return <ContributedSubPage category={category} sub={sub} model={model} />;
  }
  switch (category) {
    case "account":
      return page(<AccountPage />);
    case "usage":
      return page(<UsagePage />);
    case "general":
      return page(<GeneralPage />);
    case "notifications":
      return page(<NotificationsPage />);
    case "conversations":
      if (sub[0] === "archived") {
        return <ArchivedSubPage />;
      }
      return page(<ConversationsPage />);
    case "appearance":
      if (themePacks) return <ThemePacksSubPage />;
      if (customize) return <CustomizeSubPage />;
      return page(<AppearancePage />);
    case "device":
      return page(<DevicePage />);
    case "keyboard":
      return page(<KeyboardPage />);
    case "users":
      return page(
        <AdminUsersSection>
          <CompanySection />
        </AdminUsersSection>,
      );
    case "sandbox":
      return (
        <SandboxPages
          sub={sub}
          machine={machine}
          model={model}
          hero={<CategoryHero category={category} />}
        />
      );
    case "network":
      return page(
        <ProxySection>
          <UploadsSection />
          <ResourceLimitsSection />
        </ProxySection>,
      );
    case "backup":
      return page(null);
    case "plugins":
      return (
        <PluginsDirectory
          sub={sub}
          machine={machine}
          model={model}
          hero={<CategoryHero category={category} />}
        />
      );
    case "developer":
      return page(
        <>
          <AgentApiSection />
          <AgentStateEngineCard />
        </>,
      );
    case "about":
      return page(<AboutPage />);
    // Pages of the new Settings alone (above).
    case "chat":
    case "access":
    case "storage":
    case "server":
      return null;
  }
}
