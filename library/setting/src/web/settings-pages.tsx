/**
 * Which page the Settings route draws for a category and its sub-page: the category's hero, then
 * its cards; a contributed page that asks to join the category (`SettingsSectionData.category`)
 * follows the category's own cards.
 */
import type { ReactNode } from "react";
import type { SettingsCategoryKey } from "@prismshadow/penguin-web/internal";
import { AdminUsersSection } from "@prismshadow/penguin-web/internal-hub";
import { ResourceLimitsSection } from "@prismshadow/penguin-library-sandbox/web";
import { useNavigate } from "react-router";
import { S, settingsRequestPath } from "@prismshadow/penguin-web/internal";
import { AccountPage } from "./account-page";
import { UsagePage } from "./usage-page";
import { ConversationsPage } from "./conversations-page";
import { GeneralPage } from "./general-page";
import { NotificationsPage } from "./notifications-page";
import { AppearancePage } from "./appearance-page";
import { KeyboardPage } from "./keyboard-page";
import { DevicePage } from "./device-page";
import { AboutPage } from "./about-page";
import { ArchivedSessionsSection } from "./archived-sessions-section";
import { ProxySection } from "./proxy-section";
import { UploadsSection } from "./uploads-section";
import { CompanySection } from "./company-section";
import { AgentApiSection } from "./agent-api-section";
import { PluginsDirectory, SandboxPages } from "./plugins-pages";
import { contributedIn, type SettingsModel } from "./settings-model";
import { CategoryHero } from "./settings-heroes";

/**
 * Whether a page is a browser of its own that fills the pane (its list scrolls inside it, under
 * its toolbar), rather than a column of cards the page scrolls.
 */
export function fillsPane(category: SettingsCategoryKey, sub: readonly string[]): boolean {
  return category === "conversations" && sub[0] === "archived";
}

/** A filling sub-page's title, where a hero would be. */
function SubPageTitle({ children }: { children: ReactNode }) {
  return <h1 className="shrink-0 font-heading text-lg font-semibold">{children}</h1>;
}

/** The contributed pages that join `category`, each under its anchor (its key). */
function Contributed({ category, model }: { category: string; model: SettingsModel }) {
  const navigate = useNavigate();
  return (
    <>
      {contributedIn(category, model.contributed, model.viewer).map(({ data, code }) => (
        <div key={data.key} data-settings-anchor={data.key} className="flex flex-col gap-6">
          <code.Body openPage={(key) => void navigate(settingsRequestPath(key))} />
        </div>
      ))}
    </>
  );
}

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
            <SubPageTitle>{S.settings.archivedTitle}</SubPageTitle>
            <ArchivedSessionsSection />
          </>
        );
      }
      return page(<ConversationsPage />);
    case "appearance":
      return page(<AppearancePage />);
    case "device":
      return page(<DevicePage />);
    case "keyboard":
      return page(<KeyboardPage />);
    case "users":
      return page(
        <>
          <AdminUsersSection />
          <CompanySection />
        </>,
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
        <>
          <ProxySection />
          <UploadsSection />
          <ResourceLimitsSection />
        </>,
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
      return page(<AgentApiSection />);
    case "about":
      return page(<AboutPage />);
  }
}
