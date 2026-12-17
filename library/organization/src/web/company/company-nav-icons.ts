/**
 * The glyph of each company-mode nav entry, as a registry name the sidebar draws in Kubai's
 * colour style (packages/web/src/web-app/sidebar/nav-icon.tsx), by manifest key — the pinned sidebar and the collapsed rail draw the same mark for the same page
 * (kept apart from company-nav.ts, which stays free of any icon knowledge so the route grammar is
 * testable alone).
 */
import type { CompanyNavKey } from "@prismshadow/penguin-web/internal";

export const COMPANY_NAV_ICONS: Record<CompanyNavKey, string> = {
  overview: "dashboard",
  chart: "network",
  /** The same calendar the session list's time grouping wears. */
  calendar: "calendar",
  tickets: "kanban",
  finance: "dollarCircle",
  /** The handbook, the company's knowledge base. */
  handbook: "bookOpen",
};
