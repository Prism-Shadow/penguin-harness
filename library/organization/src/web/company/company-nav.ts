/**
 * Company-mode navigation, the web half's forward of the host's lib/company-nav.ts: the same
 * values and types the feature's own shell exposed before the move, no more — the host seam's
 * other exports (api, useAuth, …) stay behind it.
 */
export {
  COMPANY_NAV_KEYS,
  ORG_ROUTE_PREFIX,
  groupOrganizationsByProject,
  homePath,
  isOrgRoute,
  orgChannelPath,
  orgCreatedPath,
  orgCreatedTarget,
  orgKey,
  orgPagePath,
  parseOrgKey,
  resolveOrgLanding,
} from "@prismshadow/penguin-web/internal";
export type { CompanyNavKey, WorkMode } from "@prismshadow/penguin-web/internal";
import { ORG_ROUTE_PREFIX } from "@prismshadow/penguin-web/internal";

/** Path of one proposal of one organization (the proposals page with that proposal selected). */
export function orgProposalPath(projectId: string, orgId: string, number: number): string {
  return `${ORG_ROUTE_PREFIX}/${encodeURIComponent(projectId)}/${encodeURIComponent(orgId)}/proposals/${number}`;
}
