import { pageTitle, routePathOf, type WebAppPage } from "./page-table";
import { matchLivePage } from "./match-live-page";
import { WebAppPagesProvider, useWebAppPages, useWebAppPagesPending } from "./contributions";
/**
 * Router: /login is public; all other routes go through the RequireAuth guard (redirects to
 * /login when not authenticated) and are wrapped in ProjectProvider + AppLayout.
 *
 * A data router (`createBrowserRouter` + `RouterProvider`) rather than the declarative
 * `<BrowserRouter>`, for one reason: only a data router can block a navigation, and leaving a
 * form with unsaved edits has to ask first — the browser's back and forward buttons included.
 * The routes are still declared as `<Route>` elements and nothing loads data through the
 * router; the root route only puts the `NavigationGuard` above every page.
 *
 * Every route is a page a module contributed to `WebAppModule.pages` (shell/module.ts), read
 * from WebApp's bindings: a "shell" page goes through the guard wrapped in the layout, a
 * "bare" page only needs the user signed in. The pages still declared in src/module.json
 * render beside them through the builtin registry; the ones the server contributes with
 * `nav: "org"` are company-mode pages relative to the organization layout, mounted by
 * OrgRoutes (library/organization/src/web/company/org-routes.tsx), so they are not flat routes here.
 *
 * The app normally routes on the browser's address bar. A host that mounts it inside another
 * document (the component gallery frames it against a mocked API) passes `initialPath`
 * instead: the router then runs in memory from that path, so the app navigates without
 * touching the host document's URL — the only seam the app needs to be mounted elsewhere.
 */
import { useEffect, useLayoutEffect, useState } from "react";
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  RouterProvider,
  createBrowserRouter,
  createMemoryRouter,
  createRoutesFromElements,
  useLocation,
  useRouteError,
} from "react-router";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { exceptionReport, openReport, setReportRoute } from "../lib/report";
import { releaseBootWallpaper } from "@prismshadow/penguin-ui/boot";
import { routePattern } from "../lib/route-pattern";
import { NavigationGuard } from "../lib/unsaved/navigation-guard";
import { S, zh } from "../lib/strings";
import { useRouteTitle } from "../lib/use-document-title";
import { useAuth } from "../state/auth";
import { useRuntimeLanguages } from "../lib/use-runtime-languages";
import { ProjectProvider } from "../state/project";
import { MachinesProvider } from "../state/machines";
import { SessionsProvider } from "../state/sessions";
import { setActiveNavigator, withPageTransitions } from "./page-transitions";
import { AppLayout } from "./app-layout";
import { LoginPage } from "../pages/login";
import { SafeModeFrame } from "../rescue/safe-mode-notice";
import { webAppDeps } from "./deps";
/** One for all renders, so that a page whose address stands is not rendered for the shell's. */
const renderRoute = (location: string | import("react-router").Location) => (
  <ShellRoutes location={location} />
);

function AuthenticatedShell() {
  const location = useLocation();
  const { sessionProviders, userEvents } = webAppDeps.useDeps();
  // The contributed providers nest outermost first, inside the session list they may read.
  const layout = sessionProviders.reduceRight<React.ReactNode>(
    (inner, { id, Component }) => <Component key={id}>{inner}</Component>,
    <AppLayout renderRoute={renderRoute} />,
  );
  const draftProject = location.pathname === "/chat/new" ? location.state?.projectId : undefined;
  return (
    <ProjectProvider
      {...(typeof draftProject === "string" ? { initialProjectId: draftProject } : {})}
    >
      <MachinesProvider>
        <SessionsProvider userEvents={userEvents}>{layout}</SessionsProvider>
      </MachinesProvider>
    </ProjectProvider>
  );
}

function RequireAuth() {
  const { user } = useAuth();
  const location = useLocation();
  const pages = useWebAppPages();
  const pending = useWebAppPagesPending();
  // Plugin-contributed grammars, adopted once for signed-in views (shell and runtime bare pages).
  useRuntimeLanguages(user != null);
  if (user === undefined) return null; // GET /api/me is still initializing
  if (user === null) return <Navigate to="/login" replace />;
  const winner = matchLivePage(pages, location);
  if (winner?.frame === "bare") {
    const barePages = pages.filter((page) => page.frame === "bare");
    return (
      <Routes>
        {barePages.map((page) => (
          <Route key={page.id} path={page.path} element={<BarePage id={page.id} />} />
        ))}
      </Routes>
    );
  }
  if (pending && location.pathname !== "/" && (winner === undefined || winner.path === "*")) {
    return null;
  }
  return <AuthenticatedShell />;
}

/** When already logged in, visiting /login redirects to WebApp's home (company mode's `home` page). */
function LoginRoute() {
  const { user } = useAuth();
  if (user) return <Navigate to="/" replace />;
  return (
    <SafeModeFrame>
      <LoginPage />
    </SafeModeFrame>
  );
}

/**
 * The root of every route: the leave guard above the page the route renders. Until the session is
 * known no screen shows, and the pre-paint script's boot layer keeps the stored custom background
 * on the window meanwhile; once it is, the first screen mounts in the same commit — the shell,
 * painting its own wallpaper, or a screen outside it — and the boot layer ends before that frame
 * is painted.
 */
function RootFrame() {
  const { user } = useAuth();
  const settled = user !== undefined;
  useLayoutEffect(() => {
    if (settled) releaseBootWallpaper(document.documentElement);
  }, [settled]);
  return (
    <>
      <NavigationGuard />
      <Outlet />
    </>
  );
}

