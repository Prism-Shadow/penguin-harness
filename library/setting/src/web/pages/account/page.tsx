/**
 * Settings › Account & users: the signed-in person, then for an administrator the people of this
 * server and company mode. Its two switches stand in one card, everybody's over the person's own,
 * which is there while the first is on. A member's page, "Account", has only their own things: the
 * server's switch is not named, and theirs is there while an administrator has opened the mode.
 */
import { AdminUsersSection } from "@prismshadow/penguin-web/internal-hub";
import { S, useCompany } from "@prismshadow/penguin-web/internal";
import { AccountPage as AccountCards } from "../../account-page";
import { CompanySection } from "../../company-section";
import { CompanyPersonalRow } from "../../general-page";
import { SettingsCard } from "../../settings-kit";
import type { PageProps } from "../page";
import { T } from "./strings";

export function AccountPage({ model }: PageProps) {
  const { serverEnabled } = useCompany();
  const own = serverEnabled && (
    <CompanyPersonalRow label={T.company.mine} description={T.company.mineHint} />
  );
  return (
    <>
      <AccountCards />
      {model.viewer.isAdmin ? (
        <AdminUsersSection>
          <CompanySection label={T.company.everyone} personal={own} />
        </AdminUsersSection>
      ) : (
        own && <SettingsCard title={S.settings.companyModeTitle}>{own}</SettingsCard>
      )}
    </>
  );
}
