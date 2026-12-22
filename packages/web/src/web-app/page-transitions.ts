/**
 * The theme's page transition, played on a change of page, and on a move inside one page that
 * asks for it (`viewTransition: true`: going full screen, which drops the shell around it).
 *
 * A page is a row of the page table (page-table.ts), the same rows ShellRoutes mounts, so a
 * move inside one page keeps it still: sending the first message of a draft
 * (`/chat/new` → `/chat/<id>`), switching conversations, and company mode's own sub-routes
 * under `/org/*` all stay on one page. Only shell pages take part: a bare page has no shell
 * around it to keep live.
 *
 * The transition itself is the router's native `viewTransition`, so the router still owns
 * blockers, history traversal and interrupting a transition with a later navigation.
 */
import {
  matchRoutes,
  parsePath,
  resolvePath,
  type DataRouter,
  type RouteObject,
  type To,
} from "react-router";
import type { WebAppPage } from "./page-table";

type PageRow = Pick<WebAppPage, "id" | "path" | "frame">;

/**
 * The shell page `pathname` shows, or null when it shows none. Every page is ranked, the bare
 * ones too, as the router ranks them: a bare page's path would otherwise fall to the shell's
 * catch-all home page.
 */
function shellPageAt(pages: readonly PageRow[], pathname: string): string | null {
  const routes: RouteObject[] = pages.map((page) => ({ id: page.id, path: page.path }));
  const id = matchRoutes(routes, pathname)?.at(-1)?.route.id;
  const page = pages.find((row) => row.id === id);
  return page?.frame === "shell" ? page.id : null;
}

/** Whether going from `from` to `to` leaves one shell page for another. */
export function isPageChange(pages: readonly PageRow[], from: string, to: string): boolean {
  if (from === to) return false;
  const before = shellPageAt(pages, from);
  const after = shellPageAt(pages, to);
  return before !== null && after !== null && before !== after;
}

let activeNavigate: ((to: string) => void) | null = null;

/** Registers the mounted router's `navigate` for the plugin host (`navigateApp`). */
export function setActiveNavigator(next: ((to: string) => void) | null): () => void {
  activeNavigate = next;
  return () => {
    if (activeNavigate === next) activeNavigate = null;
  };
}

/** Navigates the active router to `to` (falls back to `history.pushState` when unmounted). */
export function navigateApp(to: string): void {
  if (activeNavigate !== null) {
    activeNavigate(to);
    return;
  }
  if (typeof window !== "undefined") {
    window.history.pushState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
}

type PageMotionConfig = {
  duration: number;
  custom: boolean;
};

let pageMotionCache: PageMotionConfig | null = null;
let pageMotionWatching = false;

function watchPageMotion(doc: Document): void {
  if (pageMotionWatching || typeof MutationObserver === "undefined") return;
  pageMotionWatching = true;
  const clear = () => {
    pageMotionCache = null;
  };
  new MutationObserver(clear).observe(doc.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-motion", "class", "style"],
  });
  if (doc.head) {
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of [...r.addedNodes, ...r.removedNodes]) {
          if (
            n instanceof HTMLStyleElement ||
            (n instanceof HTMLLinkElement && n.rel === "stylesheet")
          ) {
            clear();
            return;
          }
        }
      }
    }).observe(doc.head, { childList: true });
  }
}

function toMs(raw: string): number {
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return 0;
  return raw.trim().endsWith("ms") ? n : n * 1000;
}

function readPageMotion(doc: Document): PageMotionConfig {
  watchPageMotion(doc);
  if (pageMotionCache !== null) return pageMotionCache;
  const style = getComputedStyle(doc.documentElement);
  const durationRaw = style.getPropertyValue("--ui-page-duration").trim();
  const duration = toMs(durationRaw);
  const defaultEffectsRaw = style.getPropertyValue("--duration-spring-effects-default").trim();
  const defaultEffectsMs = toMs(defaultEffectsRaw);
  const enter = style.getPropertyValue("--ui-page-enter").trim();
  const exit = style.getPropertyValue("--ui-page-exit").trim();
  // Built-in themes use the neutral cross-fade pair (`ui-page-fade-in` / `ui-page-fade-out`) on
  // `--duration-spring-effects-default`; `PageSlot` and `PageArea` (`leaveInPlace` / `fadeIn`) play
  // that change themselves, on the compositor, as the kit's fade-through (DESIGN.md §Motion).
  // Theme packs or tests that override `--ui-page-enter`, `--ui-page-exit`, or `--ui-page-duration`
  // still run `document.startViewTransition`.
  const customDuration =
    defaultEffectsMs > 0 && duration > 0 && Math.abs(duration - defaultEffectsMs) > 1;
  const custom =
    customDuration ||
    (enter !== "" && enter !== "none" && !enter.endsWith("page-fade-in")) ||
    (exit !== "" && exit !== "none" && !exit.endsWith("page-fade-out"));
  const config = { duration, custom };
  if (pageMotionWatching) pageMotionCache = config;
  return config;
}

function isDockedToolSearch(search: string | undefined): boolean {
  if (!search) return false;
  return search.includes("beside=") && new URLSearchParams(search).has("beside");
}

/**
 * Patches `router.navigate` to ask for a view transition on a change of page, when the browser
 * can play one and the theme gives the page a duration. Built-in themes' neutral cross-fade is
 * played natively on the compositor by `PageSlot` and `PageArea`; `startViewTransition` runs for
 * explicit shell-reshaping moves (`viewTransition: true`, e.g. going full screen) and custom
 * theme packs with custom page keyframes. `pages` returns the page table as it stands, contributed
 * pages included.
 */
export function withPageTransitions(
  router: DataRouter,
  pages: () => readonly PageRow[],
): DataRouter {
  const navigate = router.navigate.bind(router);
  router.navigate = (to: To | number | null, options?: Parameters<DataRouter["navigate"]>[1]) => {
    if (typeof to === "number") return navigate(to);
    const parsed = typeof to === "string" ? parsePath(to) : to;
    const destination = parsed?.pathname;
    const current = router.state.location.pathname;
    const path = destination ? resolvePath(destination, current).pathname : current;
    const doc = router.window?.document;
    const explicit = options?.viewTransition === true;
    const dockedTool =
      isDockedToolSearch(parsed?.search) || isDockedToolSearch(router.state.location.search);
    // A caller may ask for it on a move inside one page that reshapes the shell (going full
    // screen); `false` still opts any navigation out. Docking/undocking a session tool (`?beside=`)
    // keeps the conversation live beside it and is never a full page transition.
    const wantsTransition = explicit || (!dockedTool && isPageChange(pages(), current, path));
    let enabled = false;
    if (
      wantsTransition &&
      options?.viewTransition !== false &&
      typeof doc?.startViewTransition === "function" &&
      CSS.supports("selector(:active-view-transition)") &&
      doc.querySelector("[data-page-viewport]") !== null
    ) {
      const motion = readPageMotion(doc);
      enabled = motion.duration > 0 && (explicit || motion.custom);
    }
    return navigate(to, {
      ...options,
      viewTransition: enabled,
    });
  };
  activeNavigate ??= (to) => {
    void router.navigate(to);
  };
  return router;
}
