/**
 * Settings › Account & users: the signed-in person, then for an administrator the people of this
 * server and company mode's two switches side by side (everyone's, and one's own).
 */
import { AdminUsersSection } from "@prismshadow/penguin-web/internal-hub";
import { AccountPage as AccountCards } from "../../account-page";
import { CompanySection } from "../../company-section";
import { CompanyPersonalCard } from "../../general-page";
import type { PageProps } from "../page";

export function AccountPage({ model }: PageProps) {
  return (
    <>
      <AccountCards />
      {model.viewer.isAdmin && (
        <AdminUsersSection>
          <CompanySection />
        </AdminUsersSection>
      )}
      <CompanyPersonalCard />
    </>
  );
}
