/**
 * The start page's contributed counts (PRFC-0036 `StartPageModule.metrics`): a number a server
 * module fixes when its package is built — the 评估集 tile's count of upstream suites, say — with
 * its name, its glyph, its place among the others and the system app a click opens. They reach the
 * Web App as data, beside the web slots' contributions in `GET /api/contributions`
 * (`startMetrics`), and the start page draws them after its own. Nothing is read per request: a
 * count that changes is a new build of its package.
 */
import { Interface, Module, Provide } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";

/**
 * One contribution to a web slot: its id, the contributing module, and the slot's data.
 */
export interface WebContribution {
  id: string;
  from: string;
  [key: string]: unknown;
}

/**
 * The data of one `StartPageModule.metrics` contribution: a count on the start page, fixed when
 * its package was built. `key` names the count; `title` / `titleZh` are its label in English and
 * Chinese and `icon` its glyph (a name in the web UI's icon registry); `order` places it among
 * the contributed counts, which follow the start page's own; `app` is the page key of the system
 * app a click opens (absent: the count opens nothing).
 */
export type StartMetricData = {
  key: string;
  title: string;
  titleZh?: string;
  icon?: string;
  order: number;
  value: number;
  app?: string;
};

/** A start-page count as GET /api/contributions answers it. */
export type StartMetricContribution = WebContribution & StartMetricData;

/**
 * How the web app draws a contributed surface: in an iframe of a document the contributing
 * module serves. There is no other renderer; a contribution naming one does not fit the slot.
 */
export type RendererRef = { iframe: { src: string; namespace: string } };

/**
 * The data of one `WebModule.pages` contribution: its route, where it sits (`main` = the
 * development nav; `org` = a company-mode page — its path is relative to
 * `/org/:projectId/:orgId/` and it gets a nav row after the organization's own; `none` =
 * reachable by URL only), whether it is admin-only, its renderer; its nav row's name in English
 * and Chinese and its glyph (a name in the web UI's icon registry); and the key of the page it
 * sits under, if any — one level only, and a page whose parent is absent is not shown.
 *
 * A page with `app` is a system app of the system Agent: a tile in the App Center named and drawn
 * by the page's `title` / `titleZh` / `icon`, opening the page's path, shown to whom `admin`
 * allows, placed by `app.order` among the system apps. A page whose `order` is not a finite
 * number, or that names no `title`, is no app (it stays reachable by its path).
 */
export type WebPageData = {
  key: string;
  path: string;
  nav: "main" | "org" | "none";
  admin: boolean;
  renderer: RendererRef;
  parent?: string;
  title?: string;
  titleZh?: string;
  icon?: string;
  app?: { order: number };
};

/** A page contribution as GET /api/contributions answers it. */
export type WebPageContribution = WebContribution & WebPageData;

/**
 * The data of one `WebModule.pageRemovals` contribution: the key of a page the web app drops —
 * one of its own or one another plugin contributed. The app drops the routes under the page's
 * path and the pages under it with it, and keeps the page its catch-all leads to.
 */
export type WebPageRemovalData = {
  key: string;
};

/** A page removal as GET /api/contributions answers it. */
export type WebPageRemovalContribution = WebContribution & WebPageRemovalData;

/** GET /api/contributions: the contributions this generation of the App runs, by slot. */
export interface ContributionsResponse {
  pages: WebPageContribution[];
  pageRemovals: WebPageRemovalContribution[];
  agentTabs: WebContribution[];
  sessionTabs: WebContribution[];
  /**
   * The server modules plugins provide that this generation runs, by name: a web module that
   * declared one of them (`WebAppModule.serverModules`) is drawn only while it is listed. A
   * plugin left out of this generation because the build cannot satisfy it lists nothing; the
   * platform's own modules always run and are not listed. Absent from a server older than it.
   */
  modules?: string[];
  /** The start page's contributed counts; this server always sends the list, an older one none. */
  startMetrics?: StartMetricContribution[];
  /** Built `./web` bundles of active external plugins for the SPA to import at runtime. */
}

export interface StartPageSlots {
  /** One count on the start page (StartMetricData says what each field means). */
  metrics: StartMetricData;
}

/** StartPage: the counts contributed to this App, which StartPageModule provides. */
@Interface()
export abstract class StartPage {
  /** Every contributed count, in module order, as `GET /api/contributions` sends them. */
  abstract metrics(): StartMetricContribution[];
}

@Module()
export class StartPageModule {
  @Provide() startPage!: StartPage;
  setup({ contributions }: ClassCtx) {
    // The kernel checked each contribution's data against its slot's type at boot. The
    // contribution's own fields first: `id` and `from` are the server's attribution.
    const metrics = (contributions.metrics ?? []).map(
      (c) => ({ ...c.data, id: c.id, from: c.from }) as StartMetricContribution,
    );
    this.startPage = { metrics: () => metrics };
  }
}
