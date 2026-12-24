/**
 * The market's two sub-pages, an administrator's: where plugins install from
 * (`/plugins?view=sources`, with `machine` for another machine's) and the members' requests to run
 * a plugin's server module (`?view=requests`). Each stands in the market's place, with the way back
 * to it: the arrow, Escape, the history. The market is kept as it was meanwhile (its search, its
 * place in the list; plugins-page.tsx).
 *
 * What a sub-page holds is Settings' own part, so a source is added with the same warnings and the
 * same Save wherever it is reached from, and unsaved edits are asked about on every way out (the
 * address changes, lib/unsaved/navigation-guard.tsx). An address may name one option of the sources
 * (`#field:<group>.<name>`): the page lands on it as Settings does.
 */
import { useCallback, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import {
  Button,
  PageFrame,
  PageHeader,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderMedia,
  PageHeaderTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { ArrowLeftIcon } from "lucide-react";
import { useSettingsAnchor } from "@prismshadow/penguin-library-setting/web/settings-anchor";
import { ModuleRequestsPage } from "@prismshadow/penguin-library-setting/web/module-requests-page";
import { PluginsSection } from "@prismshadow/penguin-library-setting/web/plugins-section";
import { S, useDocumentTitle, useEscapeLeaves } from "@prismshadow/penguin-web/internal";

const VIEWS = ["sources", "requests"] as const;
export type MarketView = (typeof VIEWS)[number];

/** The query naming the sub-page on show (absent: the market), and the machine its sources are of. */
const VIEW_PARAM = "view";
const MACHINE_PARAM = "machine";
const MARKET = "/plugins";

/** The sub-page the address names; one that does not exist reads as the market. */
export function useMarketView(): { view: MarketView | null; machine: string | null } {
  const [params] = useSearchParams();
  const view = VIEWS.find((name) => name === params.get(VIEW_PARAM)) ?? null;
  return { view, machine: view === null ? null : params.get(MACHINE_PARAM) };
}

/** Opens a sub-page from the market, as an entry of its own: Back returns to the market as it was. */
export function useOpenMarketView(): (view: MarketView, machine?: string | null) => void {
  const navigate = useNavigate();
  return useCallback(
    (view, machine = null) => {
      const query = new URLSearchParams({ [VIEW_PARAM]: view });
      if (machine !== null) query.set(MACHINE_PARAM, machine);
      void navigate(`${MARKET}?${query}`, { state: { marketView: true } });
    },
    [navigate],
  );
}

export function MarketViewPage({ view, machine }: { view: MarketView; machine: string | null }) {
  const navigate = useNavigate();
  const location = useLocation();
  const fromMarket = (location.state as { marketView?: boolean } | null)?.marketView === true;
  const back = () => {
    if (fromMarket) void navigate(-1);
    else void navigate(MARKET, { replace: true });
  };
  useEscapeLeaves(back);
  // Opened from the market's menu, which goes with the market: the focus is on the way back.
  const arrow = useRef<HTMLButtonElement>(null);
  const takesFocus = fromMarket && location.hash === "";
  useLayoutEffect(() => {
    if (takesFocus) arrow.current?.focus({ preventScroll: true });
  }, [takesFocus]);
  const root = useSettingsAnchor(location.hash.slice(1), location.key);
  const { title, info } =
    view === "sources"
      ? { title: S.settings.pluginsTitle, info: S.settings.pluginSourcesInfo }
      : S.settings.moduleRequests;
  useDocumentTitle(title);
  return (
    <PageFrame data-market-view={view} contentClassName="max-w-[768px]">
      <PageHeader>
        <PageHeaderMedia>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  ref={arrow}
                  variant="ghost"
                  size="icon"
                  aria-label={S.plugins.backToMarket}
                  onClick={back}
                />
              }
            >
              <ArrowLeftIcon className="rtl:-scale-x-100" />
            </TooltipTrigger>
            <TooltipContent>{S.plugins.backToMarket}</TooltipContent>
          </Tooltip>
        </PageHeaderMedia>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
          <PageHeaderDescription>{info}</PageHeaderDescription>
        </PageHeaderContent>
      </PageHeader>
      <div ref={root} className="flex flex-col gap-6">
        {view === "sources" ? (
          <PluginsSection host="sources" machine={machine} />
        ) : (
          <ModuleRequestsPage />
        )}
      </div>
    </PageFrame>
  );
}
