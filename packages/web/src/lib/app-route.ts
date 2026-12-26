/**
 * The App's own routes as a test on an address, read from the live page table (lib/web-app-pages
 * `PagesContext`): the pages the modules declare and the ones the server contributed, ranked the
 * way the router ranks them (web-app/match-live-page.ts). A link in a conversation counts as an
 * in-App link exactly when this test says its path is a route, so a page a plugin contributes —
 * a workbench's `/app/<project>/<agent>/<workbench>/<tab>` — is one the moment the table holds it.
 */
import { useContext, useMemo } from "react";
import { isAppRoute } from "../web-app/match-live-page";
import { PagesContext } from "./web-app-pages";

/** Whether a URL's pathname (percent-encoded, as `URL.pathname` gives it) is a route of the App. */
export type AppRouteTest = (pathname: string) => boolean;

/**
 * The route test for the live page table, stable while the table is. Null outside the table — a
 * surface mounted on its own, with no router pages to send a link to — where no path is a route.
 */
export function useAppRouteTest(): AppRouteTest | null {
  const pages = useContext(PagesContext)?.pages ?? null;
  return useMemo(
    () => (pages === null ? null : (pathname: string) => isAppRoute(pages, pathname)),
    [pages],
  );
}
