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
import { settingsRequestPath } from "@prismshadow/penguin-web/internal";
import { ProfileSection } from "./profile-section";
import { GeneralSection } from "./general-section";
import { AppearanceSection } from "./appearance-section";
import { ShortcutsSection } from "./shortcuts-section";
import { ArchivedSessionsSection } from "./archived-sessions-section";
import { AccountSection } from "./account-section";
import { ProxySection } from "./proxy-section";
import { UploadsSection } from "./uploads-section";
import { CompanySection } from "./company-section";
import { AgentApiSection } from "./agent-api-section";
import { PluginsSection } from "./plugins-section";
import { ModuleRequestsPage } from "./module-requests-page";
import { contributedIn, type SettingsModel } from "./settings-model";
import { CategoryHero } from "./settings-heroes";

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
      return page(
        <>
          <ProfileSection />
          <AccountSection />
        </>,
      );
    case "usage":
    case "general":
    case "notifications":
      return page(<GeneralSection />);
    case "conversations":
      return page(<ArchivedSessionsSection />);
    case "appearance":
    case "device":
      return page(<AppearanceSection />);
    case "keyboard":
      return page(<ShortcutsSection />);
    case "users":
      return page(
        <>
          <AdminUsersSection />
          <CompanySection />
        </>,
      );
    case "sandbox":
      return page(<PluginsSection host="sandbox" machine={machine} />);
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
      return page(
        sub[0] === "requests" ? (
          <ModuleRequestsPage />
        ) : (
          <PluginsSection host="sources" machine={machine} />
        ),
      );
    case "developer":
      return page(<AgentApiSection />);
    case "about":
      return page(null);
  }
}
