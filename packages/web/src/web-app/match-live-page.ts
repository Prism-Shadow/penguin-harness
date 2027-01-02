/**
 * Which page of the live table answers an address — the static pages and the ones the server
 * contributed, ranked together with React Router's own scorer and URL decoding, the way the
 * router's auth gate picks its winner (router.tsx `RequireAuth`). A page that opens in the App
 * Center's window answers every address under its path (page-table.ts `routePathOf`).
 */
import { matchRoutes } from "react-router";
import { routePathOf, type WebAppPage } from "./page-table";

/** The page that answers `location`, the `*` home page included. */
export function matchLivePage(
  pages: readonly WebAppPage[],
  location: string | { pathname: string },
): WebAppPage | undefined {
  const routes = pages.map((page) => ({
    path: page.frame === "bare" ? page.path : routePathOf(page),
    page,
  }));
  return matchRoutes(routes, location)?.[0]?.route.page;
}

/**
 * Whether `pathname` is one of the App's own routes: a page other than the catch-all answers it.
 * The `*` home page answers every address nothing else matches by sending it home, so an
 * address only it answers is no route of the App — a file path, most likely.
 */
export function isAppRoute(pages: readonly WebAppPage[], pathname: string): boolean {
  const page = matchLivePage(pages, { pathname });
  return page !== undefined && page.path !== "*" && page.path !== "/*";
}
