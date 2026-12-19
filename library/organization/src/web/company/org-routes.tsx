/**
 * Company mode's routes, mounted by the shell as the one page `/org/*` (module.ts); the paths
 * below are relative to `/org`. `/org` resolves to an organization (or the empty landing), and
 * an organization opens on its overview — the page that says what the whole organization is
 * doing; its channels are the sidebar's own list beside it. Both fall back to /chat while
 * company mode is unavailable (see OrgLayout). Unknown paths inside an organization open
 * its overview; other unmatched paths go to the home of the current mode.
 *
 * After the organization's own pages come the company-mode pages a plugin contributes
 * (`nav: "org"`, use-org-pages.ts): their paths are relative to the organization, and the nav
 * row beside them is the sidebar's (sidebar-mode.tsx). The page table has already bound each
 * one's iframe into the shell's FramePage, so a route mounts the page's component as it is.
 */
import { Navigate, Route, Routes, useParams } from "react-router";
import { orgPagePath } from "@prismshadow/penguin-web/internal";
import { OrgIndexRedirect, OrgLayout } from "./org-layout";
import { OverviewPage } from "./overview-page";
import { OrgChartPage } from "./org-chart-page";
import { CalendarPage } from "./calendar-page";
import { TicketsPage } from "./tickets-page";
import { FinancePage } from "./finance-page";
import { ChannelView } from "./channel-view";
import { HandbookPage } from "./handbook-page";
import { useOrgPages } from "./use-org-pages";
import { useCompany } from "./company-state";

function OrgOverviewRedirect() {
  const { projectId = "", orgId = "" } = useParams<"projectId" | "orgId">();
  return <Navigate to={orgPagePath(projectId, orgId, "overview")} replace />;
}

export function OrgRoutes() {
  const contributed = useOrgPages().filter((page) => page.released);
  const { homePath } = useCompany();
  return (
    <Routes>
      <Route index element={<OrgIndexRedirect />} />
      <Route path=":projectId/:orgId" element={<OrgLayout />}>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<OverviewPage />} />
        <Route path="chart" element={<OrgChartPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="tickets" element={<TicketsPage />} />
        <Route path="finance" element={<FinancePage />} />
        <Route path="handbook" element={<HandbookPage />} />
        <Route path="channels/:channelId" element={<ChannelView />} />
        {contributed.map((page) => (
          <Route key={page.id} path={page.path} element={<page.Component />} />
        ))}
        <Route path="*" element={<OrgOverviewRedirect />} />
      </Route>
      <Route path="*" element={<Navigate to={homePath} replace />} />
    </Routes>
  );
}