/** Every shell page, the company-mode ones included: a contributed page mounts both under the
 * organization (org-routes.tsx) and from the root, its rooted path (contributions.tsx). They stay
 * below the one data router and its leave guard; keep the router/history identity stable, so a
 * pending URL does not redirect before its page arrives. A page that opens in the App Center's
 * window answers every address under its path too (page-table.ts `routePathOf`). */
export function ShellRoutes({
  location,
}: { location?: string | import("react-router").Location } = {}) {
  const pages = useWebAppPages();
  const pending = useWebAppPagesPending();
  return (
    <Routes {...(location === undefined ? {} : { location })}>
      {pages
        .filter((page) => page.frame === "shell")
        .map((page) => (
          <Route
            key={page.id}
            path={routePathOf(page)}
            element={page.path === "*" && pending ? null : <TitledPage page={page} />}
          />
        ))}
    </Routes>
  );
}

/**
 * A shell page under its name: the tab reads "<page title> · PenguinHarness" from the page table
 * (its contribution's `title` / `titleZh`) unless the page sets a title of its own
 * (lib/use-document-title.ts).
 */
function TitledPage({ page }: { page: WebAppPage }) {
  // The dictionary on screen says the language (LocaleScope swaps it and remounts the tree).
  useRouteTitle(page.title === undefined ? null : pageTitle(page, S === zh ? "zh" : "en"));
  return <page.Component />;
}

/** Bare routes keep their original no-shell provider boundary and read removal live. */
function BarePage({ id }: { id: string }) {
  const page = useWebAppPages().find((page) => page.id === id);
  if (page === undefined) return <Navigate to="/" replace />;
  const Component = page.Component;
  return (
    <SafeModeFrame>
      <Component />
    </SafeModeFrame>
  );
}

/**
 * What the router shows in place of a route that crashed outside a page body's own boundary (the
 * shell, a guard): the kit's `Empty` over the whole window, saying so, with Reload and the
 * problem report (the error, its stack and the route's pattern, redacted like every report).
 */
function RouteCrash() {
  const error = useRouteError();
  return (
    <Empty role="alert" className="style-penguin h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <TriangleAlertIcon />
        </EmptyMedia>
        <EmptyTitle>{S.nav.routeCrashed}</EmptyTitle>
      </EmptyHeader>
      <EmptyContent className="flex-row flex-wrap justify-center gap-2">
        <Button onClick={() => window.location.reload()}>{S.report.reload}</Button>
        <Button
          variant="outline"
          onClick={() =>
            openReport(exceptionReport(error, { what: "the page crashed while rendering" }))
          }
        >
          {S.report.action}
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/**
 * The routes: the pages the modules contributed (WebApp's bindings). Company contributions
 * are read and mounted under the organization layout by OrgRoutes
 * (library/organization/src/web/company/org-routes.tsx).
 */
function appRoutes() {
  return createRoutesFromElements(
    <Route
      element={<RootFrame />}
      errorElement={
        <SafeModeFrame>
          <RouteCrash />
        </SafeModeFrame>
      }
    >
      <Route path="/login" element={<LoginRoute />} />
      {/* All signed-in routes (static/runtime bare and shell) go through one ranked auth gate so
          runtime bare pages rank fairly against static bare and shell routes and keep URL decoding.
          Keep the child `<Route path="*" element={<ShellRoutes />} />` so PageArea's `<Outlet />`
          still mounts shell routes when no workspace pane is active (e.g. `/`, `/agents`). */}
      <Route element={<RequireAuth />}>
        <Route path="*" element={<ShellRoutes />} />
      </Route>
    </Route>,
  );
}

/**
 * The address-bar router, created once for the page's life: it listens to the window's history,
 * so a second one (a language switch remounts the tree; StrictMode runs initializers twice)
 * would be a second listener acting on every back and forward.
 */
let browserRouter: ReturnType<typeof createBrowserRouter> | null = null;

/** The page table as the shell routes on it now, contributed pages included (see LivePages). */
let livePages: readonly WebAppPage[] = [];

/** Keeps livePages current for the page transition, which runs outside React. */
function LivePages() {
  const pages = useWebAppPages();
  useLayoutEffect(() => {
    livePages = pages;
  }, [pages]);
  return null;
}

export interface AppRouterProps {
  initialPath?: string;
}

export function AppRouter({ initialPath }: AppRouterProps = {}) {
  // withPageTransitions replaces this router's `navigate`: a navigation that changes the page
  // asks for the theme's view transition (page-transitions.ts). A navigate that behaves
  // differently from React Router's own starts there.
  const [router] = useState(() =>
    initialPath === undefined
      ? (browserRouter ??= withPageTransitions(createBrowserRouter(appRoutes()), () => livePages))
      : createMemoryRouter(appRoutes(), { initialEntries: [initialPath] }),
  );
  // A problem report names the page by its route's pattern, never by the ids in the address.
  useLayoutEffect(
    () =>
      setActiveNavigator((to) => {
        void router.navigate(to);
      }),
    [router],
  );
  useEffect(() => {
    setReportRoute(() => {
      const staticPattern = routePattern(router.state.matches);
      if (staticPattern !== null && staticPattern !== "*" && staticPattern !== "/*")
        return staticPattern;
      return matchLivePage(livePages, router.state.location)?.path ?? staticPattern;
    });
    return () => setReportRoute(null);
  }, [router]);
  return (
    <WebAppPagesProvider>
      <LivePages />
      <RouterProvider router={router} />
    </WebAppPagesProvider>
  );
}
