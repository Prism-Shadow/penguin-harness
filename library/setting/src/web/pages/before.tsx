/**
 * What the Settings dialog drew, on the page that has it now. Each of these goes with the commit that
 * draws its page anew.
 */
import { AdminUsersSection } from "@prismshadow/penguin-web/internal-hub";
import { ResourceLimitsSection } from "@prismshadow/penguin-library-sandbox/web";
import { useSessionsIfAny } from "@prismshadow/penguin-web/internal";
import { webLocale } from "@prismshadow/penguin-web-plugin";
import type { SettingsModel } from "../settings-model";
import { AccountSection } from "../account-section";
import { AgentApiSection } from "../agent-api-section";
import { AppearanceSection } from "../appearance-section";
import { ArchivedSessionsSection } from "../archived-sessions-section";
import { CompanySection } from "../company-section";
import { GeneralSection } from "../general-section";
import { PluginPageBody, PluginPageHeading } from "../plugin-page";
import { PluginsSection } from "../plugins-section";
import { ProfileSection } from "../profile-section";
import { ProxySection } from "../proxy-section";
import { ShortcutsSection } from "../shortcuts-section";
import { UploadsSection } from "../uploads-section";
import { contributedSections } from "../contributed-sections";
import { pluginPageKey, pluginPages } from "../lib/plugin-pages";
import { usePluginPagesIndex } from "../plugin-pages-index";
import type { PageProps } from "./page";

export function BeforeAccount({ model }: PageProps) {
 return <>
<ProfileSection />
<AccountSection />
{model.viewer.isAdmin && (<>
<AdminUsersSection />
<CompanySection />
</>)}
</>;
}

export function BeforeServer(_props: PageProps) {
 return <>
<ProxySection />
<UploadsSection />
<ResourceLimitsSection />
<AgentApiSection />
</>;
}

export function BeforeAccess({ model, machine }: PageProps) {
 return model.viewer.isAdmin ? <PluginsSection host="sandbox" machine={machine} /> : null;
}

export function BeforeStorage(_props: PageProps) {
 return <ArchivedSessionsSection />;
}

export function BeforeKeyboard(_props: PageProps) {
 return <ShortcutsSection />;
}

export function BeforeAppearance(_props: PageProps) {
 return <AppearanceSection />;
}

export function BeforeGeneral(_props: PageProps) {
 return <GeneralSection />;
}

/** The options of one plugin (`/settings/plugins/<package>`). */
export function BeforePlugin({ name, model }: { name: string; model: SettingsModel }) {
 const { isAdmin } = model.viewer;
 const index = usePluginPagesIndex(true, isAdmin, useSessionsIfAny()?.machineIds);
 if (index === null) return null;
 const pages = pluginPages({ isAdmin, locale: webLocale(), sections: contributedSections(), ...index });
 const page = pages.find((p) => p.key === pluginPageKey(name));
 if (page === undefined) return null;
 return (
  <>
   <PluginPageHeading page={page} />
   <PluginPageBody page={page} isAdmin={isAdmin} />
  </>
 );
}
