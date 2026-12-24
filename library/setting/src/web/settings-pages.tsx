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
import { cn } from "@prismshadow/penguin-kit";
import { S, settingsPath } from "@prismshadow/penguin-web/internal";
import { AccountPage } from "./account-page";
import { UsagePage } from "./usage-page";
import { ConversationsPage } from "./conversations-page";
import { GeneralPage } from "./general-page";
import { NotificationsPage } from "./notifications-page";
import { AppearancePage, THEME_PACKS_PAGE } from "./appearance-page";
import { OwnThemePage } from "./own-theme-page";
import { CUSTOMIZE_PAGE } from "./own-theme-rows";
import { ThemePacksSection } from "./theme-packs-section";
import { KeyboardPage } from "./keyboard-page";
import { DevicePage } from "./device-page";
import { AboutPage } from "./about-page";
import { ArchivedSessionsSection } from "./archived-sessions-section";
import { ProxySection } from "./proxy-section";
import { UploadsSection } from "./uploads-section";
import { CompanySection } from "./company-section";
import { AgentApiSection } from "./agent-api-section";
import { AgentStateEngineCard } from "./agent-state-engine-row";
import { PluginsDirectory, SandboxPages } from "./plugins-pages";
import type { ContributedSection } from "./contributed-sections";
import { useContributionsSettled } from "./contributions-settled";
import { useSectionProps } from "./section-props";
import { LIT_ROWS } from "./settings-kit";
import { contributedIn, type SettingsModel } from "./settings-model";
import { CategoryHero, SubPageHero } from "./settings-heroes";

/**
 * Whether a page is a browser of its own that fills the pane (its list scrolls inside it, under
 * its toolbar), rather than a column of cards the page scrolls.
 */
export function fillsPane(category: SettingsCategoryKey, sub: readonly string[]): boolean {
  return category === "conversations" && sub[0] === "archived";
}

/** A contributed page that joins `category`, under its anchor (its key). */
function ContributedCards({
  category,
  section: { data, code },
}: {
  category: SettingsCategoryKey;
  section: ContributedSection;
}) {
  const props = useSectionProps(data.key, category);
  return (
    <div
      data-settings-anchor={data.key}
      className={cn("flex scroll-mt-6 flex-col gap-6", LIT_ROWS)}
    >
      <code.Body {...props} />
    </div>
  );
}

/** The contributed pages that join `category`, in their order. */
function Contributed({ category, model }: { category: SettingsCategoryKey; model: SettingsModel }) {
  return contributedIn(category, model.contributed, model.viewer).map((section) => (
    <ContributedCards key={section.data.key} category={category} section={section} />
  ));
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
  const page = (body: ReactNode) => (
    <>
      <CategoryHero category={category} />
      {body}
      <Contributed category={category} model={model} />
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
        return (
          <>
            <SubPageHero
              icon="archived"
              title={S.settings.archivedTitle}
              description={S.settings.archivedInfo}
            />
            <ArchivedSessionsSection />
          </>
        );
      }
      return page(<ConversationsPage />);
    case "appearance":
      if (themePacks) {
        return (
          <>
            <SubPageHero
              icon="theme-packs"
              title={S.settings.themePacks.title}
              description={S.settingsPage.scopeServer}
            />
            <ThemePacksSection />
          </>
        );
      }
      if (customize) {
        return (
          <>
            <SubPageHero
              icon="appearance"
              title={S.settings.customize.title}
              description={S.settings.customize.info}
            />
            <OwnThemePage />
          </>
        );
      }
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
  }
}
